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
const MIN_PASSWORD_LENGTH = 8;

export interface CustomAuthUser {
  id: string;
  email: string;
  name: string;
  avatarUrl: string;
  provider: 'email';
}

interface SessionPayload {
  user: CustomAuthUser;
  exp: number;
}

interface OtpChallengePayload {
  email: string;
  codeHash: string;
  exp: number;
  lastSentAt: number;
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
};

const otpAttempts = (globalAuthStore.__tmOtpAttempts ??= new Map());
const localPasswords = (globalAuthStore.__tmLocalPasswords ??= new Map());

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

function isAllowedOrigin(req: NodeReq, allowedOrigins: string[]): boolean {
  const origin = getHeader(req, 'origin');
  if (!origin) return false;
  const normalized = origin.replace(/\/+$/, '');
  const expected = getExpectedOrigin();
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

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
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
  if (req.secure || getHeader(req, 'x-forwarded-proto') === 'https') return true;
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
  if (options.secure) attrs.push('Secure');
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
  if (req.body && typeof req.body === 'object') {
    return req.body as Record<string, unknown>;
  }
  if (typeof req.body === 'string' && req.body.trim()) {
    try {
      return JSON.parse(req.body) as Record<string, unknown>;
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
        resolve(JSON.parse(raw) as Record<string, unknown>);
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
  return (raw || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

function isValidEmail(email: string): boolean {
  return email.length > 3 && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function getLocalStoreEmails(): string[] {
  if (process.env['VERCEL']) return [];
  try {
    const defaultDir = path.resolve(process.cwd(), 'data');
    const rawName = (process.env['DATA_FILE'] || '').trim();
    const file = rawName
      ? path.resolve(defaultDir, path.basename(rawName))
      : path.join(defaultDir, 'plane-store.json');
    if (!file.startsWith(defaultDir + path.sep) || !fs.existsSync(file)) return [];
    const parsed = JSON.parse(fs.readFileSync(file, 'utf-8')) as {
      members?: Array<{ email?: string }>;
      invitations?: Array<{ email?: string; status?: string }>;
    };
    const emails: string[] = [];
    for (const m of parsed.members ?? []) {
      if (typeof m.email === 'string' && m.email.trim()) emails.push(m.email.trim().toLowerCase());
    }
    for (const i of parsed.invitations ?? []) {
      if (
        typeof i.email === 'string' &&
        i.email.trim() &&
        (i.status === 'pending' || i.status === 'accepted')
      ) {
        emails.push(i.email.trim().toLowerCase());
      }
    }
    return emails;
  } catch {
    return [];
  }
}

async function getAllowedEmailsFromWorkspace(): Promise<Set<string>> {
  const allowed = new Set<string>([
    ...parseEmailList(process.env['ADMIN_EMAIL']),
    ...parseEmailList(process.env['ALLOWED_EMAILS']),
    ...getLocalStoreEmails(),
  ]);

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
            members?: Array<{ email?: string }>;
            invitations?: Array<{ email?: string; status?: string }>;
          };
        }>;
        const data = rows[0]?.data;
        for (const m of data?.members ?? []) {
          if (typeof m.email === 'string' && m.email.trim()) {
            allowed.add(m.email.trim().toLowerCase());
          }
        }
        for (const i of data?.invitations ?? []) {
          if (
            typeof i.email === 'string' &&
            i.email.trim() &&
            (i.status === 'pending' || i.status === 'accepted')
          ) {
            allowed.add(i.email.trim().toLowerCase());
          }
        }
      }
    } catch {
      // Keep env/local allowlist if DB is unreachable
    }
  }

  return allowed;
}

async function isEmailAuthorized(email: string): Promise<boolean> {
  const normalized = email.trim().toLowerCase();
  const allowed = await getAllowedEmailsFromWorkspace();
  return allowed.has(normalized);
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

export function handleSession(req: NodeReq, res: ServerResponse): void {
  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }
  const user = getAuthenticatedUser(req);
  sendJson(res, 200, {
    authenticated: Boolean(user),
    user,
    providers: {
      emailOtp: Boolean(getResendApiKey()),
      password: true,
    },
  });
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

  const body = await readJsonBody(req);
  const email = (typeof body['email'] === 'string' ? body['email'] : '').trim().toLowerCase();
  const password = typeof body['password'] === 'string' ? body['password'] : '';

  if (!isValidEmail(email)) {
    sendJson(res, 400, { error: 'Enter a valid email address.' });
    return;
  }
  if (!password) {
    sendJson(res, 400, { error: 'Enter your password.' });
    return;
  }

  const authorized = await isEmailAuthorized(email);
  if (!authorized) {
    sendJson(res, 403, { error: 'This email is not authorized for this workspace.' });
    return;
  }

  // Check ADMIN_PASSWORD env bootstrap for configured ADMIN_EMAIL first
  const adminEmails = parseEmailList(process.env['ADMIN_EMAIL']);
  const adminPassword = (process.env['ADMIN_PASSWORD'] || '').trim();
  const storedHash = await getStoredPasswordHash(email);

  let verified = false;
  if (storedHash) {
    verified = verifyPasswordHash(password, storedHash);
  } else if (adminPassword && adminEmails.includes(email)) {
    verified = timingSafeEqualStr(password, adminPassword);
  } else {
    sendJson(res, 401, {
      error: 'No password set yet. Use OTP to log in, then set one in Settings.',
    });
    return;
  }

  if (!verified) {
    sendJson(res, 401, { error: 'Incorrect email or password.' });
    return;
  }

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

  const user = getAuthenticatedUser(req);
  if (!user) {
    sendJson(res, 401, { error: 'Authentication required.' });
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

  const body = await readJsonBody(req);
  const email = (typeof body['email'] === 'string' ? body['email'] : '').trim().toLowerCase();
  if (!isValidEmail(email)) {
    sendJson(res, 400, { error: 'Enter a valid email address.' });
    return;
  }

  const authorized = await isEmailAuthorized(email);
  if (!authorized) {
    sendJson(res, 403, { error: 'This email is not authorized for this workspace.' });
    return;
  }

  const now = Date.now();
  const cookies = parseCookies(getHeader(req, 'cookie'));
  const previous = verifySignedPayload<OtpChallengePayload>(cookies[OTP_COOKIE_NAME]);
  if (previous && previous.email === email && now - previous.lastSentAt < OTP_COOLDOWN_MS) {
    const waitSeconds = Math.ceil((OTP_COOLDOWN_MS - (now - previous.lastSentAt)) / 1000);
    sendJson(res, 429, { error: `Please wait ${waitSeconds}s before requesting another code.` });
    return;
  }

  const code = crypto.randomInt(100000, 1000000).toString();
  const codeHash = sha256Hex(`${email}:${code}`);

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
      const errBody = (await resendRes.json().catch(() => ({}))) as { message?: string };
      sendJson(res, 502, {
        error: errBody.message || 'Could not deliver verification email.',
      });
      return;
    }

    if (otpAttempts.size >= MAX_OTP_MAP_ENTRIES) {
      const oldest = otpAttempts.keys().next().value;
      if (oldest) otpAttempts.delete(oldest);
    }
    otpAttempts.set(codeHash, 0);

    const challengeCookie = signPayload<OtpChallengePayload>({
      email,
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

  const secure = shouldUseSecureCookie(req);
  const body = await readJsonBody(req);
  const email = (typeof body['email'] === 'string' ? body['email'] : '').trim().toLowerCase();
  const code = (typeof body['code'] === 'string' ? body['code'] : '').replace(/\s+/g, '');

  if (!isValidEmail(email) || !/^\d{6}$/.test(code)) {
    sendJson(res, 400, { error: 'Enter a valid email address and 6-digit code.' });
    return;
  }

  const authorized = await isEmailAuthorized(email);
  if (!authorized) {
    sendJson(res, 403, { error: 'This email is not authorized for this workspace.' });
    return;
  }

  const cookies = parseCookies(getHeader(req, 'cookie'));
  const challenge = verifySignedPayload<OtpChallengePayload>(cookies[OTP_COOKIE_NAME]);
  if (!challenge || challenge.email !== email) {
    sendJson(res, 400, { error: 'Code expired. Request a new code.' });
    return;
  }

  const usedAttempts = otpAttempts.get(challenge.codeHash) ?? 0;
  if (usedAttempts >= OTP_MAX_ATTEMPTS) {
    otpAttempts.delete(challenge.codeHash);
    appendSetCookie(res, OTP_COOKIE_NAME, '', { maxAge: 0, path: '/', secure });
    sendJson(res, 429, { error: 'Too many invalid attempts. Request a new code.' });
    return;
  }

  const candidateHash = sha256Hex(`${email}:${code}`);
  if (!timingSafeEqualStr(challenge.codeHash, candidateHash)) {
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
