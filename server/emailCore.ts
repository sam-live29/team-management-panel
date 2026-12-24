import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  getAppUrl,
  getAuthenticatedUserAsync,
  getClientIp,
  isAllowedOrigin,
} from './authCore.js';

const RESEND_EMAILS_URL = 'https://api.resend.com/emails';
const MAX_BODY_BYTES = 64 * 1024;
const MAX_RECIPIENTS = 10;
const MAX_SUBJECT_LENGTH = 200;
const MAX_MESSAGE_LENGTH = 10000;
const MAX_SENDS_PER_HOUR = 25;
const MAX_SENDS_PER_IP_HOUR = 40;
const HOUR_MS = 60 * 60 * 1000;
const HOSTNAME_RE = /^[a-z0-9.-]+(?::\d{1,5})?$/i;
const DEFAULT_DATA_DIR = path.resolve(process.cwd(), 'data');
const PREFS_FILE = path.resolve(DEFAULT_DATA_DIR, 'email-preferences.json');

export interface ServerEmailPreference {
  id: string;
  email: string;
  status: 'subscribed' | 'unsubscribed';
  updatedAt: string;
  subscribedAt?: string;
  unsubscribedAt?: string;
  source: 'explicit_opt_in' | 'one_click_link' | 'workspace_admin';
  consentConfirmed?: boolean;
  consentNote?: string;
}

type NodeReq = IncomingMessage & {
  body?: unknown;
  query?: Record<string, unknown>;
  secure?: boolean;
};

const globalEmailStore = globalThis as typeof globalThis & {
  __tmEmailSendHistory?: Map<string, number[]>;
  __tmEmailPrefs?: Map<string, ServerEmailPreference>;
  __tmEmailPrefsLoaded?: boolean;
  __tmUnsubFallbackSecret?: Buffer;
};

const sendHistory = (globalEmailStore.__tmEmailSendHistory ??= new Map());
const emailPrefsMap = (globalEmailStore.__tmEmailPrefs ??= new Map());

function getUnsubSecret(): Buffer {
  const configured =
    (process.env['SESSION_SECRET'] || '').trim() ||
    (process.env['API_SECRET'] || '').trim() ||
    (process.env['RESEND_API_KEY'] || '').trim();
  if (configured) {
    return crypto.createHash('sha256').update(`tm-eu-unsub-v1:${configured}`, 'utf8').digest();
  }
  if (!globalEmailStore.__tmUnsubFallbackSecret) {
    globalEmailStore.__tmUnsubFallbackSecret = crypto.randomBytes(32);
  }
  return globalEmailStore.__tmUnsubFallbackSecret;
}

function signUnsubToken(email: string): string {
  const normalized = email.trim().toLowerCase();
  const payload = Buffer.from(normalized, 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getUnsubSecret())
    .update(payload, 'utf8')
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifyUnsubToken(token: string): string | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  if (!payload || !sig) return null;
  const expected = crypto
    .createHmac('sha256', getUnsubSecret())
    .update(payload, 'utf8')
    .digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const email = Buffer.from(payload, 'base64url').toString('utf8').trim().toLowerCase();
    return isValidEmail(email) ? email : null;
  } catch {
    return null;
  }
}

function prefIdForEmail(email: string): string {
  return `pref-${email.trim().toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, 96)}`;
}

function loadEmailPrefsOnce(): void {
  if (globalEmailStore.__tmEmailPrefsLoaded) return;
  globalEmailStore.__tmEmailPrefsLoaded = true;
  if (!PREFS_FILE.startsWith(DEFAULT_DATA_DIR + path.sep)) return;
  try {
    if (!fs.existsSync(PREFS_FILE)) return;
    const raw = fs.readFileSync(PREFS_FILE, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return;
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Partial<ServerEmailPreference>;
      const email = typeof rec.email === 'string' ? rec.email.trim().toLowerCase() : '';
      if (!isValidEmail(email)) continue;
      if (rec.status !== 'subscribed' && rec.status !== 'unsubscribed') continue;
      emailPrefsMap.set(email, {
        id: typeof rec.id === 'string' && rec.id ? rec.id : prefIdForEmail(email),
        email,
        status: rec.status,
        updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : new Date().toISOString(),
        subscribedAt: typeof rec.subscribedAt === 'string' ? rec.subscribedAt : undefined,
        unsubscribedAt: typeof rec.unsubscribedAt === 'string' ? rec.unsubscribedAt : undefined,
        source:
          rec.source === 'explicit_opt_in' ||
          rec.source === 'one_click_link' ||
          rec.source === 'workspace_admin'
            ? rec.source
            : 'workspace_admin',
        consentConfirmed: Boolean(rec.consentConfirmed),
        consentNote: typeof rec.consentNote === 'string' ? rec.consentNote.slice(0, 300) : undefined,
      });
    }
  } catch {
    // Ignore read errors on serverless or missing data directory
  }
}

function saveEmailPrefs(): void {
  if (!PREFS_FILE.startsWith(DEFAULT_DATA_DIR + path.sep)) return;
  try {
    fs.mkdirSync(DEFAULT_DATA_DIR, { recursive: true });
    const tmpFile = `${PREFS_FILE}.${process.pid}.tmp`;
    const list = Array.from(emailPrefsMap.values()).slice(0, 1000);
    fs.writeFileSync(tmpFile, JSON.stringify(list, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpFile, PREFS_FILE);
  } catch {
    // Read-only filesystem (e.g., serverless runtime) — keep in-memory map active
  }
}

function setServerEmailPref(input: {
  email: string;
  status: 'subscribed' | 'unsubscribed';
  source: ServerEmailPreference['source'];
  consentConfirmed?: boolean;
  consentNote?: string;
}): ServerEmailPreference {
  loadEmailPrefsOnce();
  const normalized = input.email.trim().toLowerCase();
  const now = new Date().toISOString();
  const existing = emailPrefsMap.get(normalized);
  const record: ServerEmailPreference = {
    id: existing?.id || prefIdForEmail(normalized),
    email: normalized,
    status: input.status,
    updatedAt: now,
    subscribedAt: input.status === 'subscribed' ? now : existing?.subscribedAt,
    unsubscribedAt: input.status === 'unsubscribed' ? now : existing?.unsubscribedAt,
    source: input.source,
    consentConfirmed:
      input.status === 'subscribed' ? Boolean(input.consentConfirmed) : existing?.consentConfirmed,
    consentNote: input.consentNote ?? existing?.consentNote,
  };
  emailPrefsMap.set(normalized, record);
  saveEmailPrefs();
  return record;
}

function getBaseOriginForReq(req: NodeReq): string {
  // Prefer configured canonical origins so forged X-Forwarded-Host headers cannot poison unsubscribe links.
  const configured = (process.env['APP_URL'] || '').trim();
  if (configured) {
    try {
      return new URL(configured).origin;
    } catch {
      // fall through
    }
  }
  const vercelProd = (process.env['VERCEL_PROJECT_PRODUCTION_URL'] || '')
    .trim()
    .replace(/^https?:\/\//, '')
    .replace(/\/+$/, '');
  if (vercelProd && HOSTNAME_RE.test(vercelProd)) {
    return `https://${vercelProd}`;
  }
  const vercelHost = (process.env['VERCEL_URL'] || '')
    .trim()
    .replace(/^https?:\/\//, '')
    .replace(/\/+$/, '');
  if (vercelHost && HOSTNAME_RE.test(vercelHost)) {
    return `https://${vercelHost}`;
  }
  const host = (getHeader(req, 'host') || '').trim();
  if (host && HOSTNAME_RE.test(host)) {
    const rawProto = (getHeader(req, 'x-forwarded-proto') || (req.secure ? 'https' : 'http'))
      .split(',')[0]
      .trim()
      .toLowerCase();
    const proto = rawProto === 'https' ? 'https' : 'http';
    return `${proto}://${host}`;
  }
  return getAppUrl();
}

function buildUnsubscribeUrl(req: NodeReq, email: string): string {
  const origin = getBaseOriginForReq(req);
  const token = signUnsubToken(email);
  return `${origin}/api/email/unsubscribe?token=${encodeURIComponent(token)}`;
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

function getResendApiKey(): string {
  return (process.env['RESEND_API_KEY'] || '').trim();
}

function getConfiguredFromEmail(): string {
  return (process.env['RESEND_FROM_EMAIL'] || '').trim() || 'Team Management <onboarding@resend.dev>';
}

function extractBareEmail(fromValue: string): string {
  const match = fromValue.match(/<([^>]+)>/);
  return (match?.[1] ?? fromValue).trim();
}

function sanitizeHeaderValue(value: string, maxLen: number): string {
  return value.replace(/[\r\n\0<>"]+/g, ' ').trim().slice(0, maxLen);
}

function isValidEmail(email: string): boolean {
  return email.length > 3 && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function parseRecipients(raw: unknown): string[] {
  const items: string[] = [];
  if (Array.isArray(raw)) {
    for (const entry of raw) {
      if (typeof entry === 'string') {
        items.push(...entry.split(','));
      }
    }
  } else if (typeof raw === 'string') {
    items.push(...raw.split(','));
  }

  const seen = new Set<string>();
  const valid: string[] = [];
  for (const part of items) {
    const email = part.trim().toLowerCase();
    if (!email) continue;
    if (!isValidEmail(email)) return [];
    if (!seen.has(email)) {
      seen.add(email);
      valid.push(email);
    }
  }
  return valid;
}

function checkRateLimit(bucketKey: string, maxPerHour = MAX_SENDS_PER_HOUR): boolean {
  const now = Date.now();
  const prev = (sendHistory.get(bucketKey) ?? []).filter((ts: number) => now - ts < HOUR_MS);
  if (prev.length >= maxPerHour) {
    sendHistory.set(bucketKey, prev);
    return false;
  }
  prev.push(now);
  sendHistory.set(bucketKey, prev);
  if (sendHistory.size > 500) {
    for (const [key, list] of sendHistory.entries()) {
      const fresh = list.filter((ts: number) => now - ts < HOUR_MS);
      if (fresh.length === 0) sendHistory.delete(key);
      else sendHistory.set(key, fresh);
    }
  }
  return true;
}

function buildEmailHtml(
  subject: string,
  message: string,
  workspaceName: string,
  senderEmail: string,
  unsubscribeUrl?: string
): string {
  const paragraphs = message
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map(
      (block) =>
        `<p style="margin:0 0 14px;font-size:14px;line-height:1.6;color:#171717;">${escapeHtml(block).replace(/\n/g, '<br />')}</p>`
    )
    .join('');

  const complianceFooter = unsubscribeUrl
    ? `<p style="margin:8px 0 0;font-size:11px;line-height:1.5;color:#737373;">
        You are receiving this email from ${escapeHtml(workspaceName)}. Under EU GDPR &amp; ePrivacy rules, you may withdraw consent or change your preference at any time:
        <a href="${escapeHtml(unsubscribeUrl)}" style="color:#171717;text-decoration:underline;font-weight:500;">Unsubscribe / Manage preferences</a>
      </p>`
    : '';

  return `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:32px 16px;background:#fafafa;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#171717;">
    <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #eaeaea;border-radius:8px;padding:28px 32px;">
      <div style="font-size:12px;font-weight:600;letter-spacing:0.02em;color:#666666;margin-bottom:16px;">${escapeHtml(workspaceName)}</div>
      <h1 style="margin:0 0 18px;font-size:18px;font-weight:600;letter-spacing:-0.02em;color:#0a0a0a;">${escapeHtml(subject)}</h1>
      ${paragraphs}
      <hr style="border:0;border-top:1px solid #eaeaea;margin:24px 0 14px;" />
      <p style="margin:0;font-size:12px;color:#737373;">Sent by ${escapeHtml(senderEmail)} via ${escapeHtml(workspaceName)}.</p>
      ${complianceFooter}
    </div>
  </body>
</html>`;
}

export async function handleEmailStatus(req: NodeReq, res: ServerResponse): Promise<void> {
  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'Method not allowed.' });
    return;
  }

  const user = await getAuthenticatedUserAsync(req);
  if (!user) {
    sendJson(res, 401, { error: 'Authentication required.' });
    return;
  }

  const configured = Boolean(getResendApiKey());
  const rawFrom = getConfiguredFromEmail();
  const bareFrom = extractBareEmail(rawFrom);
  const hasCustomDomain = !bareFrom.toLowerCase().endsWith('@resend.dev');

  sendJson(res, 200, {
    configured,
    fromEmail: bareFrom,
    hasCustomDomain,
  });
}

export async function handleSendEmail(
  req: NodeReq,
  res: ServerResponse,
  allowedOrigins: string[] = []
): Promise<void> {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed.' });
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

  const apiKey = getResendApiKey();
  if (!apiKey) {
    sendJson(res, 503, { error: 'Resend API key is not configured on the server.' });
    return;
  }

  const ip = getClientIp(req);
  if (!checkRateLimit(`user:${user.email}`, MAX_SENDS_PER_HOUR) || !checkRateLimit(`ip:${ip}`, MAX_SENDS_PER_IP_HOUR)) {
    sendJson(res, 429, { error: 'Email rate limit reached. Try again later.' });
    return;
  }

  const body = await readJsonBody(req);
  const recipients = parseRecipients(body['to']);
  if (recipients.length === 0) {
    sendJson(res, 400, { error: 'Enter at least one valid recipient email address.' });
    return;
  }
  const hasCcInput =
    (typeof body['cc'] === 'string' && body['cc'].trim().length > 0) ||
    (Array.isArray(body['cc']) && body['cc'].some((v) => typeof v === 'string' && v.trim().length > 0));
  const ccRecipients = hasCcInput ? parseRecipients(body['cc']) : [];
  if (hasCcInput && ccRecipients.length === 0) {
    sendJson(res, 400, { error: 'One or more CC email addresses are invalid.' });
    return;
  }
  const hasBccInput =
    (typeof body['bcc'] === 'string' && body['bcc'].trim().length > 0) ||
    (Array.isArray(body['bcc']) && body['bcc'].some((v) => typeof v === 'string' && v.trim().length > 0));
  const bccRecipients = hasBccInput ? parseRecipients(body['bcc']) : [];
  if (hasBccInput && bccRecipients.length === 0) {
    sendJson(res, 400, { error: 'One or more BCC email addresses are invalid.' });
    return;
  }
  const allTargets = Array.from(new Set([...recipients, ...ccRecipients, ...bccRecipients]));
  if (recipients.length + ccRecipients.length + bccRecipients.length > MAX_RECIPIENTS) {
    sendJson(res, 400, {
      error: `You can send to at most ${MAX_RECIPIENTS} total recipients (To, CC, BCC) at once.`,
    });
    return;
  }

  const rawSubject = typeof body['subject'] === 'string' ? body['subject'] : '';
  const subject = sanitizeHeaderValue(rawSubject, MAX_SUBJECT_LENGTH);
  if (!subject) {
    sendJson(res, 400, { error: 'Email subject is required.' });
    return;
  }

  const rawMessage = typeof body['message'] === 'string' ? body['message'] : '';
  const message = rawMessage.trim().slice(0, MAX_MESSAGE_LENGTH);
  if (!message) {
    sendJson(res, 400, { error: 'Email message cannot be empty.' });
    return;
  }

  const rawReplyTo = typeof body['replyTo'] === 'string' ? body['replyTo'].trim().toLowerCase() : '';
  if (rawReplyTo && !isValidEmail(rawReplyTo)) {
    sendJson(res, 400, { error: 'Enter a valid reply-to email address.' });
    return;
  }

  loadEmailPrefsOnce();
  const includeUnsubscribe = body['includeUnsubscribe'] !== false;
  // Enforce GDPR/ePrivacy suppression across To, CC, and BCC recipients alike.
  const unsubscribedTargets = allTargets.filter(
    (email) => emailPrefsMap.get(email)?.status === 'unsubscribed'
  );
  if (includeUnsubscribe && unsubscribedTargets.length > 0) {
    sendJson(res, 400, {
      error: `Cannot send to unsubscribed address(es): ${unsubscribedTargets.join(', ')}. They must opt back in first under EU GDPR/ePrivacy rules.`,
    });
    return;
  }

  const rawFromName = typeof body['fromName'] === 'string' ? body['fromName'] : '';
  const displayName = sanitizeHeaderValue(rawFromName, 80) || 'Team Management';
  const bareFrom = extractBareEmail(getConfiguredFromEmail());
  const fromHeader = `${displayName} <${bareFrom}>`;
  const effectiveReplyTo = rawReplyTo || user.email;

  try {
    const sentIds: string[] = [];

    if (!includeUnsubscribe) {
      // Standard group send so recipients see To/CC headers properly on the thread.
      const payload: Record<string, unknown> = {
        from: fromHeader,
        to: recipients,
        subject,
        text: message,
        html: buildEmailHtml(subject, message, displayName, user.email),
        reply_to: effectiveReplyTo,
      };
      if (ccRecipients.length > 0) payload['cc'] = ccRecipients;
      if (bccRecipients.length > 0) payload['bcc'] = bccRecipients;

      const resendRes = await fetch(RESEND_EMAILS_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      const data = (await resendRes.json().catch(() => ({}))) as {
        id?: string;
        message?: string;
        error?: string;
      };

      if (!resendRes.ok) {
        const reason =
          typeof data.message === 'string' && data.message.trim()
            ? data.message.trim()
            : typeof data.error === 'string' && data.error.trim()
              ? data.error.trim()
              : 'Email provider rejected the request.';
        sendJson(res, 502, { error: reason });
        return;
      }

      sentIds.push(data.id || `msg_${Date.now()}`);
    } else {
      // Send individually per recipient so each email carries a personal signed RFC 8058 unsubscribe link & header.
      for (const recipient of recipients) {
        const unsubscribeUrl = buildUnsubscribeUrl(req, recipient);
        const plainText = `${message}\n\n---\nYou are receiving this email from ${displayName}.\nUnsubscribe or manage preferences: ${unsubscribeUrl}`;

        const payload: Record<string, unknown> = {
          from: fromHeader,
          to: [recipient],
          subject,
          text: plainText,
          html: buildEmailHtml(subject, message, displayName, user.email, unsubscribeUrl),
          reply_to: effectiveReplyTo,
          headers: {
            'List-Unsubscribe': `<${unsubscribeUrl}>`,
            'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
          },
        };

        const resendRes = await fetch(RESEND_EMAILS_URL, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
        });

        const data = (await resendRes.json().catch(() => ({}))) as {
          id?: string;
          message?: string;
          error?: string;
        };

        if (!resendRes.ok) {
          const reason =
            typeof data.message === 'string' && data.message.trim()
              ? data.message.trim()
              : typeof data.error === 'string' && data.error.trim()
                ? data.error.trim()
                : 'Email provider rejected the request.';
          sendJson(res, 502, { error: reason });
          return;
        }

        sentIds.push(data.id || `msg_${Date.now()}`);
      }
    }

    sendJson(res, 200, {
      ok: true,
      id: sentIds[0] || `msg_${Date.now()}`,
      to: recipients,
      cc: ccRecipients,
      bcc: bccRecipients,
      from: fromHeader,
      subject,
      sentAt: new Date().toISOString(),
    });
  } catch {
    sendJson(res, 502, { error: 'Could not reach Resend email service.' });
  }
}

const RESEND_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

export interface EmailMessageRecord {
  id: string;
  direction: 'sent' | 'received';
  from: string;
  to: string[];
  cc: string[];
  replyTo: string[];
  subject: string;
  snippet: string;
  text: string;
  createdAt: string;
  lastEvent?: string;
}

function htmlToPlainText(rawHtml: string): string {
  return rawHtml
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function toStringArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0)
      .map((entry) => entry.trim())
      .slice(0, 25);
  }
  if (typeof value === 'string' && value.trim()) {
    return [value.trim()];
  }
  return [];
}

function isOtpVerificationEmail(record: { subject: string; text: string }): boolean {
  const subject = record.subject.toLowerCase();
  const body = record.text.toLowerCase();
  if (subject.includes('verification code') || subject.includes('one-time')) {
    return true;
  }
  if (body.includes('enter this 6-digit code to sign in')) {
    return true;
  }
  return false;
}

function mapResendMessage(raw: Record<string, unknown>, direction: 'sent' | 'received'): EmailMessageRecord | null {
  const id = typeof raw['id'] === 'string' ? raw['id'].trim() : '';
  if (!id || !RESEND_ID_RE.test(id)) return null;
  const from = typeof raw['from'] === 'string' ? raw['from'].trim() : '';
  const subject =
    typeof raw['subject'] === 'string' && raw['subject'].trim()
      ? raw['subject'].trim()
      : '(No subject)';
  const rawText = typeof raw['text'] === 'string' ? raw['text'].trim() : '';
  const rawHtml = typeof raw['html'] === 'string' ? raw['html'] : '';
  const text = rawText || (rawHtml ? htmlToPlainText(rawHtml) : '');
  // Never expose authentication OTP emails via the shared email history API.
  if (isOtpVerificationEmail({ subject, text })) {
    return null;
  }
  const snippet = text.replace(/\s+/g, ' ').slice(0, 140);
  const createdAt =
    typeof raw['created_at'] === 'string' && raw['created_at']
      ? raw['created_at']
      : new Date().toISOString();
  const lastEvent = typeof raw['last_event'] === 'string' ? raw['last_event'] : undefined;

  return {
    id,
    direction,
    from,
    to: toStringArray(raw['to']),
    cc: toStringArray(raw['cc']),
    replyTo: toStringArray(raw['reply_to']),
    subject,
    snippet,
    text,
    createdAt,
    ...(lastEvent ? { lastEvent } : {}),
  };
}

function readQueryParam(req: NodeReq, key: string): string {
  if (req.query && typeof req.query[key] === 'string') {
    return String(req.query[key]).trim();
  }
  const rawUrl = req.url || '';
  const qIndex = rawUrl.indexOf('?');
  if (qIndex === -1) return '';
  try {
    const params = new URLSearchParams(rawUrl.slice(qIndex + 1));
    return (params.get(key) || '').trim();
  } catch {
    return '';
  }
}

export async function handleEmailMessages(req: NodeReq, res: ServerResponse): Promise<void> {
  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'Method not allowed.' });
    return;
  }

  const user = await getAuthenticatedUserAsync(req);
  if (!user) {
    sendJson(res, 401, { error: 'Authentication required.' });
    return;
  }

  const apiKey = getResendApiKey();
  if (!apiKey) {
    sendJson(res, 200, {
      configured: false,
      receivedSupported: false,
      messages: [],
    });
    return;
  }

  const messageId = readQueryParam(req, 'id');
  const rawDirection = readQueryParam(req, 'direction');
  const direction: 'sent' | 'received' = rawDirection === 'received' ? 'received' : 'sent';

  if (messageId) {
    if (!RESEND_ID_RE.test(messageId)) {
      sendJson(res, 400, { error: 'Invalid message ID.' });
      return;
    }
    const detailUrl =
      direction === 'received'
        ? `https://api.resend.com/emails/receiving/${encodeURIComponent(messageId)}`
        : `${RESEND_EMAILS_URL}/${encodeURIComponent(messageId)}`;
    try {
      const detailRes = await fetch(detailUrl, {
        headers: { Authorization: `Bearer ${apiKey}` },
      });
      if (!detailRes.ok) {
        sendJson(res, detailRes.status === 404 ? 404 : 502, {
          error: 'Could not load message details from Resend.',
        });
        return;
      }
      const raw = (await detailRes.json().catch(() => null)) as Record<string, unknown> | null;
      const mapped = raw ? mapResendMessage(raw, direction) : null;
      if (!mapped) {
        sendJson(res, 404, { error: 'Message not found.' });
        return;
      }
      sendJson(res, 200, { configured: true, message: mapped });
    } catch {
      sendJson(res, 502, { error: 'Could not reach Resend email service.' });
    }
    return;
  }

  const messages: EmailMessageRecord[] = [];
  let sentError = '';
  let sentRestricted = false;
  let receivedSupported = false;

  const [sentResult, recvResult] = await Promise.allSettled([
    fetch(`${RESEND_EMAILS_URL}?limit=50`, {
      headers: { Authorization: `Bearer ${apiKey}` },
    }),
    fetch('https://api.resend.com/emails/receiving?limit=50', {
      headers: { Authorization: `Bearer ${apiKey}` },
    }),
  ]);

  if (sentResult.status === 'fulfilled') {
    const sentRes = sentResult.value;
    if (sentRes.ok) {
      const payload = (await sentRes.json().catch(() => ({}))) as { data?: unknown };
      if (Array.isArray(payload.data)) {
        for (const item of payload.data) {
          if (item && typeof item === 'object') {
            const mapped = mapResendMessage(item as Record<string, unknown>, 'sent');
            if (mapped) messages.push(mapped);
          }
        }
      }
    } else {
      const errBody = (await sentRes.json().catch(() => ({}))) as {
        name?: string;
        message?: string;
      };
      const rawMsg =
        typeof errBody.message === 'string' && errBody.message.trim()
          ? errBody.message.trim()
          : '';
      if (
        errBody.name === 'restricted_api_key' ||
        rawMsg.toLowerCase().includes('only send emails') ||
        sentRes.status === 401
      ) {
        sentRestricted = true;
        sentError =
          'Your Resend API key is restricted to sending only. Enable Full Access in Resend to load sent and received history.';
      } else {
        sentError = rawMsg || 'Could not fetch sent emails from Resend.';
      }
    }
  } else {
    sentError = 'Could not reach Resend email service.';
  }

  if (recvResult.status === 'fulfilled') {
    const recvRes = recvResult.value;
    if (recvRes.ok) {
      receivedSupported = true;
      const payload = (await recvRes.json().catch(() => ({}))) as { data?: unknown };
      if (Array.isArray(payload.data)) {
        for (const item of payload.data) {
          if (item && typeof item === 'object') {
            const mapped = mapResendMessage(item as Record<string, unknown>, 'received');
            if (mapped) messages.push(mapped);
          }
        }
      }
    }
  }

  messages.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  sendJson(res, 200, {
    configured: true,
    receivedSupported,
    restrictedKey: sentRestricted,
    messages,
    ...(sentError ? { error: sentError } : {}),
  });
}

function sendHtmlPage(res: ServerResponse, status: number, html: string): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(html);
}

function renderPreferencePage(options: {
  email: string;
  token: string;
  status: 'subscribed' | 'unsubscribed';
  feedback?: string;
}): string {
  const safeEmail = escapeHtml(options.email);
  const safeToken = escapeHtml(options.token);
  const isUnsub = options.status === 'unsubscribed';
  const safeFeedback = options.feedback ? escapeHtml(options.feedback) : '';

  const actionForm = isUnsub
    ? `<form method="POST" action="/api/email/unsubscribe" style="margin-top:20px;">
        <input type="hidden" name="token" value="${safeToken}" />
        <input type="hidden" name="action" value="subscribe" />
        <label style="display:flex;align-items:flex-start;gap:8px;font-size:12.5px;color:#525252;margin-bottom:14px;text-align:left;cursor:pointer;">
          <input type="checkbox" name="consent" value="yes" required style="margin-top:2px;" />
          <span>I explicitly opt in to receive future emails from this workspace. I know I can unsubscribe at any time.</span>
        </label>
        <button type="submit" style="width:100%;height:38px;border:0;border-radius:6px;background:#171717;color:#ffffff;font-size:13px;font-weight:500;cursor:pointer;">
          Subscribe again
        </button>
      </form>`
    : `<form method="POST" action="/api/email/unsubscribe" style="margin-top:20px;">
        <input type="hidden" name="token" value="${safeToken}" />
        <input type="hidden" name="action" value="unsubscribe" />
        <button type="submit" style="width:100%;height:38px;border:0;border-radius:6px;background:#171717;color:#ffffff;font-size:13px;font-weight:500;cursor:pointer;">
          Unsubscribe
        </button>
      </form>`;

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>Email preferences</title>
  </head>
  <body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:#fafafa;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#171717;">
    <main style="width:100%;max-width:420px;background:#ffffff;border:1px solid #e5e5e5;border-radius:10px;padding:28px 28px 24px;box-sizing:border-box;">
      <div style="font-size:11px;font-weight:600;letter-spacing:0.04em;text-transform:uppercase;color:#737373;">Email Preferences</div>
      <h1 style="margin:8px 0 6px;font-size:19px;font-weight:600;letter-spacing:-0.02em;">${isUnsub ? 'Unsubscribed' : 'Manage subscription'}</h1>
      <p style="margin:0;font-size:13px;line-height:1.5;color:#525252;">Address: <strong style="color:#171717;">${safeEmail}</strong></p>
      ${safeFeedback ? `<p style="margin:14px 0 0;padding:10px 12px;border-radius:6px;background:#f5f5f5;border:1px solid #e5e5e5;font-size:12.5px;color:#171717;">${safeFeedback}</p>` : ''}
      ${actionForm}
      <p style="margin:18px 0 0;font-size:11px;line-height:1.5;color:#737373;">
        Your choice is recorded immediately in accordance with EU GDPR (Articles 7 &amp; 21) and the ePrivacy Directive.
      </p>
    </main>
  </body>
</html>`;
}

async function readRawBodyString(req: NodeReq): Promise<string> {
  if (typeof req.body === 'string') return req.body;
  if (req.body && typeof req.body === 'object') {
    const entries = Object.entries(req.body as Record<string, unknown>)
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v ?? ''))}`)
      .join('&');
    return entries;
  }
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > 8192) {
        req.destroy();
        resolve('');
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', () => resolve(''));
  });
}

// Public EU GDPR/ePrivacy & RFC 8058 one-click unsubscribe/resubscribe endpoint (no login required).
export async function handleEmailUnsubscribe(req: NodeReq, res: ServerResponse): Promise<void> {
  loadEmailPrefsOnce();
  if (req.method !== 'GET' && req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed.' });
    return;
  }

  let token = readQueryParam(req, 'token');
  let action: 'unsubscribe' | 'subscribe' = 'unsubscribe';
  let consentChecked = false;
  let isRfcOneClick = false;

  if (req.method === 'POST') {
    const raw = await readRawBodyString(req);
    const params = new URLSearchParams(raw);
    if (!token) token = (params.get('token') || '').trim();
    const rawAction = (params.get('action') || '').trim().toLowerCase();
    if (rawAction === 'subscribe') action = 'subscribe';
    consentChecked = params.get('consent') === 'yes';
    isRfcOneClick =
      params.get('List-Unsubscribe') === 'One-Click' ||
      raw.includes('List-Unsubscribe=One-Click');
  }

  const email = verifyUnsubToken(token);
  if (!email) {
    if (req.method === 'GET' || (getHeader(req, 'accept') || '').includes('text/html')) {
      sendHtmlPage(
        res,
        400,
        `<!doctype html><html lang="en"><head><meta charset="utf-8" /><title>Invalid link</title></head><body style="font-family:sans-serif;padding:48px;text-align:center;color:#171717;"><h1>Invalid or expired link</h1><p style="color:#525252;">Please use the unsubscribe link from your latest email.</p></body></html>`
      );
      return;
    }
    sendJson(res, 400, { error: 'Invalid unsubscribe token.' });
    return;
  }

  if (req.method === 'GET') {
    const existing = emailPrefsMap.get(email);
    const currentStatus: 'subscribed' | 'unsubscribed' =
      existing?.status === 'unsubscribed' ? 'unsubscribed' : 'subscribed';
    sendHtmlPage(res, 200, renderPreferencePage({ email, token, status: currentStatus }));
    return;
  }

  // POST handler
  if (action === 'subscribe') {
    if (!consentChecked) {
      sendHtmlPage(
        res,
        400,
        renderPreferencePage({
          email,
          token,
          status: 'unsubscribed',
          feedback: 'Please check the explicit consent box to subscribe again (EU GDPR Art. 7).',
        })
      );
      return;
    }
    const updated = setServerEmailPref({
      email,
      status: 'subscribed',
      source: 'explicit_opt_in',
      consentConfirmed: true,
      consentNote: 'Explicitly opted back in via preferences page.',
    });
    if (isRfcOneClick || !(getHeader(req, 'accept') || '').includes('text/html')) {
      sendJson(res, 200, { ok: true, preference: updated });
      return;
    }
    sendHtmlPage(
      res,
      200,
      renderPreferencePage({
        email,
        token,
        status: 'subscribed',
        feedback: 'You are subscribed again. You can unsubscribe at any time below.',
      })
    );
    return;
  }

  const updated = setServerEmailPref({
    email,
    status: 'unsubscribed',
    source: 'one_click_link',
    consentNote: isRfcOneClick ? 'RFC 8058 one-click unsubscribe.' : 'Unsubscribed via email link.',
  });

  if (isRfcOneClick || !(getHeader(req, 'accept') || '').includes('text/html')) {
    sendJson(res, 200, { ok: true, preference: updated });
    return;
  }

  sendHtmlPage(
    res,
    200,
    renderPreferencePage({
      email,
      token,
      status: 'unsubscribed',
      feedback: 'You have been unsubscribed and will no longer receive emails at this address.',
    })
  );
}

// Authenticated API to view/update EU subscription preferences & generate signed unsubscribe links.
export async function handleEmailPreferences(
  req: NodeReq,
  res: ServerResponse,
  allowedOrigins: string[] = []
): Promise<void> {
  loadEmailPrefsOnce();
  const user = await getAuthenticatedUserAsync(req);
  if (!user) {
    sendJson(res, 401, { error: 'Authentication required.' });
    return;
  }

  if (req.method === 'GET') {
    const emailQuery = readQueryParam(req, 'email').toLowerCase();
    if (emailQuery) {
      if (!isValidEmail(emailQuery)) {
        sendJson(res, 400, { error: 'Invalid email address.' });
        return;
      }
      sendJson(res, 200, {
        email: emailQuery,
        status: emailPrefsMap.get(emailQuery)?.status ?? 'subscribed',
        unsubscribeUrl: buildUnsubscribeUrl(req, emailQuery),
      });
      return;
    }
    const items = Array.from(emailPrefsMap.values())
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      .map((item) => ({
        ...item,
        unsubscribeUrl: buildUnsubscribeUrl(req, item.email),
      }));
    sendJson(res, 200, { preferences: items });
    return;
  }

  if (req.method === 'POST') {
    if (!isAllowedOrigin(req, allowedOrigins)) {
      sendJson(res, 403, { error: 'Invalid request origin.' });
      return;
    }
    const body = await readJsonBody(req);
    const email = typeof body['email'] === 'string' ? body['email'].trim().toLowerCase() : '';
    if (!isValidEmail(email)) {
      sendJson(res, 400, { error: 'Enter a valid email address.' });
      return;
    }
    const status = body['status'];
    if (status !== 'subscribed' && status !== 'unsubscribed') {
      sendJson(res, 400, { error: 'Status must be subscribed or unsubscribed.' });
      return;
    }
    const consentConfirmed = body['consentConfirmed'] === true;
    if (status === 'subscribed' && !consentConfirmed) {
      sendJson(res, 400, {
        error: 'Explicit consent confirmation is required to subscribe under EU GDPR rules.',
      });
      return;
    }
    const source: ServerEmailPreference['source'] =
      body['source'] === 'explicit_opt_in' || body['source'] === 'one_click_link'
        ? body['source']
        : 'workspace_admin';
    const note = typeof body['consentNote'] === 'string' ? body['consentNote'].trim().slice(0, 300) : undefined;
    const updated = setServerEmailPref({
      email,
      status,
      source,
      consentConfirmed: status === 'subscribed' ? true : undefined,
      consentNote: note,
    });
    sendJson(res, 200, {
      ok: true,
      preference: {
        ...updated,
        unsubscribeUrl: buildUnsubscribeUrl(req, updated.email),
      },
    });
    return;
  }

  sendJson(res, 405, { error: 'Method not allowed.' });
}
