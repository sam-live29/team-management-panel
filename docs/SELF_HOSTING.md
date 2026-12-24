# Self-Hosting Guide

Deploy this app cleanly on any EC2 instance, VPS, or Docker host using the included lightweight, non-root container setup.

## 1. Quick Start (Docker Compose)

1. Clone the repository and create your private `.env` file (never commit `.env`):
   ```bash
   cp .env.example .env
   ```
2. Generate strong random secrets for `SESSION_SECRET` and `API_SECRET`:
   ```bash
   openssl rand -base64 32
   ```
3. Set the required values in `.env`:
   - `APP_URL=https://app.example.com`
   - `ADMIN_EMAIL=you@example.com`
   - `ADMIN_PASSWORD=<strong-password>`
   - `SESSION_SECRET=<random-value>`
   - `API_SECRET=<random-value>`
   - `DOMAIN=app.example.com` (if using the built-in Caddy TLS proxy)
4. Start the app:
   - **With built-in automatic HTTPS (recommended for EC2/VPS):**
     ```bash
     docker compose --profile tls up -d --build
     ```
   - **Behind your own Nginx/ALB/Cloudflare proxy (binds to `127.0.0.1:3000` only):**
     ```bash
     docker compose up -d --build
     ```
5. Open firewall ports `80` and `443` only. Keep port `3000` closed to the public internet.

## 2. Choose Your Storage Backend

The container supports all three modes out of the box—configure only what you use:

- **Built-in local storage (zero external setup):** Leave Supabase and Firebase variables empty. Data is stored in the `plane-data` Docker volume at `/app/data/plane-store.json` with owner-only file permissions.
- **Supabase:** Run `supabase/schema.sql` in your Supabase SQL editor, then set `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, and optionally `VITE_SUPABASE_URL` / `VITE_SUPABASE_PUBLISHABLE_KEY`.
- **Firebase (optional Google Sign-In & Firestore sync):** Provide your own public Firebase web config using `VITE_FIREBASE_*` variables in `.env` (passed into the client build via `docker-compose.yml` build args) and apply your own Firestore security rules in your Firebase project.

> Keep all server-only secrets (`RESEND_API_KEY`, `SUPABASE_SECRET_KEY`, `SESSION_SECRET`, `API_SECRET`, `ADMIN_PASSWORD`) strictly in `.env` at runtime. Never put secrets in `VITE_*` variables or Docker build arguments.

## 3. Reverse Proxy (Nginx Alternative)

If you prefer Nginx over Caddy, copy `deploy/nginx.conf` to `/etc/nginx/sites-available/app.conf`, replace `app.example.com` and certificate paths, enable it, and reload Nginx.

Both `deploy/Caddyfile` and `deploy/nginx.conf` strip server banners, enforce HTTPS security headers, limit request size, and return `404` for hidden dotfiles, backend directories, rules, keys, and database backups.

## 4. Email & OTP (Optional)

To enable invite/email sending and one-time sign-in codes, set `RESEND_API_KEY` and `RESEND_FROM_EMAIL` in `.env` using a verified sender domain.

## 5. Backups & Updates

- **Update:**
  ```bash
  git pull && docker compose --profile tls up -d --build
  ```
- **Back up local volume:**
  ```bash
  docker run --rm -v plane-data:/data -v "$PWD":/backup alpine tar czf /backup/plane-data-$(date +%F).tar.gz -C /data .
  ```
  Store backups encrypted and off the web server.

## 6. Security Checklist

- Always set both `ADMIN_EMAIL` and a strong `ADMIN_PASSWORD` (if using password login); `ADMIN_PASSWORD` overrides any previously saved hash for `ADMIN_EMAIL` so rotating it immediately locks out the old password.
- Pin `APP_URL` to your exact HTTPS domain so origin validation and email unsubscribe links cannot rely on forwarded host headers.
- If using Supabase, run the latest `supabase/schema.sql` to enable RLS and revoke `anon`/`authenticated` table privileges, and disable public signups in Supabase Auth if not needed.
- If using Firebase, lock down Firestore Security Rules (`request.auth != null && request.auth.token.email_verified == true` with owner/allowlist checks) and restrict Authentication → Authorized domains.
- Use HTTPS in production so session cookies are always transmitted over TLS.
- Keep `.env`, private keys, Firebase rules/config, and database dumps out of git and public mirrors.
- Run behind Caddy, Nginx, or a cloud load balancer; do not expose port `3000` directly.
- Set `ALLOW_IFRAME=true` only if you intentionally embed the app in a trusted frame.
- Rotate `SESSION_SECRET` and `API_SECRET` if a server host or credential is ever replaced.
