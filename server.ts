import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express, { NextFunction, Request, Response } from 'express';
import { createSeedState } from './src/data/seedData';
import type { PlaneStoreState, Project, ProjectState, WorkItem } from './src/types/plane';
import { getNextSequenceId } from './src/utils/planeLogic';
import { createSupabaseServerClient } from './src/utils/supabase.server';
import { registerCustomAuthRoutes } from './server/auth.js';
import {
  handleEmailMessages,
  handleEmailPreferences,
  handleEmailStatus,
  handleEmailUnsubscribe,
  handleSendEmail,
} from './server/emailCore.js';
import {
  handleHealth,
  handleResetStore,
  handleStoreRequest,
  isAuthorizedRequest,
} from './server/storeCore.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const NODE_ENV = process.env.NODE_ENV || 'development';
const IS_PROD = NODE_ENV === 'production';
const API_ONLY = process.env.API_ONLY === 'true';

const DEFAULT_DATA_DIR = path.resolve(process.cwd(), 'data');

function resolveSafeDataFile(): string {
  const raw = (process.env.DATA_FILE || '').trim();
  if (!raw) {
    return path.join(DEFAULT_DATA_DIR, 'plane-store.json');
  }
  const resolved = path.resolve(DEFAULT_DATA_DIR, path.basename(raw));
  if (!resolved.startsWith(DEFAULT_DATA_DIR + path.sep)) {
    return path.join(DEFAULT_DATA_DIR, 'plane-store.json');
  }
  return resolved;
}

const DATA_FILE = resolveSafeDataFile();

const ALLOWED_ORIGINS = (process.env.FRONTEND_ORIGIN || '')
  .split(',')
  .map((o) => o.trim().replace(/\/+$/, ''))
  .filter(Boolean);

function isValidStoreState(value: unknown): value is PlaneStoreState {
  if (!value || typeof value !== 'object') return false;
  const s = value as Record<string, unknown>;
  return (
    typeof s.workspace === 'object' &&
    s.workspace !== null &&
    Array.isArray(s.members) &&
    Array.isArray(s.projects) &&
    Array.isArray(s.states) &&
    Array.isArray(s.labels) &&
    Array.isArray(s.workItems) &&
    Array.isArray(s.cycles) &&
    Array.isArray(s.modules) &&
    Array.isArray(s.views) &&
    Array.isArray(s.pages) &&
    Array.isArray(s.intakeItems)
  );
}

function loadStore(): PlaneStoreState {
  try {
    if (!fs.existsSync(DATA_FILE)) {
      const seed = createSeedState();
      saveStore(seed);
      return seed;
    }
    const raw = fs.readFileSync(DATA_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    if (isValidStoreState(parsed)) {
      return parsed;
    }
  } catch (err) {
    console.warn('[plane-api] Could not read data file, seeding defaults:', (err as Error).message);
  }
  const seed = createSeedState();
  saveStore(seed);
  return seed;
}

function saveStore(next: PlaneStoreState): void {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  const tmpFile = `${DATA_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(next, null, 2), { encoding: 'utf-8', mode: 0o600 });
  fs.renameSync(tmpFile, DATA_FILE);
}

let store: PlaneStoreState = loadStore();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '2mb' }));

// CORS for configured frontend origins
app.use((req: Request, res: Response, next: NextFunction) => {
  const origin = req.headers.origin;
  if (origin) {
    const normalized = origin.replace(/\/+$/, '');
    const sameHost =
      normalized === `http://${req.headers.host}` ||
      normalized === `https://${req.headers.host}`;
    const explicitlyAllowed = ALLOWED_ORIGINS.includes(normalized);
    if (sameHost || explicitlyAllowed) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,X-Requested-With');
    } else if (req.path.startsWith('/api/') && ALLOWED_ORIGINS.length > 0) {
      res.status(403).json({ error: 'Origin not allowed' });
      return;
    }
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

const BLOCKED_EXACT_BASENAMES = new Set([
  'firestore.rules',
  'draft_firestore.rules',
  'firestore.rules.test.ts',
  'firestore.indexes.json',
  'firebase.json',
  'firebase-applet-config.json',
  'firebase-blueprint.json',
  'security_spec.md',
  'eslint.config.js',
  'dockerfile',
  'docker-compose.yml',
  'docker-compose.yaml',
  'docker-compose.override.yml',
  'caddyfile',
  'nginx.conf',
  'vercel.json',
  'package.json',
  'package-lock.json',
  'bun.lock',
  'bun.lockb',
  'tsconfig.json',
  'vite.config.ts',
  'server.ts',
  'plane-store.json',
  'readme.md',
  'security.md',
  'contributing.md',
  'changelog.md',
  'license',
  '_redirects',
]);

const BLOCKED_EXTENSIONS = new Set([
  '.env',
  '.rules',
  '.pem',
  '.key',
  '.p12',
  '.pfx',
  '.crt',
  '.cer',
  '.sql',
  '.sqlite',
  '.sqlite3',
  '.db',
  '.dump',
  '.bak',
  '.old',
  '.orig',
  '.tmp',
  '.log',
  '.map',
  '.sh',
  '.yml',
  '.yaml',
  '.toml',
  '.ini',
  '.conf',
]);

const ALWAYS_BLOCKED_PREFIXES = ['/data', '/server', '/dist-server', '/supabase', '/deploy', '/docs'];
const PROD_BLOCKED_PREFIXES = ['/src', '/node_modules'];

function decodePathSafely(rawPath: string): string | null {
  let current = rawPath;
  for (let i = 0; i < 2; i++) {
    try {
      const next = decodeURIComponent(current);
      if (next === current) break;
      current = next;
    } catch {
      return null;
    }
  }
  if (current.includes('\0')) return null;
  return current.replace(/\\/g, '/');
}

function isBlockedPath(decodedPath: string): boolean {
  const lower = decodedPath.toLowerCase();
  const segments = lower.split('/').filter(Boolean);

  // Block path traversal segments
  if (segments.some((seg) => seg === '..')) return true;

  // Block dotfiles and dot-directories (.git, .env, .gitignore, .mirrorignore, .dockerignore, .github, etc.)
  // Allow Vite's internal dev dependency cache only outside production.
  const isDevViteCache = !IS_PROD && lower.startsWith('/node_modules/.vite/');
  if (!isDevViteCache && segments.some((seg) => seg.startsWith('.'))) {
    return true;
  }

  const normalized = path.posix.normalize(lower);
  const blockedPrefixes = IS_PROD
    ? [...ALWAYS_BLOCKED_PREFIXES, ...PROD_BLOCKED_PREFIXES]
    : ALWAYS_BLOCKED_PREFIXES;
  for (const prefix of blockedPrefixes) {
    if (normalized === prefix || normalized.startsWith(`${prefix}/`)) {
      return true;
    }
  }

  const base = path.posix.basename(normalized);
  if (BLOCKED_EXACT_BASENAMES.has(base)) return true;
  if (base.startsWith('.env') || base.includes('serviceaccount') || base.includes('service-account')) {
    return true;
  }

  const ext = path.posix.extname(base);
  if (BLOCKED_EXTENSIONS.has(ext)) return true;
  if (IS_PROD && (ext === '.ts' || ext === '.tsx') && !normalized.startsWith('/api/')) {
    return true;
  }

  return false;
}

const PROD_CSP = [
  "default-src 'self'",
  "script-src 'self' https://apis.google.com https://accounts.google.com https://www.gstatic.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: blob: https:",
  "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://*.googleapis.com wss://*.googleapis.com https://*.firebaseio.com wss://*.firebaseio.com https://*.firebaseapp.com https://accounts.google.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://api.resend.com",
  "frame-src 'self' https://*.firebaseapp.com https://*.web.app https://accounts.google.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

// Hardened security headers (skip X-Frame-Options/CSP in dev so AI Studio preview iframe works seamlessly)
app.use((req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader(
    'Permissions-Policy',
    'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()'
  );
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');

  if (IS_PROD || req.secure || req.headers['x-forwarded-proto'] === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  if (IS_PROD) {
    res.setHeader('Content-Security-Policy', PROD_CSP);
    if (process.env.ALLOW_IFRAME === 'false') {
      res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    }
  }

  if (req.path.startsWith('/api/')) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  }

  next();
});

// Block dotfiles, hidden directories, source/config files, backups, and rules for ALL methods (including HEAD)
app.use((req: Request, res: Response, next: NextFunction) => {
  const decoded = decodePathSafely(req.path);
  if (decoded === null) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(400).end();
    return;
  }
  if (isBlockedPath(decoded)) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.status(404);
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    res.type('text/plain').send('Not found');
    return;
  }
  next();
});

// Fail-closed auth middleware: requires valid session cookie (with origin check for mutations),
// valid API_SECRET Bearer token, or valid Supabase access token.
async function requireApiSecret(req: Request, res: Response, next: NextFunction) {
  const isMutation = req.method !== 'GET' && req.method !== 'HEAD';
  const auth = await isAuthorizedRequest(req, ALLOWED_ORIGINS, isMutation);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error || 'Unauthorized' });
    return;
  }
  next();
}

// Custom Email+Password & Resend Email OTP auth routes
registerCustomAuthRoutes(app, ALLOWED_ORIGINS);

// Direct email sending via Resend API
app.get('/api/email/status', (req: Request, res: Response) => {
  handleEmailStatus(req, res);
});

app.post('/api/email/send', (req: Request, res: Response) => {
  void handleSendEmail(req, res, ALLOWED_ORIGINS);
});

app.get('/api/email/messages', (req: Request, res: Response) => {
  void handleEmailMessages(req, res);
});

app.get('/api/email/unsubscribe', (req: Request, res: Response) => {
  void handleEmailUnsubscribe(req, res);
});

app.post('/api/email/unsubscribe', (req: Request, res: Response) => {
  void handleEmailUnsubscribe(req, res);
});

app.get('/api/email/preferences', (req: Request, res: Response) => {
  void handleEmailPreferences(req, res, ALLOWED_ORIGINS);
});

app.post('/api/email/preferences', (req: Request, res: Response) => {
  void handleEmailPreferences(req, res, ALLOWED_ORIGINS);
});

// Health check endpoint
app.get('/api/health', (req: Request, res: Response) => {
  void handleHealth(req, res);
});

app.get('/api/supabase/status', requireApiSecret, async (req: Request, res: Response) => {
  try {
    const supabase = createSupabaseServerClient(req, res);
    const { data, error } = await supabase.auth.getSession();
    if (error) {
      res.status(502).json({
        configured: true,
        connected: false,
      });
      return;
    }
    res.json({
      configured: true,
      connected: true,
      hasSession: Boolean(data.session),
    });
  } catch {
    res.status(503).json({
      configured: false,
      connected: false,
    });
  }
});

// Full workspace sync endpoints (shared with Vercel serverless /api/store and /api/reset)
app.get('/api/store', (req: Request, res: Response) => {
  void handleStoreRequest(req, res, ALLOWED_ORIGINS);
});

app.put('/api/store', (req: Request, res: Response) => {
  void handleStoreRequest(req, res, ALLOWED_ORIGINS);
});

app.post('/api/reset', (req: Request, res: Response) => {
  void handleResetStore(req, res, ALLOWED_ORIGINS);
});

// Granular REST endpoints
app.get('/api/projects', requireApiSecret, (_req: Request, res: Response) => {
  res.json(store.projects);
});

app.post('/api/projects', requireApiSecret, (req: Request, res: Response) => {
  const { name, identifier, description, color, network } = req.body ?? {};
  if (typeof name !== 'string' || !name.trim()) {
    res.status(400).json({ error: 'Project name is required' });
    return;
  }
  const id = `proj-${crypto.randomBytes(4).toString('hex')}`;
  const cleanId =
    typeof identifier === 'string' && identifier.trim()
      ? identifier.trim().toUpperCase().slice(0, 5)
      : name.trim().replace(/[^a-zA-Z]/g, '').slice(0, 3).toUpperCase() || 'PRJ';
  const project: Project = {
    id,
    name: name.trim(),
    identifier: cleanId,
    description: typeof description === 'string' ? description.trim() : '',
    icon: 'layers',
    color: typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color) ? color : '#3f76ff',
    network: network === 'private' ? 'private' : 'public',
    leadId: store.workspace.currentUserId,
    memberIds: store.members.map((m) => m.id),
    isFavorite: false,
    createdAt: new Date().toISOString(),
    coverGradient: 'from-blue-600 to-indigo-700',
  };
  const defaultStates: ProjectState[] = [
    { id: `${id}-backlog`, projectId: id, name: 'Backlog', group: 'backlog', color: '#94a3b8', order: 0 },
    { id: `${id}-todo`, projectId: id, name: 'Todo', group: 'unstarted', color: '#3f76ff', order: 1 },
    { id: `${id}-in-progress`, projectId: id, name: 'In Progress', group: 'started', color: '#f59e0b', order: 2 },
    { id: `${id}-done`, projectId: id, name: 'Done', group: 'completed', color: '#16a34a', order: 3 },
    { id: `${id}-cancelled`, projectId: id, name: 'Cancelled', group: 'cancelled', color: '#dc2626', order: 4 },
  ];
  store = {
    ...store,
    projects: [...store.projects, project],
    states: [...store.states, ...defaultStates],
  };
  saveStore(store);
  res.status(201).json(project);
});

app.get('/api/work-items', requireApiSecret, (req: Request, res: Response) => {
  const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : '';
  const items = projectId
    ? store.workItems.filter((w) => w.projectId === projectId)
    : store.workItems;
  res.json(items);
});

app.post('/api/work-items', requireApiSecret, (req: Request, res: Response) => {
  const body = req.body ?? {};
  if (typeof body.projectId !== 'string' || !store.projects.some((p) => p.id === body.projectId)) {
    res.status(400).json({ error: 'Valid projectId is required' });
    return;
  }
  if (typeof body.title !== 'string' || !body.title.trim()) {
    res.status(400).json({ error: 'Work item title is required' });
    return;
  }
  const now = new Date().toISOString();
  const seq = getNextSequenceId(store.workItems, body.projectId);
  const fallbackState =
    store.states.find((s) => s.projectId === body.projectId && s.group === 'backlog') ??
    store.states.find((s) => s.projectId === body.projectId);
  const stateId =
    typeof body.stateId === 'string' && store.states.some((s) => s.id === body.stateId)
      ? body.stateId
      : fallbackState?.id ?? `${body.projectId}-backlog`;
  const chosenState = store.states.find((s) => s.id === stateId);
  const validPriorities = new Set(['urgent', 'high', 'medium', 'low', 'none']);
  const item: WorkItem = {
    id: `wi-${crypto.randomBytes(5).toString('hex')}`,
    projectId: body.projectId,
    sequenceId: seq,
    title: body.title.trim(),
    description: typeof body.description === 'string' ? body.description.trim() : '',
    stateId,
    priority: validPriorities.has(body.priority) ? body.priority : 'none',
    assigneeIds: Array.isArray(body.assigneeIds) ? body.assigneeIds.filter((x: unknown) => typeof x === 'string') : [],
    labelIds: Array.isArray(body.labelIds) ? body.labelIds.filter((x: unknown) => typeof x === 'string') : [],
    cycleId: typeof body.cycleId === 'string' ? body.cycleId : null,
    moduleIds: Array.isArray(body.moduleIds) ? body.moduleIds.filter((x: unknown) => typeof x === 'string') : [],
    estimatePoint: typeof body.estimatePoint === 'number' ? body.estimatePoint : null,
    startDate: typeof body.startDate === 'string' ? body.startDate : null,
    targetDate: typeof body.targetDate === 'string' ? body.targetDate : null,
    completedAt: chosenState?.group === 'completed' ? now : null,
    createdById: store.workspace.currentUserId,
    createdAt: now,
    updatedAt: now,
    subscribedIds: [store.workspace.currentUserId],
    subItems: [],
    comments: [
      {
        id: `act-${crypto.randomBytes(4).toString('hex')}`,
        authorId: store.workspace.currentUserId,
        body: 'created this work item.',
        createdAt: now,
        kind: 'activity',
      },
    ],
  };
  store = { ...store, workItems: [item, ...store.workItems] };
  saveStore(store);
  res.status(201).json(item);
});

app.patch('/api/work-items/:id', requireApiSecret, (req: Request, res: Response) => {
  const { id } = req.params;
  const existing = store.workItems.find((w) => w.id === id);
  if (!existing) {
    res.status(404).json({ error: 'Work item not found' });
    return;
  }
  const body = req.body ?? {};
  const allowedPriorities = new Set(['urgent', 'high', 'medium', 'low', 'none']);
  const patch: Partial<WorkItem> = {};
  if (typeof body.title === 'string' && body.title.trim()) patch.title = body.title.trim();
  if (typeof body.description === 'string') patch.description = body.description;
  if (typeof body.stateId === 'string' && store.states.some((s) => s.id === body.stateId)) {
    patch.stateId = body.stateId;
  }
  if (typeof body.priority === 'string' && allowedPriorities.has(body.priority)) {
    patch.priority = body.priority as WorkItem['priority'];
  }
  if (body.cycleId === null || typeof body.cycleId === 'string') patch.cycleId = body.cycleId;
  if (body.estimatePoint === null || typeof body.estimatePoint === 'number') {
    patch.estimatePoint = body.estimatePoint;
  }
  if (body.startDate === null || typeof body.startDate === 'string') patch.startDate = body.startDate;
  if (body.targetDate === null || typeof body.targetDate === 'string') patch.targetDate = body.targetDate;
  if (Array.isArray(body.assigneeIds)) patch.assigneeIds = body.assigneeIds.filter((x: unknown) => typeof x === 'string');
  if (Array.isArray(body.labelIds)) patch.labelIds = body.labelIds.filter((x: unknown) => typeof x === 'string');
  if (Array.isArray(body.moduleIds)) patch.moduleIds = body.moduleIds.filter((x: unknown) => typeof x === 'string');

  const now = new Date().toISOString();
  let completedAt = existing.completedAt;
  if (patch.stateId && patch.stateId !== existing.stateId) {
    const nextState = store.states.find((s) => s.id === patch.stateId);
    completedAt = nextState?.group === 'completed' ? now : null;
  }
  const updated: WorkItem = { ...existing, ...patch, completedAt, updatedAt: now };
  store = {
    ...store,
    workItems: store.workItems.map((w) => (w.id === id ? updated : w)),
  };
  saveStore(store);
  res.json(updated);
});

app.delete('/api/work-items/:id', requireApiSecret, (req: Request, res: Response) => {
  const { id } = req.params;
  const before = store.workItems.length;
  store = { ...store, workItems: store.workItems.filter((w) => w.id !== id) };
  if (store.workItems.length === before) {
    res.status(404).json({ error: 'Work item not found' });
    return;
  }
  saveStore(store);
  res.status(204).end();
});

app.get('/api/cycles', requireApiSecret, (_req: Request, res: Response) => res.json(store.cycles));
app.get('/api/modules', requireApiSecret, (_req: Request, res: Response) => res.json(store.modules));
app.get('/api/views', requireApiSecret, (_req: Request, res: Response) => res.json(store.views));
app.get('/api/pages', requireApiSecret, (_req: Request, res: Response) => res.json(store.pages));
app.get('/api/intake', requireApiSecret, (_req: Request, res: Response) => res.json(store.intakeItems));

app.use('/api/*', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'API route not found' });
});

async function start() {
  if (!API_ONLY) {
    if (!IS_PROD) {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } else {
      const distDir = path.resolve(process.cwd(), 'dist');
      if (fs.existsSync(distDir)) {
        app.use(
          express.static(distDir, {
            dotfiles: 'deny',
            index: false,
            etag: true,
            setHeaders: (res, filePath) => {
              if (filePath.endsWith(`${path.sep}index.html`)) {
                res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
                res.setHeader('Pragma', 'no-cache');
              } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
                res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
              }
            },
          })
        );
        app.get('*', (req: Request, res: Response) => {
          const ext = path.posix.extname(req.path.toLowerCase());
          if (req.path.startsWith('/assets/') || (ext && ext !== '.html')) {
            res.status(404);
            if (req.method === 'HEAD') {
              res.end();
              return;
            }
            res.type('text/plain').send('Not found');
            return;
          }
          res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
          res.setHeader('Pragma', 'no-cache');
          res.sendFile(path.join(distDir, 'index.html'));
        });
      }
    }
  }

  // Global error handler — never expose stack traces or internal details
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    const statusCandidate =
      typeof err === 'object' && err !== null && 'status' in err && typeof err.status === 'number'
        ? err.status
        : 500;
    const status =
      statusCandidate === 400 || statusCandidate === 413 || statusCandidate === 404
        ? statusCandidate
        : 500;
    const message =
      status === 400
        ? 'Invalid request body'
        : status === 413
          ? 'Request payload too large'
          : status === 404
            ? 'Not found'
            : 'Internal server error';
    if (res.headersSent) return;
    if (req.path.startsWith('/api/')) {
      res.status(status).json({ error: message });
      return;
    }
    res.status(status).type('text/plain').send(message);
  });

  const server = app.listen(PORT, HOST, () => {
    console.log(
      `[plane-api] listening on http://${HOST}:${PORT} (mode=${NODE_ENV}, apiOnly=${API_ONLY})`
    );
  });

  const shutdown = () => {
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

start().catch(() => {
  console.error('[plane-api] Failed to start server.');
  process.exit(1);
});
