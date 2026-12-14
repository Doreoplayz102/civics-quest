/**
 * Civics Quest — Discord OAuth worker (Cloudflare Worker)
 *
 * Keeps the Discord client secret server-side. Flow:
 *   Site → GET /auth/discord/start?returnUrl=...      → redirects to Discord
 *   Discord → GET /auth/discord/callback?code&state   → exchanges code,
 *     fetches the profile, and redirects back to the site with a signed
 *     ticket in the URL fragment:  #/discord-callback?t=<ticket>
 *   Site → GET /auth/discord/whoami?t=<ticket>        → verified profile JSON
 *
 * Setup (Discord side):
 *   1. discord.com/developers → New Application → OAuth2 → Add Redirect:
 *        https://<your-worker>.workers.dev/auth/discord/callback
 *   2. Copy the Client ID and Client Secret.
 * Setup (Cloudflare side): add secrets
 *        DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET, TICKET_SECRET (any long
 *        random string), SITE_URL = https://doreoplayz102.github.io
 */
const DISCORD_API = 'https://discord.com/api/v10';

function b64urlFromBytes(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function strToBytes(str) {
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) out[i] = str.charCodeAt(i) & 0xff;
  return out;
}
async function hmac(secret, message) {
  const key = await crypto.subtle.importKey('raw', strToBytes(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, strToBytes(message));
  return b64urlFromBytes(new Uint8Array(sig));
}
async function signPayload(env, payload) {
  const body = b64urlFromBytes(strToBytes(JSON.stringify(payload)));
  const sig = await hmac(env.TICKET_SECRET, body);
  return body + '.' + sig;
}
async function verifyPayload(env, token) {
  if (!token || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const body = parts[0], sig = parts[1];
  const expected = await hmac(env.TICKET_SECRET, body);
  if (sig !== expected) return null;
  try {
    const payload = JSON.parse(atob(body.replace(/-/g, '+').replace(/_/g, '/')));
    if (payload.exp && Math.floor(Date.now() / 1000) > payload.exp) return null;
    return payload;
  } catch { return null; }
}
function json(body, status, cors) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...cors } });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = {
      'Access-Control-Allow-Origin': env.SITE_URL || '*', // TODO: lock to your Pages URL
      'Access-Control-Allow-Headers': 'Content-Type'
    };
    if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (!env.DISCORD_CLIENT_ID || !env.DISCORD_CLIENT_SECRET || !env.TICKET_SECRET) {
      return json({ error: 'worker not configured (missing Discord secrets)' }, 500, cors);
    }

    if (url.pathname === '/auth/discord/start') {
      const returnUrl = url.searchParams.get('returnUrl') || '';
      if (env.SITE_URL && !returnUrl.startsWith(env.SITE_URL)) {
        return json({ error: 'returnUrl not allowed' }, 400, cors);
      }
      const state = await signPayload(env, {
        r: returnUrl,
        c: crypto.randomUUID(),
        exp: Math.floor(Date.now() / 1000) + 600
      });
      const auth = new URL('https://discord.com/oauth2/authorize');
      auth.searchParams.set('client_id', env.DISCORD_CLIENT_ID);
      auth.searchParams.set('response_type', 'code');
      auth.searchParams.set('redirect_uri', url.origin + '/auth/discord/callback');
      auth.searchParams.set('scope', 'identify email');
      auth.searchParams.set('state', state);
      return Response.redirect(auth.toString(), 302);
    }

    if (url.pathname === '/auth/discord/callback') {
      const code = url.searchParams.get('code');
      const st = await verifyPayload(env, url.searchParams.get('state'));
      if (!code || !st) return new Response('Invalid OAuth state', { status: 400 });
      const tokenRes = await fetch(DISCORD_API + '/oauth2/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: env.DISCORD_CLIENT_ID,
          client_secret: env.DISCORD_CLIENT_SECRET,
          grant_type: 'authorization_code',
          code,
          redirect_uri: url.origin + '/auth/discord/callback'
        })
      });
      if (!tokenRes.ok) return new Response('Token exchange failed', { status: 502 });
      const tok = await tokenRes.json();
      const meRes = await fetch(DISCORD_API + '/users/@me', {
        headers: { Authorization: `Bearer ${tok.access_token}` }
      });
      if (!meRes.ok) return new Response('Profile fetch failed', { status: 502 });
      const me = await meRes.json();
      const payload = {
        uid: 'discord:' + me.id,
        name: me.global_name || me.username,
        email: me.email || '',
        avatar: me.avatar || '',
        exp: Math.floor(Date.now() / 1000) + 3600
      };
      const ticket = await signPayload(env, payload);
      return Response.redirect(st.r + '#/discord-callback?t=' + ticket, 302);
    }

    if (url.pathname === '/auth/discord/whoami') {
      const payload = await verifyPayload(env, url.searchParams.get('t') || '');
      if (!payload) return json({ error: 'invalid ticket' }, 401, cors);
      return json(payload, 200, cors);
    }

    return json({ error: 'not found' }, 404, cors);
  }
};
