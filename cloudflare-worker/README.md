# 📧 Email verification — deployment guide (Resend + Cloudflare)

The site is static (GitHub Pages), so it can't send emails or hold API keys
safely. Email verification uses a tiny **Cloudflare Worker** that keeps the
Resend token secret and sends the 6-digit signup code.

## One-time setup (~10 minutes)

1. **Resend** (free tier is enough)
   - Create an account at resend.com → API Keys → create one.
   - **Verify a domain** (Domains → Add domain) — until a domain is verified,
     Resend can only deliver to your own account's email address (test mode).
     This is required for real student signups.
2. **Cloudflare Worker**
   - Create a free Cloudflare account → Workers & Pages → Create Worker.
   - Paste the contents of `worker.js` (this folder) into the editor.
   - Settings → Variables & Secrets:
     | Name | Value |
     |------|-------|
     | `RESEND_TOKEN` | your Resend API key (**mark as secret**) |
     | `MAIL_FROM` | `Civics Quest <hello@yourdomain.com>` |
   - Deploy, then copy the worker URL: `https://<name>.<account>.workers.dev`
3. **Connect the site**
   - On Civics Quest: ⚙️ Settings → paste the worker URL where it asks for the
     verification-email service (or set `MAIL_ENDPOINT_DEFAULT` in `js/app.js`).
   - From now on, creating an account requires the emailed 6-digit code.

# 🎮 Discord sign-in — deployment guide

With this worker deployed, the auth gate becomes **"Continue with Discord"**:
real identity, Discord-verified email, and no password to forget. The email
flow stays available as a legacy fallback.

1. **Discord Application**
   - discord.com/developers → New Application → OAuth2 → Redirects → add:
     `https://<your-worker>.workers.dev/auth/discord/callback`
   - Copy the **Client ID** and **Client Secret**.
2. **Cloudflare Worker** (a second worker, or the same one with both scripts)
   - Paste `discord-oauth.js` into a new worker and add secrets:
     | Name | Value |
     |------|-------|
     | `DISCORD_CLIENT_ID` | your Discord Client ID |
     | `DISCORD_CLIENT_SECRET` | your Discord Client Secret (**secret**) |
     | `TICKET_SECRET` | any long random string (**secret**) |
     | `SITE_URL` | `https://doreoplayz102.github.io` |
3. **Connect the site**
   - ⚙️ Settings → paste the worker URL as the OAuth service (or set
     `OAUTH_ENDPOINT_DEFAULT` in `js/app.js`).
   - The auth gate now shows "🎮 Continue with Discord" as the primary option.

## Hardening (recommended before wide release)

- In both workers, change `Access-Control-Allow-Origin: '*'` to your Pages URL:
  `https://doreoplayz102.github.io`.
- For strict rate limiting across isolates, add a KV namespace named
  `RATELIMIT` and persist the counters there.

## How it works

- The site generates a random 6-digit code at signup and POSTs `{ to, code }`.
- The worker validates the shape, rate-limits per IP, and calls Resend.
- The student types the code on the verification screen; the match is checked
  locally against the account record.
- Without a configured worker, accounts are "device accounts" and the email
  step is skipped entirely — nothing breaks.
- Discord flow: the worker exchanges the OAuth code (secret stays server-side),
  issues an HMAC-signed ticket, and the site validates it via `/whoami` before
  creating the account (`discord:<id>`), reusing the Discord-verified email.

> ⚠️ Never paste your Resend token, Discord client secret, or ticket secret
> into `js/app.js` or any client file — they would be readable by everyone.
