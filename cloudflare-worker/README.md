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

## Hardening (recommended before wide release)

- In `worker.js`, change `Access-Control-Allow-Origin: '*'` to your Pages URL:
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

> ⚠️ Never paste your Resend token into `js/app.js` or any client file — it
> would let anyone send emails from your domain.
