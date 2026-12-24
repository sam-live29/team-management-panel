import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createSeedState } from '../src/data/seedData.js';
import type { Member, PlaneStoreState } from '../src/types/plane.js';
import {
  getAuthenticatedUserAsync,
  invalidateAllowlistCache,
  isAllowedOrigin,
  isEmailAuthorized,
  isUserAdmin,
  type CustomAuthUser,
} from './authCore.js';

const WORKSPACE_ROW_ID = 'default';
const MAX_STORE_BODY_BYTES = 2 * 1024 * 1024; // 2 MB
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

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

function stripDangerousKeys(value: unknown, depth = 0): unknown {
  if (depth > 20) return null;
  if (Array.isArray(value)) {
    return value.map((item) => stripDangerousKeys(item, depth + 1));
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
      out[key] = stripDangerousKeys(val, depth + 1);
    }
    return out;
  }
  return value;
}

function safeAvatarUrl(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) return '';
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href.slice(0, 500) : '';
  } catch {
    return '';
  }
}

function sanitizeStringList(value: unknown, max = 500): string[] {
  if (!Array.isArray(value)) return [];
  return Array.from(
    new Set(value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0))
  ).slice(0, max);
}

function sanitizeMailState(raw: unknown): PlaneStoreState['mailState'] | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const src = raw as Record<string, unknown>;
  const rawLabelMap =
    src['labelMap'] && typeof src['labelMap'] === 'object' && !Array.isArray(src['labelMap'])
      ? (src['labelMap'] as Record<string, unknown>)
      : {};
  const labelMap: Record<string, string[]> = {};
  for (const [key, val] of Object.entries(rawLabelMap).slice(0, 500)) {
    const clean = sanitizeStringList(val, 20);
    if (clean.length > 0) labelMap[key.slice(0, 200)] = clean;
  }
  const drafts = Array.isArray(src['drafts'])
    ? src['drafts']
        .filter((d): d is Record<string, unknown> => Boolean(d && typeof d === 'object'))
        .slice(0, 25)
        .map((d) => ({
          id: typeof d['id'] === 'string' ? d['id'].slice(0, 100) : '',
          to: sanitizeStringList(d['to'], 10),
          cc: sanitizeStringList(d['cc'], 10),
          bcc: sanitizeStringList(d['bcc'], 10),
          replyTo: typeof d['replyTo'] === 'string' ? d['replyTo'].slice(0, 200) : undefined,
          subject: typeof d['subject'] === 'string' ? d['subject'].slice(0, 300) : '',
          body: typeof d['body'] === 'string' ? d['body'].slice(0, 20000) : '',
          updatedAt:
            typeof d['updatedAt'] === 'string' ? d['updatedAt'].slice(0, 64) : new Date().toISOString(),
        }))
        .filter((d) => Boolean(d.id))
    : [];

  return {
    readIds: sanitizeStringList(src['readIds'], 500),
    starredIds: sanitizeStringList(src['starredIds'], 500),
    archivedIds: sanitizeStringList(src['archivedIds'], 500),
    trashedIds: sanitizeStringList(src['trashedIds'], 500),
    hiddenIds: sanitizeStringList(src['hiddenIds'], 500),
    labels: sanitizeStringList(src['labels'], 30).map((l) => l.slice(0, 32)),
    labelMap,
    drafts,
    signature: typeof src['signature'] === 'string' ? src['signature'].slice(0, 2000) : '',
    density: src['density'] === 'compact' ? 'compact' : 'comfortable',
    defaultFolder: src['defaultFolder'] === 'inbox' ? 'inbox' : 'all',
  };
}

function sanitizeStoreState(input: PlaneStoreState): PlaneStoreState {
  const clean = stripDangerousKeys(input) as PlaneStoreState;
  const ws = clean.workspace;
  const members: Member[] = Array.isArray(clean.members)
    ? clean.members.slice(0, 500).map((m) => ({
        ...m,
        avatarUrl: safeAvatarUrl(m?.avatarUrl),
        color:
          typeof m?.color === 'string' && HEX_COLOR_RE.test(m.color) ? m.color : '#27272a',
      }))
    : [];

  const mailState = sanitizeMailState(clean.mailState);

  return {
    ...clean,
    workspace: {
      ...ws,
      accentColor:
        typeof ws?.accentColor === 'string' && HEX_COLOR_RE.test(ws.accentColor)
          ? ws.accentColor
          : '#171717',
    },
    members,
    projects: Array.isArray(clean.projects) ? clean.projects.slice(0, 100) : [],
    states: Array.isArray(clean.states) ? clean.states.slice(0, 1000) : [],
    labels: Array.isArray(clean.labels) ? clean.labels.slice(0, 1000) : [],
    workItems: Array.isArray(clean.workItems) ? clean.workItems.slice(0, 5000) : [],
    cycles: Array.isArray(clean.cycles) ? clean.cycles.slice(0, 500) : [],
    modules: Array.isArray(clean.modules) ? clean.modules.slice(0, 500) : [],
    views: Array.isArray(clean.views) ? clean.views.slice(0, 500) : [],
    pages: Array.isArray(clean.pages) ? clean.pages.slice(0, 1000) : [],
    intakeItems: Array.isArray(clean.intakeItems) ? clean.intakeItems.slice(0, 1000) : [],
    invitations: Array.isArray(clean.invitations) ? clean.invitations.slice(0, 500) : [],
    emailLogs: Array.isArray(clean.emailLogs) ? clean.emailLogs.slice(0, 100) : [],
    emailPreferences: Array.isArray(clean.emailPreferences)
      ? clean.emailPreferences.slice(0, 500)
      : [],
    ...(mailState ? { mailState } : {}),
  };
}

export function isValidStoreState(value: unknown): value is PlaneStoreState {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const s = value as Record<string, unknown>;
  return (
    typeof s['workspace'] === 'object' &&
    s['workspace'] !== null &&
    !Array.isArray(s['workspace']) &&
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

async function readJsonBody(req: NodeReq): Promise<{ ok: true; data: unknown } | { ok: false; status: number; error: string }> {
  if (req.body && typeof req.body === 'object') {
    return { ok: true, data: req.body };
  }
  if (typeof req.body === 'string' && req.body.trim()) {
    if (req.body.length > MAX_STORE_BODY_BYTES) {
      return { ok: false, status: 413, error: 'Request payload too large.' };
    }
    try {
      return { ok: true, data: JSON.parse(req.body) };
    } catch {
      return { ok: false, status: 400, error: 'Invalid JSON payload.' };
    }
  }
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let aborted = false;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_STORE_BODY_BYTES) {
        aborted = true;
        req.destroy();
        resolve({ ok: false, status: 413, error: 'Request payload too large.' });
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (aborted) return;
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({ ok: false, status: 400, error: 'Request body is required.' });
        return;
      }
      try {
        resolve({ ok: true, data: JSON.parse(raw) });
      } catch {
        resolve({ ok: false, status: 400, error: 'Invalid JSON payload.' });
      }
    });
    req.on('error', () => {
      if (!aborted) resolve({ ok: false, status: 400, error: 'Could not read request body.' });
    });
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
  const sanitized = sanitizeStoreState(next);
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
          data: sanitized,
          updated_at: new Date().toISOString(),
        }),
      });
      if (res.ok) {
        invalidateAllowlistCache();
        return { ok: true, backend: 'supabase' };
      }
    } catch {
      // Fall back to local/memory if table is missing or unreachable
    }
  }
  writeLocalStore(sanitized);
  invalidateAllowlistCache();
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

export interface AuthResult {
  ok: boolean;
  status: number;
  error?: string;
  email?: string;
  isAdmin?: boolean;
  authKind?: 'cookie' | 'api-secret' | 'supabase';
}

function timingSafeTokenEqual(a: string, b: string): boolean {
  const digestA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const digestB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

async function verifyBearerToken(
  authHeader: string | undefined
): Promise<{ ok: boolean; isAdmin: boolean; email?: string; kind?: 'api-secret' | 'supabase' }> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { ok: false, isAdmin: false };
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) return { ok: false, isAdmin: false };

  const apiSecret = (process.env['API_SECRET'] || '').trim();
  if (apiSecret && timingSafeTokenEqual(token, apiSecret)) {
    return { ok: true, isAdmin: true, kind: 'api-secret' };
  }

  const supabaseUrl = getSupabaseUrl();
  const supabaseKey =
    (process.env['SUPABASE_PUBLISHABLE_KEY'] || process.env['VITE_SUPABASE_PUBLISHABLE_KEY'] || '').trim() ||
    getSupabaseSecretKey();
  if (!supabaseUrl || !supabaseKey) return { ok: false, isAdmin: false };

  try {
    const res = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: {
        apikey: supabaseKey,
        Authorization: `Bearer ${token}`,
      },
    });
    if (!res.ok) return { ok: false, isAdmin: false };
    const userPayload = (await res.json().catch(() => null)) as {
      email?: unknown;
      email_confirmed_at?: unknown;
    } | null;
    const email =
      typeof userPayload?.email === 'string' ? userPayload.email.trim().toLowerCase() : '';
    if (!email || !userPayload?.email_confirmed_at) {
      return { ok: false, isAdmin: false };
    }
    const authorized = await isEmailAuthorized(email);
    if (!authorized) {
      return { ok: false, isAdmin: false };
    }
    const admin = await isUserAdmin(email);
    return { ok: true, isAdmin: admin, email, kind: 'supabase' };
  } catch {
    return { ok: false, isAdmin: false };
  }
}

export async function isAuthorizedRequest(
  req: NodeReq,
  allowedOrigins: string[],
  isMutation: boolean
): Promise<AuthResult> {
  const customUser = await getAuthenticatedUserAsync(req);
  if (customUser) {
    if (isMutation && !isAllowedOrigin(req, allowedOrigins)) {
      return { ok: false, status: 403, error: 'Invalid request origin.' };
    }
    const admin = await isUserAdmin(customUser.email);
    return { ok: true, status: 200, email: customUser.email, isAdmin: admin, authKind: 'cookie' };
  }

  const bearer = await verifyBearerToken(getHeader(req, 'authorization'));
  if (bearer.ok) {
    return {
      ok: true,
      status: 200,
      email: bearer.email,
      isAdmin: bearer.isAdmin,
      authKind: bearer.kind,
    };
  }

  return { ok: false, status: 401, error: 'Authentication required.' };
}

export async function handleHealth(_req: NodeReq, res: ServerResponse): Promise<void> {
  sendJson(res, 200, {
    status: 'ok',
    timestamp: new Date().toISOString(),
  });
}

function preserveProtectedCollectionsForNonAdmin(
  existing: PlaneStoreState,
  incoming: PlaneStoreState,
  callerEmail?: string
): PlaneStoreState {
  const normalizedCaller = (callerEmail || '').trim().toLowerCase();
  // Non-admin members cannot elevate roles, add/remove members, edit invitations,
  // or redefine custom roles (which control allowlist membership and privileges).
  const safeMembers = (existing.members ?? []).map((member) => {
    if (!normalizedCaller || member.email.toLowerCase() !== normalizedCaller) {
      return member;
    }
    const match = (incoming.members ?? []).find(
      (m) => m.id === member.id || m.email.toLowerCase() === normalizedCaller
    );
    if (!match) return member;
    return {
      ...member,
      name: typeof match.name === 'string' && match.name.trim() ? match.name.trim().slice(0, 80) : member.name,
      avatarUrl: safeAvatarUrl(match.avatarUrl) || member.avatarUrl,
    };
  });

  return {
    ...incoming,
    workspace: {
      ...incoming.workspace,
      customRoles: existing.workspace.customRoles,
      currentUserId: existing.workspace.currentUserId,
    },
    members: safeMembers,
    invitations: existing.invitations ?? [],
  };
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

  const parsed = await readJsonBody(req);
  if (!parsed.ok) {
    sendJson(res, parsed.status, { error: parsed.error });
    return;
  }
  if (!isValidStoreState(parsed.data)) {
    sendJson(res, 400, { error: 'Invalid workspace payload' });
    return;
  }

  let nextState = sanitizeStoreState(parsed.data);
  if (!auth.isAdmin) {
    const { state: existing } = await loadWorkspaceStore();
    const isAdminInStore = auth.email ? await isUserAdmin(auth.email, existing.members) : false;
    if (!isAdminInStore) {
      nextState = preserveProtectedCollectionsForNonAdmin(existing, nextState, auth.email);
    }
  }

  await saveWorkspaceStore(nextState);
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

  let allowedToReset = Boolean(auth.isAdmin);
  if (!allowedToReset && auth.email) {
    const { state: existing } = await loadWorkspaceStore();
    allowedToReset = await isUserAdmin(auth.email, existing.members);
  }
  if (!allowedToReset) {
    sendJson(res, 403, { error: 'Only workspace admins can reset data.' });
    return;
  }

  const seed = createSeedState();
  await saveWorkspaceStore(seed);
  sendJson(res, 200, seed);
}
