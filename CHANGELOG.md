# Changelog

All notable changes to this project will be documented in this file.

## [1.1.0] — Self-Hosting, Hardening & Minimal UI Refinement

### Added
- Lightweight multi-stage non-root `Dockerfile` and hardened `.dockerignore` for clean production container builds.
- EC2/VPS-ready `docker-compose.yml` with read-only root filesystem, dropped Linux capabilities, `no-new-privileges`, persistent volume, and optional Caddy automatic-TLS profile.
- Hardened reverse-proxy templates (`deploy/Caddyfile` and `deploy/nginx.conf`) and setup guide (`docs/SELF_HOSTING.md`).
- Optional Firebase authentication and debounced Firestore sync driven purely by `VITE_FIREBASE_*` environment variables (gracefully disabled when unconfigured).
- Automated `.mirrorignore` rules and pre-push leak verification for Firebase rules/configs, keys, certs, database files, dumps, backups, and compose overrides.

### Security
- Added strict HTTP security headers and production CSP in `server.ts`, `vercel.json`, `deploy/Caddyfile`, and `deploy/nginx.conf`.
- Added early `404` blocking (`GET` and `HEAD`) for dotfiles (`.git`, `.env`, `.gitignore`, `.mirrorignore`, `.dockerignore`), source/config folders, rules, keys, and database backups — including encoded paths.
- Made all workspace, status, and granular REST API endpoints fail closed (`401`) unless authenticated.
- Minimized `/api/health` to `{ status, timestamp }` and removed storage-backend headers/fields and raw error details.
- Restricted local JSON workspace files to owner-only permissions (`0600`) and added a safe global error handler with graceful shutdown.

### Changed
- Removed project icons across the header breadcrumb, sidebar, overview, projects directory, and command palette for a cleaner text-first hierarchy.
- Removed the duplicate `Add item` / `Add work item` button in Work Items so a single primary button appears at every screen size.
- Fixed `Button` display-utility handling so responsive `hidden` classes work reliably in Tailwind v4.
- Removed the redundant sidebar search icon (keeping `Search ⌘K` in the top header) and duplicate empty-state create buttons in Overview, Work Items, Cycles, and Modules.
- Refreshed documentation and screenshots across `README.md`, `SECURITY.md`, `docs/ARCHITECTURE.md`, `docs/MIRRORING.md`, and `docs/screenshots/`.

## [1.0.0] — Initial Open-Source Release

### Added
- Invite-only authentication with **Email + Password** (`scrypt` hashing) and **6-box auto-verifying Email OTP** via Resend.
- Project management workspace: Projects, Work Items (List, Board, Table, Calendar, Timeline), Cycles, Modules, Saved Views, Pages, Intake triage, Analytics, and Command Palette (`⌘K`).
- Direct **Resend email composer** in **Team & Settings → Email**, invitation auto-send, sender defaults, and sent email history.
- **Team & Settings**: Overview, Members, Invitations, Email, Roles, General, Security, Appearance (Light / Dark / System), and Data (JSON Export / Import).
- Dual runtime support for Vercel serverless API routes (`api/**/*.ts`) and Express (`server.ts`).
- Supabase Postgres REST API persistence with RLS-enabled schema (`supabase/schema.sql`).
- Open-source documentation (`README.md`, `CONTRIBUTING.md`, `SECURITY.md`, `docs/ARCHITECTURE.md`, `docs/MIRRORING.md`, and MIT `LICENSE`).
