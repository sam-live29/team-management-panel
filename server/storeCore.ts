import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createSeedState } from '../src/data/seedData.js';
import type { PlaneStoreState } from '../src/types/plane.js';
import { getAuthenticatedUser, getAppUrl, type CustomAuthUser } from './authCore.js';

const WORKSPACE_ROW_ID = 'default';
const MAX_STORE_BODY_BYTES = 2 * 1024 * 1024; // 2 MB

type NodeReq = IncomingMessage & {
  body?: unknown;
  query?: Record<string, unknown>;
  secure?: boolean;
};

const globalStoreCache = globalThis as typeof globalThis & {
  __tmFallbackStore?: PlaneStoreState;
};

function getSupabaseUrl(): string {
  return (process.env['SUPABASE_URL'] || process.env['VITE_SUPABASE_URL'] || '')
    .trim()
    .replace(/\/+$/, '');
}

function getSupabaseSecretKey(): string {
  return (process.env['SUPABASE_SECRET_KEY'] || '').trim();
}

export function isSupabaseDbConfigured(): boolean {
  return Boolean(getSupabaseUrl() && getSupabaseSecretKey());
}

function getLocalDataFile(): string {
  const defaultDir = path.resolve(process.cwd(), 'data');
  const raw = (process.env['DATA_FILE'] || '').trim();
  if (!raw) return path.join(defaultDir, 'plane-store.json');
  const resolved = path.resolve(defaultDir, path.basename(raw));
  if (!resolved.startsWith(defaultDir + path.sep)) {
    return path.join(defaultDir, 'plane-store.json');
  }
  return resolved;
}

function getHeader(req: NodeReq, name: string): string | undefined {
  const val = req.headers[name.toLowerCase()];
  if (Array.isArray(val)) return val[0];
  return val;
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(payload);
}

function isAllowedOrigin(req: NodeReq, allowedOrigins: string[]): boolean {
  const origin = getHeader(req, 'origin');
  if (!origin) return false;
  const normalized = origin.replace(/\/+$/, '');
  let expected = 'http://localhost:3000';
  try {
    expected = new URL(getAppUrl()).origin;
  } catch {
    // keep default
  }
  const host = getHeader(req, 'x-forwarded-host') || getHeader(req, 'host') || '';
  const sameHost = Boolean(host) && (normalized === `http://${host}` || normalized === `https://${host}`);
  const vercelProd = (process.env['VERCEL_PROJECT_PRODUCTION_URL'] || '')
    .trim()
    .replace(/^https?:\/\//, '')
    .replace(/\/+$/, '');
  const vercelPreview = (process.env['VERCEL_URL'] || '')
    .trim()
    .replace(/^https?:\/\//, '')
    .replace(/\/+$/, '');
  const matchesVercel =
    (Boolean(vercelProd) && normalized === `https://${vercelProd}`) ||
    (Boolean(vercelPreview) && normalized === `https://${vercelPreview}`);

  return normalized === expected || sameHost || matchesVercel || allowedOrigins.includes(normalized);
}

export function isValidStoreState(value: unknown): value is PlaneStoreState {
  if (!value || typeof value !== 'object') return false;
  const s = value as Record<string, unknown>;
  return (
    typeof s['workspace'] === 'object' &&
    s['workspace'] !== null &&
    Array.isArray(s['members']) &&
    Array.isArray(s['projects']) &&
    Array.isArray(s['states']) &&
    Array.isArray(s['labels']) &&
    Array.isArray(s['workItems']) &&
    Array.isArray(s['cycles']) &&
    Array.isArray(s['modules']) &&
    Array.isArray(s['views']) &&
    Array.isArray(s['pages']) &&
    Array.isArray(s['intakeItems'])
  );
}

async function readJsonBody(req: NodeReq): Promise<unknown> {
  if (req.body && typeof req.body === 'object') {
    return req.body;
  }
  if (typeof req.body === 'string' && req.body.trim()) {
    try {
      return JSON.parse(req.body);
    } catch {
      return null;
    }
  }
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_STORE_BODY_BYTES) {
        req.destroy();
        resolve(null);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve(null);
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        resolve(null);
      }
    });
    req.on('error', () => resolve(null));
  });
}

function supabaseHeaders(): Record<string, string> {
  const key = getSupabaseSecretKey();
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
  };
}

function readLocalStore(): PlaneStoreState {
  if (!process.env['VERCEL']) {
    try {
      const file = getLocalDataFile();
      if (fs.existsSync(file)) {
        const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'));
        if (isValidStoreState(parsed)) {
          globalStoreCache.__tmFallbackStore = parsed;
          return parsed;
        }
      }
    } catch {
      // fall through to seed
    }
  }
  if (!globalStoreCache.__tmFallbackStore) {
    globalStoreCache.__tmFallbackStore = createSeedState();
  }
  return globalStoreCache.__tmFallbackStore;
}

function writeLocalStore(next: PlaneStoreState): void {
  globalStoreCache.__tmFallbackStore = next;
  if (process.env['VERCEL']) return; // Read-only serverless filesystem on Vercel
  try {
    const file = getLocalDataFile();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2), { encoding: 'utf-8', mode: 0o600 });
    fs.renameSync(tmp, file);
  } catch {
    // Keep memory copy if filesystem is read-only
  }
}

export async function loadWorkspaceStore(): Promise<{
  state: PlaneStoreState;
  backend: 'supabase' | 'local';
}> {
  if (isSupabaseDbConfigured()) {
    try {
      const url = `${getSupabaseUrl()}/rest/v1/workspace_store?id=eq.${WORKSPACE_ROW_ID}&select=data`;
      const res = await fetch(url, { headers: supabaseHeaders() });
      if (res.ok) {
        const rows = (await res.json()) as Array<{ data?: unknown }>;
        if (rows.length > 0 && isValidStoreState(rows[0]?.data)) {
          return { state: rows[0].data, backend: 'supabase' };
        }
        // Initialize clean empty workspace row if table exists and is empty
        const initial = createSeedState();
        await saveWorkspaceStore(initial);
        return { state: initial, backend: 'supabase' };
      }
    } catch {
      // Fall back gracefully if table hasn't been created yet
    }
  }
  return { state: readLocalStore(), backend: 'local' };
}

export async function saveWorkspaceStore(
  next: PlaneStoreState
): Promise<{ ok: boolean; backend: 'supabase' | 'local' }> {
  if (isSupabaseDbConfigured()) {
    try {
      const url = `${getSupabaseUrl()}/rest/v1/workspace_store`;
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          ...supabaseHeaders(),
          Prefer: 'resolution=merge-duplicates,return=minimal',
        },
        body: JSON.stringify({
          id: WORKSPACE_ROW_ID,
          data: next,
          updated_at: new Date().toISOString(),
        }),
      });
      if (res.ok) {
        return { ok: true, backend: 'supabase' };
      }
    } catch {
      // Fall back to local/memory if table is missing or unreachable
    }
  }
  writeLocalStore(next);
  return { ok: true, backend: 'local' };
}

export async function upsertAppUser(user: CustomAuthUser): Promise<void> {
  if (!isSupabaseDbConfigured()) return;
  try {
    const url = `${getSupabaseUrl()}/rest/v1/app_users?on_conflict=email`;
    await fetch(url, {
      method: 'POST',
      headers: {
        ...supabaseHeaders(),
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify({
        id: user.id,
        email: user.email,
        name: user.name,
        avatar_url: user.avatarUrl,
        provider: user.provider,
        last_login_at: new Date().toISOString(),
      }),
    });
  } catch {
    // Non-blocking: login should still succeed even if app_users table isn't created yet
  }
}

async function verifyBearerToken(authHeader: string | undefined): Promise<boolean> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return false;
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) return false;

  const apiSecret = (process.env['API_SECRET'] || '').trim();
  if (apiSecret) {
    const provided = Buffer.from(token, 'utf8');
    const expected = Buffer.from(apiSecret, 'utf8');
    if (provided.length === expected.length && crypto.timingSafeEqual(provided, expected)) {
      return true;
    }
  }

  const supabaseUrl = getSupabaseUrl();
  const supabaseKey =
    (process.env['SUPABASE_PUBLISHABLE_KEY'] || process.env['VITE_SUPABASE_PUBLISHABLE_KEY'] || '').trim() ||
    getSupabaseSecretKey();
  if (!supabaseUrl || !supabaseKey) return false;

  try {
    const res = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: {
        apikey: supabaseKey,
        Authorization: `Bearer ${token}`,
      },
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function isAuthorizedRequest(
  req: NodeReq,
  allowedOrigins: string[],
  isMutation: boolean
): Promise<{ ok: boolean; status: number; error?: string }> {
  const customUser = getAuthenticatedUser(req);
  if (customUser) {
    if (isMutation && !isAllowedOrigin(req, allowedOrigins)) {
      return { ok: false, status: 403, error: 'Invalid request origin.' };
    }
    return { ok: true, status: 200 };
  }

  if (await verifyBearerToken(getHeader(req, 'authorization'))) {
    return { ok: true, status: 200 };
  }

  return { ok: false, status: 401, error: 'Authentication required.' };
}

export async function handleHealth(_req: NodeReq, res: ServerResponse): Promise<void> {
  sendJson(res, 200, {
    status: 'ok',
    timestamp: new Date().toISOString(),
  });
}

export async function handleStoreRequest(
  req: NodeReq,
  res: ServerResponse,
  allowedOrigins: string[] = []
): Promise<void> {
  const method = req.method || 'GET';
  if (method !== 'GET' && method !== 'PUT') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  const auth = await isAuthorizedRequest(req, allowedOrigins, method === 'PUT');
  if (!auth.ok) {
    sendJson(res, auth.status, { error: auth.error });
    return;
  }

  if (method === 'GET') {
    const { state } = await loadWorkspaceStore();
    sendJson(res, 200, state);
    return;
  }

  const body = await readJsonBody(req);
  if (!isValidStoreState(body)) {
    sendJson(res, 400, { error: 'Invalid workspace payload' });
    return;
  }
  await saveWorkspaceStore(body);
  sendJson(res, 200, { ok: true, updatedAt: new Date().toISOString() });
}

export async function handleResetStore(
  req: NodeReq,
  res: ServerResponse,
  allowedOrigins: string[] = []
): Promise<void> {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  const auth = await isAuthorizedRequest(req, allowedOrigins, true);
  if (!auth.ok) {
    sendJson(res, auth.status, { error: auth.error });
    return;
  }

  const seed = createSeedState();
  await saveWorkspaceStore(seed);
  sendJson(res, 200, seed);
}
