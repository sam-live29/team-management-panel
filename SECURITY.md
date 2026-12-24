# Security Policy

## Reporting a Vulnerability

Please **do not** report security vulnerabilities through public GitHub issues.

Instead, use GitHub's **Private vulnerability reporting** feature (under the repository's **Security** tab) to send a report privately to the maintainers. Include:

- A clear description of the issue and its potential impact
- Steps to reproduce or a minimal proof of concept
- Affected files, routes, or versions

We will acknowledge reports within 48 hours and work with you on a fix before public disclosure.

## Security Architecture

- **Invite-only access:** Public signup is disabled. Server-side email authentication checks against `ADMIN_EMAIL`, `ALLOWED_EMAILS`, and workspace members/invitations.
- **Password hashing:** Passwords are hashed with Node.js `crypto.scrypt` using a unique random salt per user and verified with `crypto.timingSafeEqual`.
- **Sessions & OTP:** Session and OTP challenge cookies are HMAC-SHA256 signed, `HttpOnly`, and `Secure` over HTTPS. OTP challenges expire after 10 minutes with cooldown and attempt caps.
- **Fail-closed API access:** Every workspace, status, email, and granular REST endpoint requires a valid authenticated session (with origin verification on state-changing requests), a valid `API_SECRET` Bearer token, or a valid Supabase access token. Unauthenticated requests receive `401`.
- **Zero-leak HTTP & static serving:** `X-Powered-By` is disabled, proxy configs strip `Server` banners, strict security headers are enabled, `/api/health` returns only status and timestamp, global error handlers hide stack traces, and dotfiles/configs/rules/backups return `404` on both `GET` and `HEAD`.
- **Container hardening:** The included `Dockerfile` uses a multi-stage non-root build with no source files or secrets in the runtime image. `docker-compose.yml` runs with a read-only root filesystem, `tmpfs` `/tmp`, dropped Linux capabilities, `no-new-privileges`, and localhost-only port binding behind Caddy or Nginx.
- **Storage safety:** Local JSON workspace files are written atomically with `0600` owner-only permissions. Supabase tables enable Row Level Security (RLS) with no public anon policies; privileged access uses `SUPABASE_SECRET_KEY` server-side only.
- **Email safety:** Direct emails via Resend require authentication, strip header newlines, escape HTML bodies, and enforce a per-sender hourly rate limit.
- **Secret & mirror hygiene:** Server secrets (`RESEND_API_KEY`, `SUPABASE_SECRET_KEY`, `SESSION_SECRET`, `API_SECRET`, `ADMIN_PASSWORD`) are never placed in `VITE_*` variables or Docker build arguments. Private files, rules, certs, and database dumps are excluded in `.gitignore`, `.dockerignore`, `.mirrorignore`, and checked by the mirror workflow before pushing.

## Recommended Production Setup

- Generate strong random 32+ character values for `SESSION_SECRET` and `API_SECRET`.
- Always serve production traffic over HTTPS (see [docs/SELF_HOSTING.md](docs/SELF_HOSTING.md)).
- Keep port `3000` closed to the public internet and expose only `80`/`443` through a reverse proxy.
- Never prefix secret keys with `VITE_` or pass them as Docker build arguments.
- Rotate any credential immediately if a host or key may have been exposed.
- Keep your production repository private and publish a clean squashed snapshot to any public mirror (see [docs/MIRRORING.md](docs/MIRRORING.md)).
