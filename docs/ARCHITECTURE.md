# Architecture Overview

## Multi-Runtime Design

Shared core modules power both the self-hosted **Express server** (Docker / EC2 / VPS) and **Vercel serverless functions**:

| Concern | Shared Core | Vercel Serverless Route | Express Route (`server.ts`) |
| --- | --- | --- | --- |
| Auth (Session, Logout, Password, OTP) | `server/authCore.ts` | `api/auth/**/*.ts` | `server/auth.ts` |
| Direct Email (Resend) | `server/emailCore.ts` | `api/email.ts` (rewritten from `/api/email/:path*`) | `server.ts` |
| Workspace Store & Health | `server/storeCore.ts` | `api/health.ts`, `api/store.ts`, `api/reset.ts` | `server.ts` |

Relative imports inside `api/` and `server/` include explicit `.js` extensions for Node.js ESM (`"type": "module"`) compatibility across both runtimes.

## Authentication Flow

1. **Allowlist check (`isEmailAuthorized`)**
   - Combines `ADMIN_EMAIL` (supports comma, semicolon, whitespace, or newline separation), `ALLOWED_EMAILS`, and stored workspace members plus `pending`/`accepted` invitations.
   - Public signup is disabled. Allowlist entries are cached briefly (15s) and invalidated immediately on workspace writes or resets so removed members lose access without waiting for cookie expiry.
2. **Email + Password (`POST /api/auth/email/login-password`)**
   - Rate-limited per IP and per email (failed attempts).
   - If `ADMIN_PASSWORD` is set in the server environment, it is **authoritative for `ADMIN_EMAIL`** and overrides any previously saved password hash (updating `ADMIN_PASSWORD` and redeploying takes effect immediately).
   - For all other allowlisted accounts (or when `ADMIN_PASSWORD` is unset), verifies stored `scrypt` password hashes (`scrypt$<saltHex>$<hashHex>`) using SHA-256 digest `crypto.timingSafeEqual`.
   - Returns generic failure messages so unauthorized emails cannot be enumerated.
3. **Email OTP (`POST /api/auth/email/send-otp` & `/verify-otp`)**
   - Rate-limited per IP and per email with a **server-side** 30-second cooldown and hourly send cap (cannot be bypassed by omitting cookies).
   - Unauthorized emails receive a neutral `200` response without sending mail to prevent allowlist enumeration.
   - Generates a 6-digit code paired with a random nonce, stores only its HMAC-SHA256 tag inside a signed `HttpOnly` cookie (`tm_otp_challenge`) with a 10-minute TTL and 5-attempt cap, and sends the code via Resend.
   - The client auto-submits as soon as the 6th digit is entered.
4. **Optional Google Sign-In (Firebase)**
   - Enabled automatically when `VITE_FIREBASE_*` environment variables are provided.
   - Gracefully disabled with zero errors when Firebase is not configured. Protect Firestore data with strict Firestore Security Rules and Authorized Domains in your Firebase console.
5. **Session & API Authorization**
   - Cookie sessions (`tm_session`) are HMAC-SHA256 signed using `SESSION_SECRET` (with a deterministic fallback when unset on serverless, or random in-memory fallback), marked `HttpOnly; SameSite=None; Secure; Partitioned` over HTTPS.
   - Every protected request re-checks allowlist membership (`getAuthenticatedUserAsync`).
   - Bearer tokens accept either `API_SECRET` (timing-safe digest compare, admin privileges) or a confirmed Supabase access token whose email is in the workspace allowlist.
   - `POST /api/reset` requires Admin privileges (`ADMIN_EMAIL`, member with `role === 'Admin'`, or `API_SECRET`).
   - `PUT /api/store` strips prototype-pollution keys, validates avatar URLs and hex colors, and prevents non-admin members from altering `members`, `invitations`, or `customRoles`.

## Persistence Options

- **Local JSON storage (default when no cloud DB is configured):** Persists atomically to `data/plane-store.json` (mounted as the `plane-data` volume in Docker) with `0600` owner-only file permissions. All Express granular REST routes (`/api/projects`, `/api/work-items`, etc.) share this exact store layer (`loadWorkspaceStore` / `saveWorkspaceStore`) to prevent split-brain writes.
- **Supabase Postgres (optional):** Uses Supabase's HTTPS REST API (`/rest/v1/workspace_store` and `/rest/v1/app_users`) with `SUPABASE_SECRET_KEY`. Tables in `supabase/schema.sql` enable RLS with no public policies and explicitly `REVOKE ALL` from `anon` and `authenticated`.
- **Firebase Firestore (optional):** Syncs workspace changes from verified Firebase Auth sessions via debounced client writes (`src/lib/firebaseSync.ts`) using your own project's Firestore rules.
- **Browser Cache:** `localStorage` caches workspace state only while authenticated and clears on sign-out.

## HTTP Hardening & Anti-Leak Controls

- **Headers (`server.ts`, `vercel.json`, `deploy/Caddyfile`, `deploy/nginx.conf`):** Disables `X-Powered-By`, strips `Server` banners at the proxy, applies `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `X-Permitted-Cross-Domain-Policies`, `X-DNS-Prefetch-Control`, `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy`, `Strict-Transport-Security`, and production `Content-Security-Policy`.
- **Origin Validation:** Shared `isAllowedOrigin` parses exact URL origins and refuses spoofed `X-Forwarded-Host` headers whenever `APP_URL` or `VERCEL_PROJECT_PRODUCTION_URL` is configured.
- **Blocked Paths:** Rejects `GET` and `HEAD` requests for dotfiles, lockfiles, source/internal directories (`data`, `server`, `src`, `node_modules`, `dist-server`, `supabase`, `deploy`, `docs`), rules files, private keys, and database/backup files.
- **Minimal Health Check:** `GET /api/health` returns only `{ status: "ok", timestamp }`.
- **Body Limits:** Express caps `/api/auth` at `32kb`, `/api/email` at `64kb`, and `/api/store` at `2mb`.
- **Safe Error Handling:** A global Express error handler returns generic messages without stack traces or internal file paths.

## Direct Email (Resend)

- `GET /api/email/status` reports `{ configured, fromEmail, hasCustomDomain }` (authenticated allowlisted users only).
- `POST /api/email/send` validates origin, active allowlisted session, per-sender and per-IP hourly rate limits, recipients (max 10 across To/CC/BCC), string/array CC/BCC formatting, GDPR/ePrivacy unsubscribed suppression across To/CC/BCC, header sanitization (strips CR/LF/null/angle brackets/quotes), and HTML escaping. Unsubscribe URLs use canonical `APP_URL` / Vercel host origins to prevent host-header poisoning.
- `GET /api/email/messages` strips/redacts OTP verification emails on both list and detail responses so live 6-digit login codes are never exposed in shared email history.
