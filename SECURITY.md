# Security Policy

## Reporting a Vulnerability

Please **do not** report security vulnerabilities through public GitHub issues.

Instead, use GitHub's **Private vulnerability reporting** feature (under the repository's **Security** tab) to send a report privately to the maintainers. Include:

- A clear description of the issue and its potential impact
- Steps to reproduce or a minimal proof of concept
- Affected files, routes, or versions

We will acknowledge reports within 48 hours and work with you on a fix before public disclosure.

## Security Architecture

- **Invite-only access & live revocation:** Public signup is disabled. Server-side email authentication checks against `ADMIN_EMAIL`, `ALLOWED_EMAILS`, and stored workspace members/invitations (refreshed on a short cache and immediately invalidated on workspace updates). Removed members lose API access right away rather than keeping access until cookie expiry.
- **Anti-enumeration & rate limiting:** Login, OTP send, OTP verify, and password-update routes enforce sliding-window rate limits per IP and per email. Server-side OTP cooldowns cannot be bypassed by omitting cookies. Password login returns generic failure messages, and OTP send returns neutral `200` responses without sending emails for unauthorized addresses.
- **Authoritative `ADMIN_PASSWORD` & `scrypt` hashing:** When `ADMIN_PASSWORD` is configured in the server environment, it is authoritative for `ADMIN_EMAIL` (overriding any previously saved hash so rotating the env var takes effect immediately). User passwords are hashed with Node.js `crypto.scrypt` using unique random salts and compared with SHA-256 digest `crypto.timingSafeEqual` so secret lengths are not leaked by timing.
- **Sessions & OTP challenges:** Session and OTP cookies are HMAC-SHA256 signed, `HttpOnly`, and `Secure; SameSite=None; Partitioned` over HTTPS. OTP challenges use a per-challenge random nonce inside an HMAC-SHA256 tag (10-minute TTL, 30-second server-side cooldown, 5-attempt cap).
- **Origin & header-spoofing protection:** State-changing cookie routes validate `Origin` using exact URL origin matching against `APP_URL`, Vercel deployment hosts, configured `FRONTEND_ORIGIN`, and `Host`. When `APP_URL` or `VERCEL_PROJECT_PRODUCTION_URL` is configured, `X-Forwarded-Host` is ignored for origin validation and unsubscribe-link generation so forged headers cannot bypass origin checks or poison email links.
- **Fail-closed API & role enforcement:** Every workspace, status, email, and granular REST endpoint requires a valid allowlisted session cookie, a valid `API_SECRET` Bearer token, or a confirmed, allowlisted Supabase access token. Non-admin members cannot reset the workspace (`POST /api/reset` requires Admin) or modify `members`, `invitations`, or `customRoles` on `PUT /api/store`.
- **Payload & prototype safety:** Incoming workspace payloads strip `__proto__`, `constructor`, and `prototype` keys, validate avatar URL schemes (`http:`/`https:` only) and hex colors, and cap collection sizes. Express applies tighter JSON body limits on `/api/auth` (`32kb`) and `/api/email` (`64kb`).
- **Shared workspace consistency:** Express granular REST routes (`/api/projects`, `/api/work-items`, `/api/cycles`, `/api/modules`, `/api/views`, `/api/pages`, `/api/intake`) read and write through the same store layer as `/api/store` so no stale in-memory state can diverge from or overwrite saved data.
- **Zero-leak HTTP & static serving:** `X-Powered-By` is disabled, proxy configs strip `Server` banners, strict security headers are enabled, `/api/health` returns only `{ status, timestamp }`, global error handlers hide stack traces, and dotfiles, lockfiles, source/internal directories, configs, rules, and backups are blocked on `server.ts`, `vercel.json`, `deploy/Caddyfile`, and `deploy/nginx.conf`.
- **Container hardening:** The included `Dockerfile` uses a multi-stage non-root build with no source files or secrets in the runtime image. `docker-compose.yml` runs with a read-only root filesystem, `tmpfs` `/tmp`, dropped Linux capabilities, `no-new-privileges`, and localhost-only port binding behind Caddy or Nginx.
- **Database safety:** Local JSON workspace files are written atomically with `0600` owner-only permissions. Supabase tables in `supabase/schema.sql` enable Row Level Security (RLS) with no public policies **and** explicitly `REVOKE ALL` from `anon` and `authenticated` roles; privileged access uses `SUPABASE_SECRET_KEY` server-side only.
- **Email & OTP history safety:** Direct emails via Resend require an active allowlisted session, strip header control/angle-bracket characters, escape HTML bodies, enforce per-sender and per-IP hourly rate limits, validate string/array CC/BCC inputs, and enforce GDPR/ePrivacy unsubscribed suppression across To, CC, and BCC. `GET /api/email/messages` (list and detail) strips OTP verification emails so live 6-digit login codes can never be read from shared mail history.
- **Secret & mirror hygiene:** Server secrets (`RESEND_API_KEY`, `SUPABASE_SECRET_KEY`, `SESSION_SECRET`, `API_SECRET`, `ADMIN_PASSWORD`) are never placed in `VITE_*` variables or Docker build arguments. Private files, rules, certs, and database dumps are excluded in `.gitignore` and `.dockerignore`.

## Recommended Production Setup (Public Deployments)

- **Set both `ADMIN_EMAIL` and `ADMIN_PASSWORD`:** Configure both variables in Vercel/Docker, ensure `ADMIN_PASSWORD` is at least 8–16+ strong characters, and **redeploy** after any environment variable change.
- **Generate strong random secrets:** Set 32+ character random values for `SESSION_SECRET` and `API_SECRET`.
- **Pin `APP_URL`:** Set `APP_URL` to your canonical `https://` URL so origin verification and email unsubscribe links never rely on forwarded host headers.
- **Lock down Supabase:** Run the updated `supabase/schema.sql` once in **Supabase → SQL Editor** so RLS and explicit `REVOKE ALL` rules are active for `anon` and `authenticated`. Disable public signups in Supabase Auth if unused.
- **Lock down Firebase (if enabled):** Because `VITE_FIREBASE_*` keys are intentionally public browser identifiers, protect your data strictly with Firestore Security Rules requiring `request.auth != null && request.auth.token.email_verified == true` and owner/allowlist checks, and add only your production domain under Firebase Authentication → Authorized domains.
- **Serve over HTTPS only:** Keep port `3000` closed to the public internet and expose only `80`/`443` through a reverse proxy (see [docs/SELF_HOSTING.md](docs/SELF_HOSTING.md)).
- **Rotate keys immediately:** Rotate any credential if a host, token, or teammate device may have been exposed.
- **Public repo hygiene:** Keep your production repository private and publish a clean squashed snapshot to any public mirror (see [docs/MIRRORING.md](docs/MIRRORING.md)).
