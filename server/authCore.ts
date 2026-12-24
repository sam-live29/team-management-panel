import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';

const RESEND_EMAILS_URL = 'https://api.resend.com/emails';

const OTP_COOKIE_NAME = 'tm_otp_challenge';
const SESSION_COOKIE_NAME = 'tm_session';

const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
const OTP_COOLDOWN_MS = 30 * 1000; // 30 seconds
const OTP_MAX_ATTEMPTS = 5;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

const MAX_BODY_BYTES = 32 * 1024;
const MAX_OTP_MAP_ENTRIES = 2000;
const MAX_RATE_LIMIT_ENTRIES = 5000;
const MIN_PASSWORD_LENGTH = 8;
const ALLOWLIST_CACHE_TTL_MS = 15 * 1000;

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_PER_IP = 12;
const LOGIN_MAX_FAILED_PER_EMAIL = 8;

const OTP_SEND_WINDOW_MS = 15 * 60 * 1000;
const OTP_SEND_MAX_PER_IP = 8;
const OTP_SEND_HOUR_MS = 60 * 60 * 1000;
const OTP_SEND_MAX_PER_EMAIL_HOUR = 5;

const OTP_VERIFY_WINDOW_MS = 15 * 60 * 1000;
const OTP_VERIFY_MAX_PER_IP = 15;

const PW_SET_WINDOW_MS = 15 * 60 * 1000;
const PW_SET_MAX_PER_USER = 10;

const HOSTNAME_RE = /^[a-z0-9.-]+(?::\d{1,5})?$/i;

export interface CustomAuthUser {
  id: string;
  email: string;
  name: string;
  avatarUrl: string;
  provider: 'email';
}

interface SessionPayload {
  user: CustomAuthUser;
  iat?: number;
  exp: number;
}

interface OtpChallengePayload {
  email: string;
  nonce: string;
  codeHash: string;
  exp: number;
  lastSentAt: number;
}

interface AllowlistCache {
  emails: Set<string>;
  adminEmails: Set<string>;
  expiresAt: number;
}

type NodeReq = IncomingMessage & {
  body?: unknown;
  query?: Record<string, unknown>;
  secure?: boolean;
};

const globalAuthStore = globalThis as typeof globalThis & {
  __tmOtpAttempts?: Map<string, number>;
  __tmLocalPasswords?: Map<string, string>;
  __tmFallbackSessionSecret?: Buffer;
  __tmRateBuckets?: Map<string, number[]>;
  __tmOtpCooldownByEmail?: Map<string, number>;
  __tmAllowlistCache?: AllowlistCache;
};

const otpAttempts = (globalAuthStore.__tmOtpAttempts ??= new Map());
const localPasswords = (globalAuthStore.__tmLocalPasswords ??= new Map());
const rateBuckets = (globalAuthStore.__tmRateBuckets ??= new Map());
const otpCooldownByEmail = (globalAuthStore.__tmOtpCooldownByEmail ??= new Map());

function getSessionSecret(): Buffer {
  const configured =
    (process.env['SESSION_SECRET'] || '').trim() ||
    (process.env['API_SECRET'] || '').trim() ||
    [
      (process.env['ADMIN_PASSWORD'] || '').trim(),
      (process.env['RESEND_API_KEY'] || '').trim(),
      (process.env['SUPABASE_SECRET_KEY'] || '').trim(),
    ]
      .filter(Boolean)
      .join(':');

  if (configured) {
    return crypto.createHash('sha256').update(`tm-auth-v2:${configured}`, 'utf8').digest();
  }
  if (!globalAuthStore.__tmFallbackSessionSecret) {
    globalAuthStore.__tmFallbackSessionSecret = crypto.randomBytes(32);
  }
  return globalAuthStore.__tmFallbackSessionSecret;
}

export function getAppUrl(): string {
  const explicit = (process.env['APP_URL'] || '').trim();
  if (explicit) return explicit.replace(/\/+$/, '');

  const prodHost = (process.env['VERCEL_PROJECT_PRODUCTION_URL'] || '').trim();
  if (prodHost) {
    return `https://${prodHost.replace(/^https?:\/\//, '').replace(/\/+$/, '')}`;
  }

  const vercelHost = (process.env['VERCEL_URL'] || '').trim();
  if (vercelHost) {
    return `https://${vercelHost.replace(/^https?:\/\//, '').replace(/\/+$/, '')}`;
  }

  return 'http://localhost:3000';
}

function getExpectedOrigin(): string {
  try {
    return new URL(getAppUrl()).origin;
  } catch {
    return 'http://localhost:3000';
  }
}

function getHeader(req: NodeReq, name: string): string | undefined {
  const val = req.headers[name.toLowerCase()];
  if (Array.isArray(val)) return val[0];
  return val;
}

export function getClientIp(req: NodeReq): string {
  const realIp = getHeader(req, 'x-real-ip')?.trim();
  if (realIp) return realIp.slice(0, 64);
  const forwarded = getHeader(req, 'x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  return (req.socket?.remoteAddress || 'unknown').slice(0, 64);
}

function pruneMapIfFull<K, V>(map: Map<K, V>, maxEntries: number): void {
  if (map.size < maxEntries) return;
  const oldest = map.keys().next().value;
  if (oldest !== undefined) map.delete(oldest);
}

function checkRateBucket(
  key: string,
  maxHits: number,
  windowMs: number,
  recordHit = true
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const prev: number[] = (rateBuckets.get(key) ?? []).filter((ts: number) => now - ts < windowMs);
  if (prev.length >= maxHits) {
    rateBuckets.set(key, prev);
    const oldest = prev[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
    return { allowed: false, retryAfterSec };
  }
  if (recordHit) {
    prev.push(now);
    pruneMapIfFull(rateBuckets, MAX_RATE_LIMIT_ENTRIES);
    rateBuckets.set(key, prev);
  }
  return { allowed: true, retryAfterSec: 0 };
}

function normalizeOriginHeader(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

export function isAllowedOrigin(req: NodeReq, allowedOrigins: string[] = []): boolean {
  const normalized = normalizeOriginHeader(getHeader(req, 'origin'));
  if (!normalized) return false;

  const expected = getExpectedOrigin();
  if (normalized === expected) return true;

  for (const allowed of allowedOrigins) {
    const clean = normalizeOriginHeader(allowed);
    if (clean && normalized === clean) return true;
  }

  const vercelProd = (process.env['VERCEL_PROJECT_PRODUCTION_URL'] || '')
    .trim()
    .replace(/^https?:\/\//, '')
    .replace(/\/+$/, '');
  if (vercelProd && HOSTNAME_RE.test(vercelProd) && normalized === `https://${vercelProd}`) {
    return true;
  }

  const vercelPreview = (process.env['VERCEL_URL'] || '')
    .trim()
    .replace(/^https?:\/\//, '')
    .replace(/\/+$/, '');
  if (vercelPreview && HOSTNAME_RE.test(vercelPreview) && normalized === `https://${vercelPreview}`) {
    return true;
  }

  const rawHost = (getHeader(req, 'host') || '').trim();
  if (rawHost && HOSTNAME_RE.test(rawHost)) {
    if (normalized === `http://${rawHost}` || normalized === `https://${rawHost}`) {
      return true;
    }
  }

  // Only consult X-Forwarded-Host when APP_URL is not pinned to a non-localhost production domain
  // so callers cannot spoof X-Forwarded-Host to bypass origin checks in production.
  const hasPinnedAppUrl = Boolean((process.env['APP_URL'] || '').trim()) && !expected.includes('localhost');
  if (!hasPinnedAppUrl && !vercelProd) {
    const fwdHostRaw = (getHeader(req, 'x-forwarded-host') || '').split(',')[0]?.trim() || '';
    if (fwdHostRaw && HOSTNAME_RE.test(fwdHostRaw)) {
      if (normalized === `https://${fwdHostRaw}` || normalized === `http://${fwdHostRaw}`) {
        return true;
      }
    }
  }

  return false;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function otpChallengeMac(nonce: string, email: string, code: string): string {
  return crypto
    .createHmac('sha256', getSessionSecret())
    .update(`tm-otp-v2:${nonce}:${email}:${code}`, 'utf8')
    .digest('hex');
}

function timingSafeEqualStr(a: string, b: string): boolean {
  // Compare SHA-256 digests so comparison time never leaks secret length.
  const digestA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const digestB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

function verifyPasswordHash(password: string, stored: string): boolean {
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derivedHex = crypto.scryptSync(password, salt, 64).toString('hex');
  return timingSafeEqualStr(derivedHex, expectedHex);
}

function signPayload<T extends object>(payload: T): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded, 'utf8')
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySignedPayload<T extends { exp?: number }>(token: string | undefined): T | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, incomingSig] = parts;
  if (!encoded || !incomingSig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded, 'utf8')
    .digest('base64url');
  if (!timingSafeEqualStr(incomingSig, expectedSig)) return null;

  try {
    const decoded = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as T;
    if (!decoded || typeof decoded.exp !== 'number' || decoded.exp <= Date.now()) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

function shouldUseSecureCookie(req: NodeReq): boolean {
  const appUrl = getAppUrl();
  if (appUrl.startsWith('https://')) return true;
  if (req.secure || getHeader(req, 'x-forwarded-proto')?.split(',')[0]?.trim() === 'https') {
    return true;
  }
  return process.env['NODE_ENV'] === 'production' || Boolean(process.env['VERCEL']);
}

function appendSetCookie(
  res: ServerResponse,
  name: string,
  value: string,
  options: { maxAge: number; path: string; secure: boolean }
): void {
  const attrs = [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${options.path}`,
    `Max-Age=${Math.max(0, Math.floor(options.maxAge))}`,
    'HttpOnly',
    options.secure ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (options.secure) {
    attrs.push('Secure', 'Partitioned');
  }
  const cookieLine = attrs.join('; ');
  const existing = res.getHeader('Set-Cookie');
  if (!existing) {
    res.setHeader('Set-Cookie', [cookieLine]);
  } else if (Array.isArray(existing)) {
    res.setHeader('Set-Cookie', [...existing, cookieLine]);
  } else {
    res.setHeader('Set-Cookie', [String(existing), cookieLine]);
  }
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(payload);
}

async function readJsonBody(req: NodeReq): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) {
    return req.body as Record<string, unknown>;
  }
  if (typeof req.body === 'string' && req.body.trim()) {
    if (req.body.length > MAX_BODY_BYTES) return {};
    try {
      const parsed = JSON.parse(req.body);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        req.destroy();
        resolve({});
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(raw);
        resolve(
          parsed && typeof parsed === 'object' && !Array.isArray(parsed)
            ? (parsed as Record<string, unknown>)
            : {}
        );
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

function getSupabaseRestConfig(): { url: string; key: string } | null {
  const url = (process.env['SUPABASE_URL'] || process.env['VITE_SUPABASE_URL'] || '')
    .trim()
    .replace(/\/+$/, '');
  const key = (process.env['SUPABASE_SECRET_KEY'] || '').trim();
  if (!url || !key) return null;
  return { url, key };
}

function getResendApiKey(): string {
  return (process.env['RESEND_API_KEY'] || '').trim();
}

function getResendFromEmail(): string {
  return (
    (process.env['RESEND_FROM_EMAIL'] || '').trim() ||
    'Team Management <onboarding@resend.dev>'
  );
}

function parseEmailList(raw: string | undefined): string[] {
  if (!raw) return [];
  const cleaned = raw.trim().replace(/^["']|["']$/g, '');
  return cleaned
    .split(/[,;\s\r\n]+/)
    .map((e) => e.trim().replace(/^["'<>]+|["'<>]+$/g, '').toLowerCase())
    .filter((e) => isValidEmail(e));
}

function isValidEmail(email: string): boolean {
  return email.length > 3 && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function getConfiguredAdminPassword(): string {
  return (process.env['ADMIN_PASSWORD'] || '').replace(/[\r\n]+/g, '').trim();
}

export function isConfiguredAdminEmail(email: string): boolean {
  const normalized = email.trim().toLowerCase();
  return parseEmailList(process.env['ADMIN_EMAIL']).includes(normalized);
}

export function invalidateAllowlistCache(): void {
  globalAuthStore.__tmAllowlistCache = undefined;
}

function extractWorkspaceEmails(data: {
  members?: Array<{ email?: string; role?: string }>;
  invitations?: Array<{ email?: string; status?: string }>;
}): { emails: string[]; adminEmails: string[] } {
  const emails: string[] = [];
  const adminEmails: string[] = [];
  for (const m of data.members ?? []) {
    if (typeof m.email === 'string' && m.email.trim()) {
      const normalized = m.email.trim().toLowerCase();
      if (isValidEmail(normalized)) {
        emails.push(normalized);
        if (m.role === 'Admin') adminEmails.push(normalized);
      }
    }
  }
  for (const i of data.invitations ?? []) {
    if (
      typeof i.email === 'string' &&
      i.email.trim() &&
      (i.status === 'pending' || i.status === 'accepted')
    ) {
      const normalized = i.email.trim().toLowerCase();
      if (isValidEmail(normalized)) {
        emails.push(normalized);
      }
    }
  }
  return { emails, adminEmails };
}

function getLocalStoreEmails(): { emails: string[]; adminEmails: string[] } {
  if (process.env['VERCEL']) return { emails: [], adminEmails: [] };
  try {
    const defaultDir = path.resolve(process.cwd(), 'data');
    const rawName = (process.env['DATA_FILE'] || '').trim();
    const file = rawName
      ? path.resolve(defaultDir, path.basename(rawName))
      : path.join(defaultDir, 'plane-store.json');
    if (!file.startsWith(defaultDir + path.sep) || !fs.existsSync(file)) {
      return { emails: [], adminEmails: [] };
    }
    const parsed = JSON.parse(fs.readFileSync(file, 'utf-8')) as {
      members?: Array<{ email?: string; role?: string }>;
      invitations?: Array<{ email?: string; status?: string }>;
    };
    return extractWorkspaceEmails(parsed);
  } catch {
    return { emails: [], adminEmails: [] };
  }
}

async function loadAllowlist(): Promise<{ emails: Set<string>; adminEmails: Set<string> }> {
  const cached = globalAuthStore.__tmAllowlistCache;
  if (cached && cached.expiresAt > Date.now()) {
    return cached;
  }

  const envAdmins = parseEmailList(process.env['ADMIN_EMAIL']);
  const envAllowed = parseEmailList(process.env['ALLOWED_EMAILS']);
  const emails = new Set<string>([...envAdmins, ...envAllowed]);
  const adminEmails = new Set<string>(envAdmins);

  const local = getLocalStoreEmails();
  for (const e of local.emails) emails.add(e);
  for (const e of local.adminEmails) adminEmails.add(e);

  const sb = getSupabaseRestConfig();
  if (sb) {
    try {
      const res = await fetch(
        `${sb.url}/rest/v1/workspace_store?id=eq.default&select=data`,
        {
          headers: {
            apikey: sb.key,
            Authorization: `Bearer ${sb.key}`,
          },
        }
      );
      if (res.ok) {
        const rows = (await res.json()) as Array<{
          data?: {
            members?: Array<{ email?: string; role?: string }>;
            invitations?: Array<{ email?: string; status?: string }>;
          };
        }>;
        const data = rows[0]?.data;
        if (data) {
          const remote = extractWorkspaceEmails(data);
          for (const e of remote.emails) emails.add(e);
          for (const e of remote.adminEmails) adminEmails.add(e);
        }
      }
    } catch {
      // Keep env/local allowlist if DB is unreachable
    }
  }

  const entry: AllowlistCache = {
    emails,
    adminEmails,
    expiresAt: Date.now() + ALLOWLIST_CACHE_TTL_MS,
  };
  globalAuthStore.__tmAllowlistCache = entry;
  return entry;
}

export async function isEmailAuthorized(email: string): Promise<boolean> {
  const normalized = email.trim().toLowerCase();
  if (!isValidEmail(normalized)) return false;
  const { emails } = await loadAllowlist();
  return emails.has(normalized);
}

export async function isUserAdmin(
  email: string,
  members?: Array<{ email?: string; role?: string }>
): Promise<boolean> {
  const normalized = email.trim().toLowerCase();
  if (!isValidEmail(normalized)) return false;
  if (isConfiguredAdminEmail(normalized)) return true;
  if (Array.isArray(members)) {
    return members.some(
      (m) => typeof m.email === 'string' && m.email.trim().toLowerCase() === normalized && m.role === 'Admin'
    );
  }
  const { adminEmails } = await loadAllowlist();
  return adminEmails.has(normalized);
}

async function getStoredPasswordHash(email: string): Promise<string | null> {
  const normalized = email.trim().toLowerCase();
  const sb = getSupabaseRestConfig();
  if (sb) {
    try {
      const res = await fetch(
        `${sb.url}/rest/v1/app_users?email=eq.${encodeURIComponent(normalized)}&select=password_hash`,
        {
          headers: {
            apikey: sb.key,
            Authorization: `Bearer ${sb.key}`,
          },
        }
      );
      if (res.ok) {
        const rows = (await res.json()) as Array<{ password_hash?: string | null }>;
        const hash = rows[0]?.password_hash;
        if (typeof hash === 'string' && hash.startsWith('scrypt$')) {
          return hash;
        }
      }
    } catch {
      // Fall back to in-memory map if column isn't present yet
    }
  }
  return localPasswords.get(normalized) ?? null;
}

async function savePasswordHash(user: CustomAuthUser, passwordHash: string): Promise<boolean> {
  localPasswords.set(user.email, passwordHash);
  const sb = getSupabaseRestConfig();
  if (!sb) return true;
  try {
    const res = await fetch(`${sb.url}/rest/v1/app_users?on_conflict=email`, {
      method: 'POST',
      headers: {
        apikey: sb.key,
        Authorization: `Bearer ${sb.key}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify({
        id: user.id,
        email: user.email,
        name: user.name,
        avatar_url: user.avatarUrl,
        provider: 'email',
        password_hash: passwordHash,
        last_login_at: new Date().toISOString(),
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function upsertAppUser(user: CustomAuthUser): Promise<void> {
  const sb = getSupabaseRestConfig();
  if (!sb) return;
  try {
    await fetch(`${sb.url}/rest/v1/app_users?on_conflict=email`, {
      method: 'POST',
      headers: {
        apikey: sb.key,
        Authorization: `Bearer ${sb.key}`,
        'Content-Type': 'application/json',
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
    // Non-blocking
  }
}

function buildUserFromEmail(email: string): CustomAuthUser {
  const normalized = email.trim().toLowerCase();
  return {
    id: `email:${sha256Hex(normalized).slice(0, 16)}`,
    email: normalized,
    name: normalized.split('@')[0] || 'Member',
    avatarUrl: '',
    provider: 'email',
  };
}

function issueSessionCookie(req: NodeReq, res: ServerResponse, user: CustomAuthUser): void {
  const sessionToken = signPayload<SessionPayload>({
    user,
    iat: Date.now(),
    exp: Date.now() + SESSION_TTL_MS,
  });
  appendSetCookie(res, SESSION_COOKIE_NAME, sessionToken, {
    maxAge: SESSION_TTL_MS / 1000,
    path: '/',
    secure: shouldUseSecureCookie(req),
  });
}

export function getAuthenticatedUser(req: NodeReq): CustomAuthUser | null {
  const cookies = parseCookies(getHeader(req, 'cookie'));
  const decoded = verifySignedPayload<SessionPayload>(cookies[SESSION_COOKIE_NAME]);
  if (!decoded?.user || typeof decoded.user.email !== 'string' || typeof decoded.user.id !== 'string') {
    return null;
  }
  return decoded.user;
}

export async function getAuthenticatedUserAsync(req: NodeReq): Promise<CustomAuthUser | null> {
  const user = getAuthenticatedUser(req);
  if (!user) return null;
  const stillAllowed = await isEmailAuthorized(user.email);
  return stillAllowed ? user : null;
}

export function handleSession(req: NodeReq, res: ServerResponse): void {
  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }
  void (async () => {
    const rawUser = getAuthenticatedUser(req);
    const user = rawUser && (await isEmailAuthorized(rawUser.email)) ? rawUser : null;
    if (rawUser && !user) {
      const secure = shouldUseSecureCookie(req);
      appendSetCookie(res, SESSION_COOKIE_NAME, '', { maxAge: 0, path: '/', secure });
    }
    sendJson(res, 200, {
      authenticated: Boolean(user),
      user,
      providers: {
        emailOtp: Boolean(getResendApiKey()),
        password: true,
      },
    });
  })();
}

export function handleLogout(req: NodeReq, res: ServerResponse, allowedOrigins: string[] = []): void {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }
  if (!isAllowedOrigin(req, allowedOrigins)) {
    sendJson(res, 403, { error: 'Invalid request origin.' });
    return;
  }
  const secure = shouldUseSecureCookie(req);
  appendSetCookie(res, SESSION_COOKIE_NAME, '', { maxAge: 0, path: '/', secure });
  appendSetCookie(res, OTP_COOKIE_NAME, '', { maxAge: 0, path: '/', secure });
  sendJson(res, 200, { ok: true });
}

export async function handlePasswordLogin(
  req: NodeReq,
  res: ServerResponse,
  allowedOrigins: string[] = []
): Promise<void> {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }
  if (!isAllowedOrigin(req, allowedOrigins)) {
    sendJson(res, 403, { error: 'Invalid request origin.' });
    return;
  }

  const ip = getClientIp(req);
  const ipLimit = checkRateBucket(`login:ip:${ip}`, LOGIN_MAX_PER_IP, LOGIN_WINDOW_MS, true);
  if (!ipLimit.allowed) {
    res.setHeader('Retry-After', String(ipLimit.retryAfterSec));
    sendJson(res, 429, { error: 'Too many login attempts. Please wait and try again.' });
    return;
  }

  const body = await readJsonBody(req);
  const email = (typeof body['email'] === 'string' ? body['email'] : '').trim().toLowerCase();
  const password = typeof body['password'] === 'string' ? body['password'] : '';

  if (!isValidEmail(email)) {
    sendJson(res, 400, { error: 'Enter a valid email address.' });
    return;
  }
  if (!password || password.length > 256) {
    sendJson(res, 400, { error: 'Enter your password.' });
    return;
  }

  const emailLimit = checkRateBucket(
    `login:email:${email}`,
    LOGIN_MAX_FAILED_PER_EMAIL,
    LOGIN_WINDOW_MS,
    false
  );
  if (!emailLimit.allowed) {
    res.setHeader('Retry-After', String(emailLimit.retryAfterSec));
    sendJson(res, 429, { error: 'Too many failed attempts. Please wait and try again.' });
    return;
  }

  const adminPassword = getConfiguredAdminPassword();
  const isConfiguredAdmin = isConfiguredAdminEmail(email);
  const authorized = isConfiguredAdmin || (await isEmailAuthorized(email));

  if (!authorized) {
    checkRateBucket(`login:email:${email}`, LOGIN_MAX_FAILED_PER_EMAIL, LOGIN_WINDOW_MS, true);
    sendJson(res, 401, {
      error: "Invalid email or password. If you haven't set a password yet, use OTP to log in.",
    });
    return;
  }

  let verified = false;
  if (isConfiguredAdmin && adminPassword) {
    // A configured ADMIN_PASSWORD environment variable is authoritative for ADMIN_EMAIL
    // and always overrides any previously saved fallback hash (supports instant rotation).
    verified = timingSafeEqualStr(password, adminPassword);
  } else {
    const storedHash = await getStoredPasswordHash(email);
    if (!storedHash) {
      checkRateBucket(`login:email:${email}`, LOGIN_MAX_FAILED_PER_EMAIL, LOGIN_WINDOW_MS, true);
      sendJson(res, 401, {
        error: "Invalid email or password. If you haven't set a password yet, use OTP to log in.",
      });
      return;
    }
    verified = verifyPasswordHash(password, storedHash);
  }

  if (!verified) {
    checkRateBucket(`login:email:${email}`, LOGIN_MAX_FAILED_PER_EMAIL, LOGIN_WINDOW_MS, true);
    sendJson(res, 401, { error: 'Invalid email or password.' });
    return;
  }

  rateBuckets.delete(`login:email:${email}`);
  const user = buildUserFromEmail(email);
  void upsertAppUser(user);
  issueSessionCookie(req, res, user);
  sendJson(res, 200, { ok: true, user });
}

export async function handleSetPassword(
  req: NodeReq,
  res: ServerResponse,
  allowedOrigins: string[] = []
): Promise<void> {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }
  if (!isAllowedOrigin(req, allowedOrigins)) {
    sendJson(res, 403, { error: 'Invalid request origin.' });
    return;
  }

  const user = await getAuthenticatedUserAsync(req);
  if (!user) {
    sendJson(res, 401, { error: 'Authentication required.' });
    return;
  }

  const rate = checkRateBucket(`pwset:${user.email}`, PW_SET_MAX_PER_USER, PW_SET_WINDOW_MS, true);
  if (!rate.allowed) {
    res.setHeader('Retry-After', String(rate.retryAfterSec));
    sendJson(res, 429, { error: 'Too many password change attempts. Try again later.' });
    return;
  }

  if (isConfiguredAdminEmail(user.email) && getConfiguredAdminPassword()) {
    sendJson(res, 409, {
      error: 'Admin password is managed by the ADMIN_PASSWORD environment variable. Update it in your hosting settings.',
    });
    return;
  }

  const body = await readJsonBody(req);
  const password = typeof body['password'] === 'string' ? body['password'] : '';
  if (password.length < MIN_PASSWORD_LENGTH) {
    sendJson(res, 400, { error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters.` });
    return;
  }
  if (password.length > 128) {
    sendJson(res, 400, { error: 'Password is too long.' });
    return;
  }

  const passwordHash = hashPassword(password);
  const saved = await savePasswordHash(user, passwordHash);
  if (!saved) {
    sendJson(res, 500, {
      error: 'Could not save password right now.',
    });
    return;
  }

  issueSessionCookie(req, res, user);
  sendJson(res, 200, { ok: true });
}

export async function handleSendEmailOtp(
  req: NodeReq,
  res: ServerResponse,
  allowedOrigins: string[] = []
): Promise<void> {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }
  if (!isAllowedOrigin(req, allowedOrigins)) {
    sendJson(res, 403, { error: 'Invalid request origin.' });
    return;
  }

  const resendKey = getResendApiKey();
  if (!resendKey) {
    sendJson(res, 503, { error: 'Email OTP is not configured on the server.' });
    return;
  }

  const ip = getClientIp(req);
  const ipLimit = checkRateBucket(`otp-send:ip:${ip}`, OTP_SEND_MAX_PER_IP, OTP_SEND_WINDOW_MS, true);
  if (!ipLimit.allowed) {
    res.setHeader('Retry-After', String(ipLimit.retryAfterSec));
    sendJson(res, 429, { error: 'Too many verification code requests. Please wait and try again.' });
    return;
  }

  const body = await readJsonBody(req);
  const email = (typeof body['email'] === 'string' ? body['email'] : '').trim().toLowerCase();
  if (!isValidEmail(email)) {
    sendJson(res, 400, { error: 'Enter a valid email address.' });
    return;
  }

  const now = Date.now();
  // Server-side per-email cooldown cannot be bypassed by omitting cookies.
  const lastServerSent = otpCooldownByEmail.get(email) ?? 0;
  if (now - lastServerSent < OTP_COOLDOWN_MS) {
    const waitSeconds = Math.ceil((OTP_COOLDOWN_MS - (now - lastServerSent)) / 1000);
    res.setHeader('Retry-After', String(waitSeconds));
    sendJson(res, 429, { error: `Please wait ${waitSeconds}s before requesting another code.` });
    return;
  }

  const emailHourLimit = checkRateBucket(
    `otp-send:email:${email}`,
    OTP_SEND_MAX_PER_EMAIL_HOUR,
    OTP_SEND_HOUR_MS,
    true
  );
  if (!emailHourLimit.allowed) {
    res.setHeader('Retry-After', String(emailHourLimit.retryAfterSec));
    sendJson(res, 429, { error: 'Too many codes requested for this address. Try again later.' });
    return;
  }

  const cookies = parseCookies(getHeader(req, 'cookie'));
  const previous = verifySignedPayload<OtpChallengePayload>(cookies[OTP_COOKIE_NAME]);
  if (previous && previous.email === email && now - previous.lastSentAt < OTP_COOLDOWN_MS) {
    const waitSeconds = Math.ceil((OTP_COOLDOWN_MS - (now - previous.lastSentAt)) / 1000);
    res.setHeader('Retry-After', String(waitSeconds));
    sendJson(res, 429, { error: `Please wait ${waitSeconds}s before requesting another code.` });
    return;
  }

  pruneMapIfFull(otpCooldownByEmail, MAX_RATE_LIMIT_ENTRIES);
  otpCooldownByEmail.set(email, now);

  const authorized = await isEmailAuthorized(email);
  if (!authorized) {
    // Return neutral 200 without sending email so callers cannot enumerate allowlisted emails.
    sendJson(res, 200, { ok: true });
    return;
  }

  const code = crypto.randomInt(100000, 1000000).toString();
  const nonce = crypto.randomBytes(16).toString('hex');
  const codeHash = otpChallengeMac(nonce, email, code);

  try {
    const resendRes = await fetch(RESEND_EMAILS_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: getResendFromEmail(),
        to: [email],
        subject: 'Your verification code',
        html: `
          <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:440px;margin:0 auto;padding:32px 24px;color:#171717;">
            <h1 style="font-size:18px;font-weight:600;letter-spacing:-0.02em;margin:0 0 10px;">Verification code</h1>
            <p style="font-size:14px;line-height:1.5;color:#4d4d4d;margin:0 0 22px;">
              Enter this 6-digit code to sign in. It expires in 10 minutes.
            </p>
            <div style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:28px;font-weight:600;letter-spacing:0.26em;padding:16px 20px;background:#f4f4f5;border-radius:8px;text-align:center;">
              ${code}
            </div>
            <p style="font-size:12px;color:#666666;margin:22px 0 0;">
              If you did not request this email, you can safely ignore it.
            </p>
          </div>
        `,
      }),
    });

    if (!resendRes.ok) {
      sendJson(res, 502, {
        error: 'Could not deliver verification email.',
      });
      return;
    }

    pruneMapIfFull(otpAttempts, MAX_OTP_MAP_ENTRIES);
    otpAttempts.set(codeHash, 0);

    const challengeCookie = signPayload<OtpChallengePayload>({
      email,
      nonce,
      codeHash,
      exp: now + OTP_TTL_MS,
      lastSentAt: now,
    });
    appendSetCookie(res, OTP_COOKIE_NAME, challengeCookie, {
      maxAge: OTP_TTL_MS / 1000,
      path: '/',
      secure: shouldUseSecureCookie(req),
    });

    sendJson(res, 200, { ok: true });
  } catch {
    sendJson(res, 500, { error: 'Network error while sending verification email.' });
  }
}

export async function handleVerifyEmailOtp(
  req: NodeReq,
  res: ServerResponse,
  allowedOrigins: string[] = []
): Promise<void> {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }
  if (!isAllowedOrigin(req, allowedOrigins)) {
    sendJson(res, 403, { error: 'Invalid request origin.' });
    return;
  }

  const ip = getClientIp(req);
  const ipLimit = checkRateBucket(
    `otp-verify:ip:${ip}`,
    OTP_VERIFY_MAX_PER_IP,
    OTP_VERIFY_WINDOW_MS,
    true
  );
  if (!ipLimit.allowed) {
    res.setHeader('Retry-After', String(ipLimit.retryAfterSec));
    sendJson(res, 429, { error: 'Too many verification attempts. Please wait and try again.' });
    return;
  }

  const secure = shouldUseSecureCookie(req);
  const body = await readJsonBody(req);
  const email = (typeof body['email'] === 'string' ? body['email'] : '').trim().toLowerCase();
  const code = (typeof body['code'] === 'string' ? body['code'] : '').replace(/\s+/g, '');

  if (!isValidEmail(email) || !/^\d{6}$/.test(code)) {
    sendJson(res, 400, { error: 'Enter a valid email address and 6-digit code.' });
    return;
  }

  const cookies = parseCookies(getHeader(req, 'cookie'));
  const challenge = verifySignedPayload<OtpChallengePayload>(cookies[OTP_COOKIE_NAME]);
  if (!challenge || challenge.email !== email || typeof challenge.nonce !== 'string') {
    sendJson(res, 400, { error: 'Code expired or invalid. Request a new code.' });
    return;
  }

  const usedAttempts = otpAttempts.get(challenge.codeHash) ?? 0;
  if (usedAttempts >= OTP_MAX_ATTEMPTS) {
    otpAttempts.delete(challenge.codeHash);
    appendSetCookie(res, OTP_COOKIE_NAME, '', { maxAge: 0, path: '/', secure });
    sendJson(res, 429, { error: 'Too many invalid attempts. Request a new code.' });
    return;
  }

  const authorized = await isEmailAuthorized(email);
  const candidateHash = otpChallengeMac(challenge.nonce, email, code);
  if (!authorized || !timingSafeEqualStr(challenge.codeHash, candidateHash)) {
    otpAttempts.set(challenge.codeHash, usedAttempts + 1);
    sendJson(res, 401, { error: 'Invalid verification code.' });
    return;
  }

  otpAttempts.delete(challenge.codeHash);
  appendSetCookie(res, OTP_COOKIE_NAME, '', { maxAge: 0, path: '/', secure });

  const user = buildUserFromEmail(email);
  void upsertAppUser(user);
  issueSessionCookie(req, res, user);
  sendJson(res, 200, { ok: true, user });
}
