# Team Management Panel

A minimal, security-hardened team and project management panel built with **React 19**, **Vite**, **Tailwind CSS**, and **TypeScript**. Deploy it anywhere — **Docker / EC2 / VPS self-hosting** or **Vercel** — and choose **local JSON storage**, **Supabase Postgres**, or **Firebase (Google Sign-In + Firestore sync)**.

---

## Screenshots

### Password Login
![Password login screen](docs/screenshots/login.jpg)

### 6-Box Auto-Verifying Email OTP
![Email OTP verification screen](docs/screenshots/otp.jpg)

### Team & Settings Dashboard
![Team and Settings overview dashboard](docs/screenshots/dashboard.jpg)

### Work Items (Clean Toolbar, No Project Icons)
![Work items list view](docs/screenshots/work-items.jpg)

### Direct Email Composer (Resend)
![Direct email composer using Resend](docs/screenshots/email.jpg)

---

## Key Features

- **Invite-only authentication (no public signups)**
  - Email + Password login (`scrypt` hashed passwords with timing-safe verification)
  - 6-box unified Email OTP login with automatic verification on the 6th digit (via Resend)
  - Optional **Continue with Google** sign-in when Firebase (`VITE_FIREBASE_*`) is configured
  - Allowlisted access (`ADMIN_EMAIL`, `ALLOWED_EMAILS`, plus workspace members & invitations)
  - Stateless HMAC-SHA256 signed `HttpOnly` session cookies with origin validation
- **Flexible persistence**
  - **Built-in local storage:** Zero external setup — persists to `/app/data/plane-store.json` with owner-only permissions
  - **Supabase:** HTTPS REST API against `workspace_store` and `app_users` (RLS enabled)
  - **Firebase (optional):** Debounced Firestore sync when configured with your own `VITE_FIREBASE_*` keys
- **Focused, distraction-free UI**
  - Monochrome Light / Dark / System workspace without clutter, project icons, or duplicate toolbar actions
  - Projects, Work Items (List, Board, Table, Calendar, Timeline), Cycles, Modules, Saved Views, Pages, Intake triage, Analytics, and Command Palette (`⌘K` / `Ctrl+K`)
- **Built-in Resend email composer**
  - Send direct emails to members or external recipients (up to 10 per send) from **Team & Settings → Email**
  - Send or resend invitation emails directly from **Invitations**
  - Custom display name, reply-to defaults, and sent email history log
- **Full workspace settings**
  - Tabs: **Overview**, **Members**, **Invitations**, **Email**, **Roles**, **General**, **Security**, **Appearance**, and **Data**
  - Light / Dark / System theme selector, password management, default landing section, visibility defaults, and JSON Backup Export / Import
- **Hardened by default**
  - Multi-stage, non-root Docker setup with read-only root filesystem, dropped Linux capabilities, and ready-to-use Caddy & Nginx configs
  - Strict HTTP security headers, stripped server banners, minimal `/api/health`, fail-closed API authentication, and `404` blocking for dotfiles, configs, rules, and database files
  - Automated private-to-public mirror workflow with leak scanning (`.mirrorignore` + `.github/workflows/mirror-public.yml`)

---

## Architecture

```mermaid
flowchart LR
  Browser["React 19 SPA (Vite)"] -->|HttpOnly Cookie / Bearer| API["Express Server or /api/* Serverless"]
  API -->|Optional| Local["Local JSON Volume (/app/data)"]
  API -->|Optional HTTPS REST| Supabase["Supabase Postgres"]
  Browser -->|Optional| Firebase["Firebase Auth & Firestore"]
  API -->|Optional HTTPS API| Resend["Resend Email API"]
```

- **[docs/SELF_HOSTING.md](docs/SELF_HOSTING.md)** — EC2 / VPS / Docker Compose deployment with Caddy or Nginx HTTPS
- **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** — Runtime architecture, auth, storage, and security layers
- **[docs/MIRRORING.md](docs/MIRRORING.md)** — One-way private-to-public GitHub mirroring without leaking rules or history

---

## Quick Start (Local Development)

### Prerequisites
- Node.js 20+ (Node 22 used in Docker)
- npm

### 1. Clone and install
```bash
git clone https://github.com/sam-live29/team-management-panel.git
cd team-management-panel
npm install
```

### 2. Configure environment variables
```bash
cp .env.example .env
```

Fill in at least:
```env
ADMIN_EMAIL=you@example.com
ADMIN_PASSWORD=your-strong-password
SESSION_SECRET=replace-with-random-32-char-secret
```

Optional integrations:
- `RESEND_API_KEY` + `RESEND_FROM_EMAIL` for Email OTP and direct emails
- `SUPABASE_URL` + `SUPABASE_PUBLISHABLE_KEY` + `SUPABASE_SECRET_KEY` for Supabase persistence
- `VITE_FIREBASE_*` for optional Google Sign-In and Firestore sync

### 3. Start the dev server
```bash
npm run dev
```
Open `http://localhost:3000` and log in with your `ADMIN_EMAIL`.

---

## Self-Hosting (Docker / EC2 / VPS)

```bash
cp .env.example .env
# Set APP_URL, DOMAIN, ADMIN_EMAIL, ADMIN_PASSWORD, SESSION_SECRET, API_SECRET
docker compose --profile tls up -d --build
```

See **[docs/SELF_HOSTING.md](docs/SELF_HOSTING.md)** for full instructions including Nginx, database choices, backups, and a production security checklist.

---

## Deploying to Vercel

1. Push the repository to GitHub and import it into **Vercel**.
2. Configure environment variables from `.env.example` in Vercel Project Settings.

| Variable | Required | Description |
| --- | --- | --- |
| `ADMIN_EMAIL` | Yes | Email allowed to log in as the initial Admin (comma, semicolon, or space-separated supported) |
| `ADMIN_PASSWORD` | Optional | Admin password (min 8 chars). Authoritative for `ADMIN_EMAIL` — overrides any saved hash so rotating it in Vercel works immediately after redeploying |
| `ALLOWED_EMAILS` | Optional | Additional comma-separated emails allowed before adding them in the UI |
| `SESSION_SECRET` | Recommended | Random 32+ char secret used to sign session & OTP cookies |
| `API_SECRET` | Recommended | Random 32+ char Bearer token for programmatic API access |
| `RESEND_API_KEY` | For email | Resend API key for OTP sign-in and direct workspace emails |
| `RESEND_FROM_EMAIL` | Recommended | Verified sender address, e.g. `Team <noreply@yourdomain.com>` |
| `SUPABASE_URL` | For Supabase | Your Supabase project URL (`https://xxxx.supabase.co`) |
| `SUPABASE_SECRET_KEY` | For Supabase | Supabase secret / service role key (**server-side only**, never `VITE_*`) |
| `VITE_FIREBASE_*` | For Firebase | Optional public Firebase web config for Google Sign-In & Firestore sync (enforce strict Firestore rules) |
| `APP_URL` | Recommended | Canonical production URL (e.g. `https://app.yourdomain.com`) for origin checks & unsubscribe links |

3. If using Supabase, run **[supabase/schema.sql](supabase/schema.sql)** once in **Supabase → SQL Editor** (enables RLS and revokes `anon`/`authenticated` table privileges).
4. **Redeploy** on Vercel after adding or changing any environment variables (especially `ADMIN_EMAIL` and `ADMIN_PASSWORD`).

---

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start Express + Vite dev server on port 3000 |
| `npm run lint` | Run TypeScript typechecking (`tsc --noEmit`) |
| `npm run build` | Build frontend (`dist/`) and Express server (`dist-server/server.js`) |
| `npm start` | Run the production Express bundle |

---

## Documentation

- [Self-Hosting Guide (Docker / EC2 / VPS)](docs/SELF_HOSTING.md)
- [Architecture Overview](docs/ARCHITECTURE.md)
- [Private-to-Public GitHub Mirroring Guide](docs/MIRRORING.md)
- [Contributing Guide](CONTRIBUTING.md)
- [Security Policy](SECURITY.md)
- [Changelog](CHANGELOG.md)

---

## License

Released under the [MIT License](LICENSE).
