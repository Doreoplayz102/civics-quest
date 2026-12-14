/**
 * Civics Quest — email verification worker (Cloudflare Worker)
 *
 * Holds the RESEND_TOKEN as a secret so it never touches the site's JS.
 * The site POSTs { to, code } here; this sends the 6-digit code via Resend.
 *
 * Deploy (5 minutes):
 *   1. Create a free Cloudflare account → Workers & Pages → Create Worker.
 *   2. Replace this file's contents in the online editor (or `wrangler deploy`).
 *   3. Settings → Variables & Secrets → add:
 *        RESEND_TOKEN  = re_xxx          (your Resend API key — SECRET)
 *        MAIL_FROM     = Civics Quest <you@yourdomain.com>   (optional; see note)
 *   4. Copy the worker URL (https://<name>.<subdomain>.workers.dev) into the
 *      site: ⚙️ Settings → paste it, or set MAIL_ENDPOINT in js/app.js.
 *
 * IMPORTANT (Resend): until you add + verify a domain in Resend, emails can
 * only be delivered to YOUR OWN Resend account address (test mode). For real
 * student signups, verify a domain in Resend → Domains and set MAIL_FROM.
 *
 * Security notes:
 *   - This endpoint is public by design; it only sends ONE small email per
 *     call, rate-limited below. Tighten Access-Control-Allow-Origin to your
 *     Pages URL after testing.
 */
const RATE_WINDOW = 600;       // seconds
const RATE_MAX = 5;            // max sends per window per IP
const memoryCounts = new Map(); // per-isolate rate limiting (upgrade to KV for strictness)

function json(body, status, cors) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...cors }
  });
}

export default {
  async fetch(request, env) {
    const cors = {
      'Access-Control-Allow-Origin': '*', // TODO: set to your GitHub Pages URL in production
      'Access-Control-Allow-Headers': 'Content-Type'
    };
    if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (request.method !== 'POST') return json({ error: 'POST only' }, 405, cors);

    if (!env.RESEND_TOKEN) return json({ error: 'server not configured (missing RESEND_TOKEN)' }, 500, cors);

    let body;
    try { body = await request.json(); } catch { return json({ error: 'invalid JSON' }, 400, cors); }
    const to = String(body.to || '').toLowerCase().trim();
    const code = String(body.code || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return json({ error: 'invalid email' }, 400, cors);
    if (!/^\d{6}$/.test(code)) return json({ error: 'invalid code' }, 400, cors);

    // basic per-IP rate limit
    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    const now = Math.floor(Date.now() / 1000);
    const entry = memoryCounts.get(ip) || [];
    const recent = entry.filter(ts => now - ts < RATE_WINDOW);
    if (recent.length >= RATE_MAX) return json({ error: 'rate limited' }, 429, cors);
    recent.push(now);
    memoryCounts.set(ip, recent);

    const from = env.MAIL_FROM || 'Civics Quest <onboarding@resend.dev>';
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from,
        to: [to],
        subject: `Civics Quest verification code: ${code}`,
        html: `<div style="font-family:Segoe UI,Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;background:#faf6ec;border-radius:12px">
          <h2 style="color:#17294b;margin:0 0 8px">🦅 Civics Quest</h2>
          <p style="color:#24344b">Your verification code is:</p>
          <p style="font-size:34px;letter-spacing:8px;font-weight:800;color:#17294b;margin:8px 0">${code}</p>
          <p style="color:#7a6f5c;font-size:14px">Enter this code on the site to finish creating your account. If you did not request it, you can safely ignore this email.</p>
        </div>`
      })
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      return json({ error: 'send failed', detail: detail.slice(0, 200) }, 502, cors);
    }
    return json({ ok: true }, 200, cors);
  }
};
