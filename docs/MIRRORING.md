# Mirroring a Private Main Repo to a Public Open-Source Repo (One GitHub Account)

You **do not need two GitHub accounts** to keep your production repo private while publishing a clean public open-source copy.

With a single GitHub account, you simply create **two repositories**:
1. **Private main repo** (e.g. `your-username/team-management-panel-private`) — connected to your production Vercel deployment, private workflows, and real git history.
2. **Public mirror repo** (e.g. `your-username/team-management-panel`) — safe for the world to browse, star, and fork.

> **Why not push your private repo directly as public?**
> Pushing your real git history can expose old commits that contained private domains, personal emails, deleted config files, or accidentally committed keys. **Always squash into a single clean commit** when mirroring to public.

---

## Step 1: Create the Public Repository

On your same GitHub account (or inside a free GitHub **Organization** you create under that account for cleaner branding):

1. Go to **GitHub → New repository**.
2. Name it (e.g. `team-management-panel`).
3. Set visibility to **Public**.
4. Leave it **empty** (do not initialize with README/license — the mirror will push yours).

---

## Step 2: Create a Scoped Token (Protects Your Main Repo)

Never give a mirror script your full account token. Instead, create a **Fine-Grained Personal Access Token** locked strictly to the **one public repo**:

1. Go to **GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
2. **Token name:** `public-mirror-writer`
3. **Expiration:** 90 days or 1 year (remember to rotate it).
4. **Repository access:** Select **Only select repositories** → pick **only** the public mirror repo (`team-management-panel`).
   - Do **NOT** grant access to your private repo or any other repo.
5. **Permissions → Repository permissions:**
   - **Contents:** `Read and write`
   - Everything else: `No access`
6. Click **Generate token** and copy it immediately.

Even if this token were ever leaked, an attacker could **only** touch the public mirror — your private main repo remains completely untouchable.

---

## Step 3: Add the Token as a Secret in Your PRIVATE Repo

1. Open your **private main repo → Settings → Secrets and variables → Actions**.
2. Click **New repository secret**:
   - Name: `PUBLIC_MIRROR_TOKEN`
   - Value: paste the fine-grained token from Step 2.
3. Also add a variable (or secret):
   - Name: `PUBLIC_MIRROR_REPO`
   - Value: `your-username/team-management-panel`

---

## Step 4: How the One-Way Mirror Workflow Works

The workflow is already enabled at **`.github/workflows/mirror-public.yml`**.

What this workflow does on every push to `main` (or manual trigger):
1. Checks out your private repo.
2. Copies files to a clean temporary folder while **excluding** private/sensitive files:
   - `.env*` (except `.env.example`)
   - `data/`, local database files (`*.db`, `*.sqlite*`, `*.dump`, `*.bak`), and `docker-compose.override.yml`
   - Firebase rules, blueprints, local config, and security specs (`*.rules`, `firebase-applet-config.json`, `firebase-blueprint.json`, `security_spec.md`, `.firebase/`, `.firebaserc`)
   - Certificates, private keys, and service account JSON files (`*.pem`, `*.key`, `*.p12`, `*.pfx`, `*service-account*.json`)
   - `.github/workflows/mirror-public.yml` and `.mirrorignore` (so the public repo doesn't try to mirror itself)
3. Runs a pre-push leak check that aborts if blocked files, unexpected `.sql` files, or secret patterns are found.
4. Initializes a brand-new **orphan git repo** (zero private commit history!).
5. Creates one clean commit using the generic GitHub Actions bot email (`noreply@github.com`) — your personal email is not leaked.
6. Force-pushes that single clean snapshot to `main` on the **public** mirror repo.

---

## Step 5: Protect Your Private Main Repo Settings

In your **private main repo → Settings**:
- **General → Danger Zone:** Keep visibility **Private**.
- **Branches → Branch protection rules (`main`):** Enable *Require a pull request before merging* if collaborating with others.
- **Vercel / Hosting:** Connect Vercel **only** to your private repo. That way production environment variables and deploy hooks stay private.

---

## How to Handle Open-Source Pull Requests

- Contributors open PRs on the **public** repo.
- You review them publicly on GitHub.
- Do **not** merge blindly into the public repo — because the next mirror push will overwrite the public snapshot!
- Instead, cherry-pick/apply approved changes into your **private** repo (e.g. `git apply` the `.patch` from the PR URL), commit to `main`, and let the workflow automatically sync the updated code back to the public repo.

---

## Quick Safety Checklist Before First Mirror

- [ ] No real API keys, passwords, or `.env` files exist in the repo.
- [ ] Run a quick search for personal emails or internal hostnames before mirroring:
  ```bash
  grep -rnIE 'gmail\.com|re_[A-Za-z0-9]{10,}|sb_secret_' . --exclude-dir=node_modules --exclude-dir=.git
  ```
- [ ] Update placeholder URLs/names in `README.md` if you don't want your custom domain shown publicly.
- [ ] Verify the Fine-Grained PAT only has access to the **public** mirror repo.
