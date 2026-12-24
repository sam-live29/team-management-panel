# Agent Guidelines

## Firebase Configuration (CRITICAL)

- **NEVER** provision a new Firebase project, call `firebase_setup` / `ProvisionFirebase`, or create `firebase-applet-config.json`.
- **NEVER** generate or overwrite `firebase-blueprint.json`, `firestore.rules`, or `security_spec.md` unless explicitly requested by the user.
- Firebase credentials are already configured via `VITE_FIREBASE_*` environment variables on Vercel (read by `src/lib/firebase.ts`). Keep using those environment variables as-is.
