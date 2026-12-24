# Contributing

Thank you for your interest in contributing to Team Management Panel!

## Getting Started

1. Fork this repository and clone your fork locally.
2. Install dependencies:
   ```bash
   npm install
   ```
3. Copy `.env.example` to `.env` and add your local test values (never commit `.env`).
4. Start the development server:
   ```bash
   npm run dev
   ```

## Guidelines

- **Keep changes minimal and focused** — avoid unrelated refactors.
- **Follow the monochrome design system** — use the existing CSS variables (`--bg-canvas`, `--bg-surface`, `--border`, `--fg-primary`, `--fg-secondary`, `--fg-muted`) and avoid introducing bright colors or unnecessary pills/badges.
- **Server-side ESM compatibility** — all relative imports inside `api/` and `server/` must use explicit `.js` extensions so Vercel Node.js ESM bundles resolve cleanly.
- **Security first** — never commit API keys, secrets, or real user data. Keep privileged calls server-side behind authenticated routes and origin checks.
- **UI feedback** — use fixed-height inline error slots (to prevent layout shifts) and the shared `<Toast />` component.

## Before Opening a Pull Request

Run both checks and make sure they pass with zero errors:

```bash
npm run lint
npm run build
```

Then open a Pull Request with a brief summary of what changed and why. Include screenshots for any UI updates.
