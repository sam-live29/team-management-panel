# Architecture Overview

## Multi-Runtime Design

Shared core modules power both the self-hosted **Express server** (Docker / EC2 / VPS) and **Vercel serverless functions**:

| Concern | Shared Core | Vercel Serverless Route | Express Route (`server.ts`) |
| --- | --- | --- | --- |
| Auth (Session, Logout, Password, OTP) | `server/authCore.ts` | `api/auth/**/*.ts` | `server/auth.ts` |
| Direct Email (Resend) | `server/emailCore.ts` | `api/email/status.ts`, `api/email/send.ts` | `server.ts` |
| Workspace Store & Health | `server/storeCore.ts` | `api/health.ts`, `api/store.ts`, `api/reset.ts` | `server.ts` |

Relative imports inside `api/` and `server/` include explicit `.js` extensions for Node.js ESM (`"type": "module"`) compatibility across both runtimes.

## Authentication Flow

1. **Allowlist check (`isEmailAuthorized`)**
   - Combines `ADMIN_EMAIL`, `ALLOWED_EMAILS`, and stored workspace members plus `pending`/`accepted` invitations.
   - Public signup is disabled — unrecognized emails receive `403`.
2. **Email + Password (`POST /api/auth/email/login-password`)**
   - Verifies stored `scrypt` password hashes (`scrypt$<saltHex>$<hashHex>`) using timing-safe comparison.
   - If no stored hash exists yet and the email matches `ADMIN_EMAIL`, falls back to `ADMIN_PASSWORD` for initial bootstrap.
3. **Email OTP (`POST /api/auth/email/send-otp` & `/verify-otp`)**
   - Generates a 6-digit code, stores only its SHA-256 hash inside an HMAC-signed `HttpOnly` cookie (`tm_otp_challenge`) with a 10-minute TTL, 30-second cooldown, and attempt cap, and sends the code via Resend.
   - The client auto-submits as soon as the 6th digit is entered.
4. **Optional Google Sign-In (Firebase)**
   - Enabled automatically when `VITE_FIREBASE_*` environment variables are provided (or local config exists outside public builds).
   - Gracefully disabled with zero errors when Firebase is not configured.
5. **Session & API Authorization**
   - Cookie sessions (`tm_session`) are signed with HMAC-SHA256 using `SESSION_SECRET` (with a random in-memory fallback when unset).
   - All workspace, status, and granular REST endpoints (`/api/store`, `/api/reset`, `/api/projects`, `/api/work-items`, `/api/cycles`, `/api/modules`, `/api/views`, `/api/pages`, `/api/intake`, `/api/supabase/status`, `/api/email/*`) fail closed (`401`) unless authenticated via valid session cookie (with origin verification on mutations), valid `API_SECRET` Bearer token, or valid Supabase access token.

## Persistence Options

- **Local JSON storage (default when no cloud DB is configured):** Persists atomically to `data/plane-store.json` (mounted as the `plane-data` volume in Docker) with `0600` owner-only file permissions.
- **Supabase Postgres (optional):** Uses Supabase's HTTPS REST API (`/rest/v1/workspace_store` and `/rest/v1/app_users`) with `SUPABASE_SECRET_KEY`. Tables in `supabase/schema.sql` enable RLS with no public anon policies.
- **Firebase Firestore (optional):** Syncs workspace changes from verified Firebase Auth sessions via debounced client writes (`src/lib/firebaseSync.ts`) using your own project's Firestore rules.
- **Browser Cache:** `localStorage` caches workspace state for fast rendering and clears on sign-out.

## HTTP Hardening & Anti-Leak Controls

- **Headers (`server.ts`, `vercel.json`, `deploy/Caddyfile`, `deploy/nginx.conf`):** Disables `X-Powered-By`, strips `Server` banners at the proxy, applies `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `X-Permitted-Cross-Domain-Policies`, `X-DNS-Prefetch-Control`, `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy`, `Strict-Transport-Security`, and production `Content-Security-Policy` + `X-Frame-Options: SAMEORIGIN`.
- **Blocked Paths:** Rejects `GET` and `HEAD` requests (returning `404` with `Cache-Control: no-store`) for dotfiles (`.git`, `.env`, `.gitignore`, `.mirrorignore`, `.dockerignore`, `.github`, `.firebase`, `.vercel`), source/config directories, rules files, private keys, and database/backup files — including URL-encoded and double-encoded path forms.
- **Minimal Health Check:** `GET /api/health` returns only `{ status: "ok", timestamp }` without revealing database backend, workspace counts, or configuration flags.
- **Safe Error Handling:** A global Express error handler returns generic messages without stack traces or internal file paths.

## Direct Email (Resend)

- `GET /api/email/status` reports `{ configured, fromEmail, hasCustomDomain }` (authenticated only, no secrets).
- `POST /api/email/send` validates origin, session, hourly per-sender rate limit, recipients (max 10), subject/body lengths, and optional reply-to address. It strips header newlines, escapes HTML, and posts to `https://api.resend.com/emails`.
- Sent email metadata (recipient, subject, timestamp, status) is recorded in `workspace.emailLogs` (capped at 50 entries).
