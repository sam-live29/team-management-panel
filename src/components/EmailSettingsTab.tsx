import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  ChevronsDownUp,
  Copy,
  FileEdit,
  Forward,
  Inbox,
  Loader2,
  Mail,
  MailOpen,
  Maximize2,
  PenSquare,
  Reply,
  ReplyAll,
  RotateCcw,
  Search,
  Send,
  Square,
  Star,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { apiUrl } from '../lib/api';
import type { EmailLogEntry, PlaneStoreState } from '../types/plane';
import {
  EmailComposer,
  isValidEmail,
  parseRecipientTokens,
  RecipientChipInput,
  type EmailDraft,
} from './EmailComposer';
import { Button, IconButton } from './ui';

export interface EmailServiceStatus {
  configured: boolean;
  fromEmail: string;
  hasCustomDomain: boolean;
}

export interface SendEmailInput {
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  message: string;
  replyTo?: string;
  fromName?: string;
  kind?: 'direct' | 'invite';
  includeUnsubscribe?: boolean;
}

interface RemoteEmailMessage {
  id: string;
  direction: 'sent' | 'received';
  from: string;
  to: string[];
  cc?: string[];
  replyTo?: string[];
  subject: string;
  snippet?: string;
  text?: string;
  createdAt: string;
  lastEvent?: string;
}

interface UnifiedEmail {
  id: string;
  source: 'remote' | 'local';
  direction: 'sent' | 'received';
  status: 'sent' | 'failed' | 'received';
  from: string;
  to: string[];
  cc: string[];
  bcc: string[];
  replyTo: string[];
  subject: string;
  snippet: string;
  body: string;
  createdAt: string;
  error?: string;
  lastEvent?: string;
  canDelete: boolean;
}

interface EmailThread {
  key: string;
  subject: string;
  messages: UnifiedEmail[]; // chronological (oldest -> newest)
  latest: UnifiedEmail;
  hasUnread: boolean;
  hasStarred: boolean;
  hasFailed: boolean;
  allTrashed: boolean;
  hasInbox: boolean;
  hasSent: boolean;
}

interface MailLocalMeta {
  readIds: string[];
  starredIds: string[];
  trashedIds: string[];
  drafts: EmailDraft[];
}

type MailFolder = 'inbox' | 'starred' | 'sent' | 'drafts' | 'all' | 'failed' | 'trash';
type QuickFilter = 'all' | 'unread' | 'starred';

interface EmailSettingsTabProps {
  store: PlaneStoreState;
  emailStatus: EmailServiceStatus | null;
  loadingStatus: boolean;
  canFetchRemote?: boolean;
  currentUserEmail?: string;
  initialTo?: string;
  embedded?: boolean;
  onClearInitialTo?: () => void;
  onUpdateWorkspace?: (patch: Partial<PlaneStoreState['workspace']>) => void;
  onSendEmail: (input: SendEmailInput) => Promise<{ ok: boolean; error?: string }>;
  onDeleteEmailLog?: (id: string) => void;
  onRefreshStatus?: () => void;
  onNotify: (message: string) => void;
}

const EMPTY_META: MailLocalMeta = {
  readIds: [],
  starredIds: [],
  trashedIds: [],
  drafts: [],
};

function loadMailMeta(storageKey: string): MailLocalMeta {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return EMPTY_META;
    const parsed = JSON.parse(raw) as Partial<MailLocalMeta>;
    return {
      readIds: Array.isArray(parsed.readIds) ? parsed.readIds.filter((x) => typeof x === 'string') : [],
      starredIds: Array.isArray(parsed.starredIds)
        ? parsed.starredIds.filter((x) => typeof x === 'string')
        : [],
      trashedIds: Array.isArray(parsed.trashedIds)
        ? parsed.trashedIds.filter((x) => typeof x === 'string')
        : [],
      drafts: Array.isArray(parsed.drafts)
        ? parsed.drafts.filter((d): d is EmailDraft => Boolean(d && typeof d.id === 'string'))
        : [],
    };
  } catch {
    return EMPTY_META;
  }
}

function saveMailMeta(storageKey: string, meta: MailLocalMeta): void {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(meta));
  } catch {
    // Ignore storage quota errors
  }
}

function normalizeThreadKey(subject: string): string {
  const cleaned = subject
    .trim()
    .replace(/^(?:(?:re|fwd|fw)\s*:\s*)+/i, '')
    .trim()
    .toLowerCase();
  return cleaned || '(no subject)';
}

function formatListTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) {
    return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  }
  if (d.getFullYear() === now.getFullYear()) {
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatFullTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function extractBareAddress(raw: string): string {
  const match = raw.match(/<([^>]+)>/);
  return (match?.[1] ?? raw).trim().toLowerCase();
}

function extractDisplayName(raw: string): string {
  const angleIdx = raw.indexOf('<');
  if (angleIdx > 0) {
    const name = raw.slice(0, angleIdx).trim().replace(/^["']|["']$/g, '');
    if (name) return name;
  }
  const bare = extractBareAddress(raw);
  return bare || 'Unknown';
}

function getInitials(label: string): string {
  const clean = label.replace(/<[^>]+>/g, '').trim();
  const parts = clean.split(/[\s@._-]+/).filter(Boolean);
  if (parts.length === 0) return 'M';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
}

function buildSnippet(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, 120);
}

function splitQuotedBody(text: string): { main: string; quoted: string | null } {
  const markers = ['\n--- On ', '\n--- Forwarded message ---'];
  let earliest = -1;
  for (const marker of markers) {
    const idx = text.indexOf(marker);
    if (idx >= 0 && (earliest === -1 || idx < earliest)) {
      earliest = idx;
    }
  }
  if (earliest === -1) return { main: text, quoted: null };
  return {
    main: text.slice(0, earliest).trimEnd(),
    quoted: text.slice(earliest + 1).trim(),
  };
}

function isDraftEmpty(d: EmailDraft): boolean {
  return (
    d.to.length === 0 &&
    d.cc.length === 0 &&
    d.bcc.length === 0 &&
    !d.subject.trim() &&
    !d.body.trim()
  );
}

function makeDraftId(): string {
  return `draft-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function AccountAvatar({
  src,
  alt,
  size = 'sm',
}: {
  src?: string;
  alt: string;
  size?: 'sm' | 'md';
}) {
  const [failed, setFailed] = useState(false);
  const dim = size === 'md' ? 'h-9 w-9' : 'h-8 w-8';

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${dim} shrink-0 rounded-full border border-[var(--border)] object-cover select-none`}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className={`${dim} relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-[var(--border)] bg-[var(--bg-subtle)] text-[var(--fg-muted)] select-none`}
    >
      <svg viewBox="0 0 32 32" fill="currentColor" className="h-full w-full">
        <circle cx="16" cy="12" r="5.25" />
        <path d="M5.5 29c1.25-5.6 5.55-9.25 10.5-9.25s9.25 3.65 10.5 9.25" />
      </svg>
    </span>
  );
}

export function EmailSettingsTab({
  store,
  emailStatus,
  loadingStatus,
  canFetchRemote = true,
  currentUserEmail = '',
  initialTo,
  embedded = false,
  onClearInitialTo,
  onSendEmail,
  onDeleteEmailLog,
  onRefreshStatus,
  onNotify,
}: EmailSettingsTabProps) {
  const storageKey = useMemo(
    () => `tm_mail_meta_${store.workspace.slug || 'default'}`,
    [store.workspace.slug]
  );

  const [meta, setMeta] = useState<MailLocalMeta>(() => loadMailMeta(storageKey));
  const [folder, setFolder] = useState<MailFolder>('all');
  const [quickFilter, setQuickFilter] = useState<QuickFilter>('all');
  const [search, setSearch] = useState('');
  const [selectedThreadKey, setSelectedThreadKey] = useState<string | null>(null);
  const [checkedKeys, setCheckedKeys] = useState<Set<string>>(new Set());
  const [expandedMsgIds, setExpandedMsgIds] = useState<Set<string>>(new Set());
  const [detailsOpenId, setDetailsOpenId] = useState<string | null>(null);
  const [shownQuotedIds, setShownQuotedIds] = useState<Set<string>>(new Set());

  // Undo banner for moving threads to Trash
  const [undoState, setUndoState] = useState<{ label: string; ids: string[] } | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  // Remote Resend messages state
  const [remoteMessages, setRemoteMessages] = useState<RemoteEmailMessage[]>([]);
  const [remoteConfigured, setRemoteConfigured] = useState<boolean | null>(null);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [remoteError, setRemoteError] = useState('');
  const [restrictedKey, setRestrictedKey] = useState(false);
  const [receivedSupported, setReceivedSupported] = useState<boolean | null>(null);
  const [detailCache, setDetailCache] = useState<Record<string, string>>({});
  const [loadingDetailIds, setLoadingDetailIds] = useState<Set<string>>(new Set());

  // Inline reply / reply-all / forward inside active thread
  const [inlineMode, setInlineMode] = useState<'reply' | 'reply-all' | 'forward' | null>(null);
  const [inlineTo, setInlineTo] = useState<string[]>([]);
  const [inlineCc, setInlineCc] = useState<string[]>([]);
  const [inlineToDraft, setInlineToDraft] = useState('');
  const [inlineCcDraft, setInlineCcDraft] = useState('');
  const [inlineShowCc, setInlineShowCc] = useState(false);
  const [inlineBody, setInlineBody] = useState('');
  const [inlineError, setInlineError] = useState('');
  const [sendingInline, setSendingInline] = useState(false);
  const inlineBodyRef = useRef<HTMLTextAreaElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Floating Gmail-style composer (with auto-saved Draft)
  const [activeDraft, setActiveDraft] = useState<EmailDraft | null>(null);
  const [composeMinimized, setComposeMinimized] = useState(false);
  const [composeExpanded, setComposeExpanded] = useState(false);
  const [composeError, setComposeError] = useState('');
  const [sendingCompose, setSendingCompose] = useState(false);
  const [savedLabel, setSavedLabel] = useState('');
  const draftSaveTimerRef = useRef<number | null>(null);

  // Account avatar dropdown (beside search bar)
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [copiedEmail, setCopiedEmail] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement>(null);

  const currentUser = useMemo(() => {
    if (currentUserEmail) {
      const normalized = currentUserEmail.trim().toLowerCase();
      const byEmail = store.members.find((m) => m.email.toLowerCase() === normalized);
      if (byEmail) return byEmail;
    }
    return (
      store.members.find((m) => m.id === store.workspace.currentUserId) ??
      store.members[0] ??
      null
    );
  }, [store.members, store.workspace.currentUserId, currentUserEmail]);

  const accountEmail = (currentUserEmail || currentUser?.email || '').trim();
  const accountName =
    currentUser?.name?.trim() || (accountEmail ? accountEmail.split('@')[0] : 'Account');
  const accountRole = currentUser?.role || '';
  const accountTitle = currentUser?.title?.trim() || '';
  const accountAvatarUrl = currentUser?.avatarUrl || '';

  useEffect(() => {
    if (!accountMenuOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAccountMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [accountMenuOpen]);

  const configured = Boolean(emailStatus?.configured || remoteConfigured);

  // Persist local mail metadata (read, starred, trashed, drafts)
  useEffect(() => {
    saveMailMeta(storageKey, meta);
  }, [storageKey, meta]);

  // Clear undo toast automatically
  const showUndo = useCallback((label: string, ids: string[]) => {
    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    setUndoState({ label, ids });
    undoTimerRef.current = window.setTimeout(() => setUndoState(null), 5000);
  }, []);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
      if (draftSaveTimerRef.current) window.clearTimeout(draftSaveTimerRef.current);
    };
  }, []);

  const readSet = useMemo(() => new Set(meta.readIds), [meta.readIds]);
  const starredSet = useMemo(() => new Set(meta.starredIds), [meta.starredIds]);
  const trashedSet = useMemo(() => new Set(meta.trashedIds), [meta.trashedIds]);

  const fetchMessages = useCallback(async () => {
    if (!canFetchRemote) {
      setRemoteMessages([]);
      setRemoteConfigured(null);
      setReceivedSupported(false);
      setRestrictedKey(false);
      return;
    }
    setLoadingMessages(true);
    setRemoteError('');
    try {
      const res = await fetch(apiUrl('/api/email/messages'), {
        credentials: 'include',
        headers: { Accept: 'application/json' },
      });
      if (res.status === 401) {
        setRemoteMessages([]);
        setReceivedSupported(false);
        setRemoteError('Session expired. Sign in again to load emails.');
        return;
      }
      const data = (await res.json().catch(() => ({}))) as {
        configured?: boolean;
        receivedSupported?: boolean;
        restrictedKey?: boolean;
        messages?: RemoteEmailMessage[];
        error?: string;
      };
      if (!res.ok) {
        setRemoteError(data.error || 'Could not load emails from the server.');
        return;
      }
      if (typeof data.configured === 'boolean') {
        setRemoteConfigured(data.configured);
      }
      setReceivedSupported(Boolean(data.receivedSupported));
      setRestrictedKey(Boolean(data.restrictedKey));
      setRemoteMessages(Array.isArray(data.messages) ? data.messages : []);
      if (data.error) {
        setRemoteError(data.error);
      }
    } catch {
      setRemoteError('Could not reach email service. Check your connection and retry.');
    } finally {
      setLoadingMessages(false);
    }
  }, [canFetchRemote]);

  useEffect(() => {
    void fetchMessages();
  }, [fetchMessages]);

  const handleRefreshAll = useCallback(() => {
    void fetchMessages();
    onRefreshStatus?.();
  }, [fetchMessages, onRefreshStatus]);

  // Open composer when navigating here from Team view with initialTo
  useEffect(() => {
    if (!initialTo) return;
    const parsed = Array.from(new Set(parseRecipientTokens(initialTo)));
    setActiveDraft({
      id: makeDraftId(),
      to: parsed,
      cc: [],
      bcc: [],
      replyTo: store.workspace.emailReplyTo || '',
      subject: '',
      body: '',
      updatedAt: new Date().toISOString(),
    });
    setComposeError('');
    setSavedLabel('');
    setComposeMinimized(false);
    onClearInitialTo?.();
  }, [initialTo, onClearInitialTo, store.workspace.emailReplyTo]);

  // Auto-save active floating draft
  useEffect(() => {
    if (!activeDraft) return;
    if (draftSaveTimerRef.current) window.clearTimeout(draftSaveTimerRef.current);
    if (isDraftEmpty(activeDraft)) {
      setSavedLabel('');
      return;
    }
    setSavedLabel('Saving…');
    draftSaveTimerRef.current = window.setTimeout(() => {
      setMeta((prev) => {
        const rest = prev.drafts.filter((d) => d.id !== activeDraft.id);
        return { ...prev, drafts: [activeDraft, ...rest].slice(0, 50) };
      });
      setSavedLabel('Draft saved');
    }, 450);
  }, [activeDraft]);

  // Combine real Resend messages and local workspace emailLogs (deduplicated by ID)
  const allEmails = useMemo<UnifiedEmail[]>(() => {
    const localLogs: EmailLogEntry[] = store.emailLogs ?? [];
    const byId = new Map<string, UnifiedEmail>();

    for (const log of localLogs) {
      const body = log.body || '';
      byId.set(log.id, {
        id: log.id,
        source: 'local',
        direction: log.direction === 'received' ? 'received' : 'sent',
        status:
          log.status === 'failed'
            ? 'failed'
            : log.direction === 'received'
              ? 'received'
              : 'sent',
        from: log.from || log.sentBy || emailStatus?.fromEmail || currentUserEmail || 'Workspace',
        to: Array.isArray(log.to) ? log.to : [],
        cc: Array.isArray(log.cc) ? log.cc : [],
        bcc: Array.isArray(log.bcc) ? log.bcc : [],
        replyTo: Array.isArray(log.replyTo) ? log.replyTo : [],
        subject: log.subject || '(No subject)',
        snippet: log.status === 'failed' && log.error ? log.error : buildSnippet(body),
        body,
        createdAt: log.sentAt,
        error: log.error,
        canDelete: Boolean(onDeleteEmailLog),
      });
    }

    for (const msg of remoteMessages) {
      const existing = byId.get(msg.id);
      const cachedBody = detailCache[msg.id];
      const mergedBody = cachedBody || msg.text || existing?.body || '';
      byId.set(msg.id, {
        id: msg.id,
        source: 'remote',
        direction: msg.direction,
        status:
          msg.direction === 'received'
            ? 'received'
            : msg.lastEvent === 'bounced' || msg.lastEvent === 'failed'
              ? 'failed'
              : 'sent',
        from: msg.from || existing?.from || emailStatus?.fromEmail || 'Workspace',
        to: msg.to.length > 0 ? msg.to : existing?.to ?? [],
        cc: msg.cc && msg.cc.length > 0 ? msg.cc : existing?.cc ?? [],
        bcc: existing?.bcc ?? [],
        replyTo: msg.replyTo && msg.replyTo.length > 0 ? msg.replyTo : existing?.replyTo ?? [],
        subject: msg.subject || existing?.subject || '(No subject)',
        snippet: msg.snippet || buildSnippet(mergedBody) || existing?.snippet || '',
        body: mergedBody,
        createdAt: msg.createdAt || existing?.createdAt || new Date().toISOString(),
        error: existing?.error,
        lastEvent: msg.lastEvent,
        canDelete: Boolean(existing && onDeleteEmailLog),
      });
    }

    return Array.from(byId.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }, [
    store.emailLogs,
    remoteMessages,
    detailCache,
    emailStatus?.fromEmail,
    currentUserEmail,
    onDeleteEmailLog,
  ]);

  // Group messages into threaded conversations
  const allThreads = useMemo<EmailThread[]>(() => {
    const groups = new Map<string, UnifiedEmail[]>();
    for (const msg of allEmails) {
      const key = normalizeThreadKey(msg.subject);
      const list = groups.get(key) ?? [];
      list.push(msg);
      groups.set(key, list);
    }

    const result: EmailThread[] = [];
    for (const [key, list] of groups.entries()) {
      const sorted = [...list].sort(
        (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
      );
      const latest = sorted[sorted.length - 1];
      const hasUnread = sorted.some((m) => m.direction === 'received' && !readSet.has(m.id));
      const hasStarred = sorted.some((m) => starredSet.has(m.id));
      const hasFailed = sorted.some((m) => m.status === 'failed');
      const allTrashed = sorted.every((m) => trashedSet.has(m.id));
      const hasInbox = sorted.some((m) => m.direction === 'received' && !trashedSet.has(m.id));
      const hasSent = sorted.some(
        (m) => m.direction === 'sent' && m.status !== 'failed' && !trashedSet.has(m.id)
      );
      result.push({
        key,
        subject: sorted[0].subject.replace(/^(?:(?:re|fwd|fw)\s*:\s*)+/i, '').trim() || sorted[0].subject,
        messages: sorted,
        latest,
        hasUnread,
        hasStarred,
        hasFailed,
        allTrashed,
        hasInbox,
        hasSent,
      });
    }

    return result.sort(
      (a, b) => new Date(b.latest.createdAt).getTime() - new Date(a.latest.createdAt).getTime()
    );
  }, [allEmails, readSet, starredSet, trashedSet]);

  const counts = useMemo(
    () => ({
      inboxUnread: allThreads.filter((t) => !t.allTrashed && t.hasInbox && t.hasUnread).length,
      inboxTotal: allThreads.filter((t) => !t.allTrashed && t.hasInbox).length,
      starred: allThreads.filter((t) => !t.allTrashed && t.hasStarred).length,
      sent: allThreads.filter((t) => !t.allTrashed && t.hasSent).length,
      drafts: meta.drafts.length,
      all: allThreads.filter((t) => !t.allTrashed).length,
      failed: allThreads.filter((t) => !t.allTrashed && t.hasFailed).length,
      trash: allThreads.filter((t) => t.allTrashed).length,
    }),
    [allThreads, meta.drafts.length]
  );

  const visibleThreads = useMemo(() => {
    if (folder === 'drafts') return [];
    const q = search.trim().toLowerCase();
    return allThreads.filter((t) => {
      if (folder === 'trash') {
        if (!t.allTrashed) return false;
      } else {
        if (t.allTrashed) return false;
        if (folder === 'inbox' && !t.hasInbox) return false;
        if (folder === 'starred' && !t.hasStarred) return false;
        if (folder === 'sent' && !t.hasSent) return false;
        if (folder === 'failed' && !t.hasFailed) return false;
      }
      if (quickFilter === 'unread' && !t.hasUnread) return false;
      if (quickFilter === 'starred' && !t.hasStarred) return false;
      if (!q) return true;
      return (
        t.subject.toLowerCase().includes(q) ||
        t.messages.some(
          (m) =>
            m.from.toLowerCase().includes(q) ||
            m.to.some((addr) => addr.toLowerCase().includes(q)) ||
            m.cc.some((addr) => addr.toLowerCase().includes(q)) ||
            m.snippet.toLowerCase().includes(q) ||
            m.body.toLowerCase().includes(q)
        )
      );
    });
  }, [allThreads, folder, quickFilter, search]);

  const visibleDrafts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return meta.drafts;
    return meta.drafts.filter(
      (d) =>
        d.subject.toLowerCase().includes(q) ||
        d.body.toLowerCase().includes(q) ||
        d.to.some((addr) => addr.toLowerCase().includes(q))
    );
  }, [meta.drafts, search]);

  const activeThread = useMemo(
    () => allThreads.find((t) => t.key === selectedThreadKey) ?? null,
    [allThreads, selectedThreadKey]
  );

  // Lazy-fetch bodies for all remote messages inside the selected thread
  useEffect(() => {
    if (!activeThread || !canFetchRemote) return;
    const toFetch = activeThread.messages.filter(
      (m) => m.source === 'remote' && !m.body && detailCache[m.id] === undefined && !loadingDetailIds.has(m.id)
    );
    if (toFetch.length === 0) return;

    setLoadingDetailIds((prev) => {
      const next = new Set(prev);
      toFetch.forEach((m) => next.add(m.id));
      return next;
    });

    for (const msg of toFetch) {
      fetch(
        apiUrl(
          `/api/email/messages?id=${encodeURIComponent(msg.id)}&direction=${encodeURIComponent(
            msg.direction
          )}`
        ),
        {
          credentials: 'include',
          headers: { Accept: 'application/json' },
        }
      )
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { message?: RemoteEmailMessage } | null) => {
          setDetailCache((prev) => ({ ...prev, [msg.id]: data?.message?.text ?? '' }));
        })
        .catch(() => {
          setDetailCache((prev) => ({ ...prev, [msg.id]: '' }));
        })
        .finally(() => {
          setLoadingDetailIds((prev) => {
            const next = new Set(prev);
            next.delete(msg.id);
            return next;
          });
        });
    }
  }, [activeThread, canFetchRemote, detailCache, loadingDetailIds]);

  // Reset per-thread UI when selecting a thread & auto-mark read
  const openThread = useCallback((thread: EmailThread) => {
    setSelectedThreadKey(thread.key);
    setExpandedMsgIds(new Set([thread.latest.id]));
    setDetailsOpenId(null);
    setInlineMode(null);
    setInlineBody('');
    setInlineError('');
    setInlineShowCc(false);

    const unreadIds = thread.messages
      .filter((m) => m.direction === 'received' && !readSet.has(m.id))
      .map((m) => m.id);
    if (unreadIds.length > 0) {
      setMeta((prev) => ({
        ...prev,
        readIds: Array.from(new Set([...prev.readIds, ...unreadIds])),
      }));
    }
  }, [readSet]);

  // --- Mutations: Read/Unread, Star, Trash, Restore, Delete Forever ---
  const setMessagesRead = useCallback((ids: string[], read: boolean) => {
    setMeta((prev) => {
      const next = new Set(prev.readIds);
      for (const id of ids) {
        if (read) next.add(id);
        else next.delete(id);
      }
      return { ...prev, readIds: Array.from(next) };
    });
  }, []);

  const toggleStarIds = useCallback((ids: string[], targetStarred?: boolean) => {
    setMeta((prev) => {
      const next = new Set(prev.starredIds);
      const shouldStar =
        targetStarred !== undefined ? targetStarred : !ids.some((id) => next.has(id));
      for (const id of ids) {
        if (shouldStar) next.add(id);
        else next.delete(id);
      }
      return { ...prev, starredIds: Array.from(next) };
    });
  }, []);

  const moveIdsToTrash = useCallback(
    (ids: string[], label: string) => {
      if (ids.length === 0) return;
      setMeta((prev) => ({
        ...prev,
        trashedIds: Array.from(new Set([...prev.trashedIds, ...ids])),
      }));
      showUndo(label, ids);
    },
    [showUndo]
  );

  const restoreIds = useCallback(
    (ids: string[]) => {
      const removeSet = new Set(ids);
      setMeta((prev) => ({
        ...prev,
        trashedIds: prev.trashedIds.filter((id) => !removeSet.has(id)),
      }));
      onNotify(ids.length === 1 ? 'Restored from Trash.' : `Restored ${ids.length} messages.`);
    },
    [onNotify]
  );

  const deleteForeverThreads = useCallback(
    (threads: EmailThread[]) => {
      const ids = new Set<string>();
      for (const t of threads) {
        for (const m of t.messages) {
          ids.add(m.id);
          if (m.canDelete && onDeleteEmailLog) {
            onDeleteEmailLog(m.id);
          }
        }
      }
      setMeta((prev) => ({
        ...prev,
        trashedIds: prev.trashedIds.filter((id) => !ids.has(id)),
        starredIds: prev.starredIds.filter((id) => !ids.has(id)),
        readIds: prev.readIds.filter((id) => !ids.has(id)),
      }));
      setSelectedThreadKey(null);
      setCheckedKeys(new Set());
      onNotify('Deleted permanently.');
    },
    [onDeleteEmailLog, onNotify]
  );

  const emptyTrash = useCallback(() => {
    const trashedThreads = allThreads.filter((t) => t.allTrashed);
    deleteForeverThreads(trashedThreads);
  }, [allThreads, deleteForeverThreads]);

  // --- Composer actions ---
  const openFreshCompose = useCallback(() => {
    setActiveDraft({
      id: makeDraftId(),
      to: [],
      cc: [],
      bcc: [],
      replyTo: store.workspace.emailReplyTo || '',
      subject: '',
      body: '',
      updatedAt: new Date().toISOString(),
    });
    setComposeError('');
    setSavedLabel('');
    setComposeMinimized(false);
  }, [store.workspace.emailReplyTo]);

  const openExistingDraft = (draft: EmailDraft) => {
    setActiveDraft(draft);
    setComposeError('');
    setSavedLabel('Draft');
    setComposeMinimized(false);
  };

  const deleteDraftById = (draftId: string) => {
    setMeta((prev) => ({ ...prev, drafts: prev.drafts.filter((d) => d.id !== draftId) }));
    if (activeDraft?.id === draftId) {
      setActiveDraft(null);
      setComposeError('');
      setComposeMinimized(false);
      setComposeExpanded(false);
    }
  };

  const startInlineAction = useCallback(
    (mode: 'reply' | 'reply-all' | 'forward', msg: UnifiedEmail) => {
      const ownEmail = (currentUserEmail || emailStatus?.fromEmail || '').toLowerCase();
      if (mode === 'forward') {
        setInlineTo([]);
        setInlineCc([]);
        setInlineShowCc(false);
        setInlineBody(
          `\n\n--- Forwarded message ---\nFrom: ${msg.from}\nDate: ${formatFullTime(
            msg.createdAt
          )}\nSubject: ${msg.subject}\nTo: ${msg.to.join(', ')}\n\n${msg.body || msg.snippet}`
        );
      } else {
        const primary =
          msg.direction === 'received'
            ? [extractBareAddress(msg.replyTo[0] || msg.from)]
            : msg.to.map(extractBareAddress);
        const uniqueTo = Array.from(new Set(primary.filter(isValidEmail)));
        let ccList: string[] = [];
        if (mode === 'reply-all') {
          const allOthers = [
            ...msg.to.map(extractBareAddress),
            ...msg.cc.map(extractBareAddress),
          ].filter(
            (addr) => isValidEmail(addr) && !uniqueTo.includes(addr) && addr !== ownEmail
          );
          ccList = Array.from(new Set(allOthers));
        }
        setInlineTo(uniqueTo);
        setInlineCc(ccList);
        setInlineShowCc(ccList.length > 0);
        setInlineBody('');
      }
      setInlineToDraft('');
      setInlineCcDraft('');
      setInlineError('');
      setInlineMode(mode);
      window.setTimeout(() => inlineBodyRef.current?.focus(), 30);
    },
    [currentUserEmail, emailStatus?.fromEmail]
  );

  const retryFailedMessage = (msg: UnifiedEmail) => {
    setActiveDraft({
      id: makeDraftId(),
      to: msg.to.map(extractBareAddress).filter(Boolean),
      cc: msg.cc.map(extractBareAddress).filter(Boolean),
      bcc: msg.bcc.map(extractBareAddress).filter(Boolean),
      replyTo: msg.replyTo[0] || store.workspace.emailReplyTo || '',
      subject: msg.subject,
      body: msg.body,
      updatedAt: new Date().toISOString(),
    });
    setComposeError('');
    setSavedLabel('');
    setComposeMinimized(false);
  };

  const handleComposeSend = async (resolved: EmailDraft) => {
    if (resolved.to.length === 0) {
      setComposeError('Add at least one recipient.');
      return;
    }
    const invalid = [...resolved.to, ...resolved.cc, ...resolved.bcc].find(
      (addr) => !isValidEmail(addr)
    );
    if (invalid) {
      setComposeError(`"${invalid}" is not a valid email address.`);
      return;
    }
    if (!resolved.subject.trim()) {
      setComposeError('Add a subject line.');
      return;
    }
    if (!resolved.body.trim()) {
      setComposeError('Write a message before sending.');
      return;
    }
    if (resolved.replyTo.trim() && !isValidEmail(resolved.replyTo.trim())) {
      setComposeError('Enter a valid Reply-To email address.');
      return;
    }

    setComposeError('');
    setSendingCompose(true);
    const result = await onSendEmail({
      to: resolved.to,
      cc: resolved.cc.length > 0 ? resolved.cc : undefined,
      bcc: resolved.bcc.length > 0 ? resolved.bcc : undefined,
      subject: resolved.subject.trim(),
      message: resolved.body.trim(),
      replyTo: resolved.replyTo.trim() || undefined,
      fromName: (store.workspace.emailSenderName || store.workspace.name).trim(),
      kind: 'direct',
      includeUnsubscribe: false,
    });
    setSendingCompose(false);

    if (!result.ok) {
      setComposeError(result.error || 'Could not send email.');
      return;
    }

    deleteDraftById(resolved.id);
    onNotify(
      resolved.to.length === 1
        ? `Sent to ${resolved.to[0]}`
        : `Sent to ${resolved.to.length} recipients`
    );
    void fetchMessages();
  };

  const handleInlineSend = async () => {
    if (!activeThread || !inlineMode || sendingInline) return;
    const latest = activeThread.latest;
    const mergedTo = Array.from(new Set([...inlineTo, ...parseRecipientTokens(inlineToDraft)]));
    const mergedCc = Array.from(new Set([...inlineCc, ...parseRecipientTokens(inlineCcDraft)]));
    if (inlineToDraft.trim()) setInlineToDraft('');
    if (inlineCcDraft.trim()) setInlineCcDraft('');
    setInlineTo(mergedTo);
    setInlineCc(mergedCc);

    if (mergedTo.length === 0) {
      setInlineError('Add at least one recipient.');
      return;
    }
    const invalid = [...mergedTo, ...mergedCc].find((a) => !isValidEmail(a));
    if (invalid) {
      setInlineError(`"${invalid}" is not a valid email address.`);
      return;
    }
    if (!inlineBody.trim()) {
      setInlineError('Write a message before sending.');
      return;
    }

    const prefix = inlineMode === 'forward' ? 'Fwd: ' : 'Re: ';
    const baseSub = activeThread.subject.replace(/^(?:(?:re|fwd|fw)\s*:\s*)+/i, '').trim();
    const subject = `${prefix}${baseSub || '(No subject)'}`;
    const fullMessage =
      inlineMode === 'forward'
        ? inlineBody.trim()
        : `${inlineBody.trim()}\n\n--- On ${formatFullTime(latest.createdAt)}, ${latest.from} wrote ---\n${latest.body}`;

    setInlineError('');
    setSendingInline(true);
    const result = await onSendEmail({
      to: mergedTo,
      cc: mergedCc.length > 0 ? mergedCc : undefined,
      subject,
      message: fullMessage,
      replyTo: store.workspace.emailReplyTo || undefined,
      fromName: (store.workspace.emailSenderName || store.workspace.name).trim(),
      kind: 'direct',
      includeUnsubscribe: false,
    });
    setSendingInline(false);

    if (!result.ok) {
      setInlineError(result.error || 'Could not send message.');
      return;
    }

    setInlineMode(null);
    setInlineBody('');
    onNotify(`Sent to ${mergedTo[0]}`);
    void fetchMessages();
  };

  // --- Bulk Selection Helpers ---
  const allVisibleChecked =
    visibleThreads.length > 0 && visibleThreads.every((t) => checkedKeys.has(t.key));
  const selectedThreadsList = useMemo(
    () => visibleThreads.filter((t) => checkedKeys.has(t.key)),
    [visibleThreads, checkedKeys]
  );

  const toggleCheckAll = () => {
    if (allVisibleChecked) {
      setCheckedKeys(new Set());
    } else {
      setCheckedKeys(new Set(visibleThreads.map((t) => t.key)));
    }
  };

  const toggleCheckOne = (key: string) => {
    setCheckedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const bulkIds = useMemo(
    () => selectedThreadsList.flatMap((t) => t.messages.map((m) => m.id)),
    [selectedThreadsList]
  );

  // --- Gmail Keyboard Shortcuts ---
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);

      if (e.key === 'Escape') {
        if (accountMenuOpen) setAccountMenuOpen(false);
        else if (detailsOpenId) setDetailsOpenId(null);
        else if (inlineMode) setInlineMode(null);
        else if (checkedKeys.size > 0) setCheckedKeys(new Set());
        return;
      }

      if (inInput || e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === 'c') {
        e.preventDefault();
        openFreshCompose();
      } else if (e.key === '/') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if ((e.key === 'j' || e.key === 'ArrowDown') && visibleThreads.length > 0) {
        e.preventDefault();
        const idx = visibleThreads.findIndex((t) => t.key === selectedThreadKey);
        const next = visibleThreads[Math.min(visibleThreads.length - 1, idx + 1)];
        if (next) openThread(next);
      } else if ((e.key === 'k' || e.key === 'ArrowUp') && visibleThreads.length > 0) {
        e.preventDefault();
        const idx = visibleThreads.findIndex((t) => t.key === selectedThreadKey);
        const prev = visibleThreads[Math.max(0, idx <= 0 ? 0 : idx - 1)];
        if (prev) openThread(prev);
      } else if (e.key === 'r' && activeThread && folder !== 'drafts') {
        e.preventDefault();
        startInlineAction('reply', activeThread.latest);
      } else if (e.key === 's' && activeThread) {
        e.preventDefault();
        toggleStarIds(
          activeThread.messages.map((m) => m.id),
          !activeThread.hasStarred
        );
      } else if ((e.key === 'e' || e.key === '#') && activeThread && folder !== 'trash') {
        e.preventDefault();
        moveIdsToTrash(
          activeThread.messages.map((m) => m.id),
          'Moved conversation to Trash'
        );
        setSelectedThreadKey(null);
      } else if (e.key === 'u' && activeThread) {
        e.preventDefault();
        setMessagesRead(
          activeThread.messages.map((m) => m.id),
          false
        );
        setSelectedThreadKey(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    accountMenuOpen,
    activeThread,
    checkedKeys.size,
    detailsOpenId,
    folder,
    inlineMode,
    moveIdsToTrash,
    openFreshCompose,
    openThread,
    selectedThreadKey,
    setMessagesRead,
    startInlineAction,
    toggleStarIds,
    visibleThreads,
  ]);

  const folders: Array<{ key: MailFolder; label: string; icon: React.ReactNode; count: number; highlight?: boolean }> = [
    { key: 'inbox', label: 'Inbox', icon: <Inbox className="h-4 w-4" />, count: counts.inboxUnread, highlight: counts.inboxUnread > 0 },
    { key: 'starred', label: 'Starred', icon: <Star className="h-4 w-4" />, count: counts.starred },
    { key: 'sent', label: 'Sent', icon: <Send className="h-4 w-4" />, count: counts.sent },
    { key: 'drafts', label: 'Drafts', icon: <FileEdit className="h-4 w-4" />, count: counts.drafts },
    { key: 'all', label: 'All mail', icon: <Mail className="h-4 w-4" />, count: counts.all },
    ...(counts.failed > 0 || folder === 'failed'
      ? [{ key: 'failed' as const, label: 'Failed', icon: <AlertCircle className="h-4 w-4" />, count: counts.failed, highlight: true }]
      : []),
    { key: 'trash', label: 'Trash', icon: <Trash2 className="h-4 w-4" />, count: counts.trash },
  ];

  const activeFolderLabel = folders.find((f) => f.key === folder)?.label ?? 'Mail';
  const containerClass = embedded
    ? 'relative flex h-[700px] min-h-[580px] flex-col overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] md:flex-row'
    : 'relative flex h-full min-h-[520px] flex-col overflow-hidden bg-[var(--bg-canvas)] md:flex-row';

  const switchFolder = (next: MailFolder) => {
    setFolder(next);
    setQuickFilter('all');
    setSelectedThreadKey(null);
    setCheckedKeys(new Set());
    setInlineMode(null);
  };

  return (
    <div className={containerClass}>
      {/* Left Navigation Rail (Desktop) */}
      <aside className="hidden w-[208px] shrink-0 flex-col border-r border-[var(--border)] bg-[var(--bg-surface)] p-3 md:flex">
        <Button
          variant="primary"
          size="md"
          fullWidth
          leftIcon={<PenSquare className="h-4 w-4" />}
          onClick={openFreshCompose}
          className="mb-4"
        >
          Compose
        </Button>

        <nav aria-label="Mail folders" className="space-y-0.5">
          {folders.map((item) => {
            const active = folder === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => switchFolder(item.key)}
                className={`flex w-full items-center justify-between rounded-md px-2.5 py-2 text-[13px] transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[var(--bg-active)] font-medium text-[var(--fg-primary)]'
                    : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <span
                    className={`shrink-0 ${
                      active ? 'text-[var(--fg-primary)]' : 'text-[var(--fg-muted)]'
                    }`}
                  >
                    {item.icon}
                  </span>
                  <span className="truncate">{item.label}</span>
                </span>
                {item.count > 0 && (
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      item.key === 'failed'
                        ? 'font-semibold text-[var(--danger)]'
                        : item.highlight
                          ? 'font-semibold text-[var(--fg-primary)]'
                          : 'text-[var(--fg-muted)]'
                    }`}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="mt-auto space-y-1 border-t border-[var(--border)] px-2 pt-3 text-[11.5px] leading-relaxed text-[var(--fg-muted)]">
          {loadingStatus ? (
            'Checking mail service…'
          ) : !canFetchRemote ? (
            'Email login required to sync Resend.'
          ) : configured ? (
            <span className="block truncate" title={emailStatus?.fromEmail}>
              {emailStatus?.fromEmail || 'Connected'}
            </span>
          ) : (
            'Set RESEND_API_KEY on server.'
          )}
          <div className="hidden text-[10.5px] text-[var(--fg-placeholder)] lg:block">
            C compose · / search · J/K move
          </div>
        </div>
      </aside>

      {/* Mobile Folder Bar */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--bg-surface)] px-3 py-2 md:hidden">
        <div className="flex min-w-0 items-center gap-1 overflow-x-auto">
          {folders.map((item) => {
            const active = folder === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => switchFolder(item.key)}
                className={`flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[12px] font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[var(--bg-active)] text-[var(--fg-primary)]'
                    : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                }`}
              >
                <span>{item.label}</span>
                {item.count > 0 && (
                  <span className="font-mono text-[11px] text-[var(--fg-muted)] tabular-nums">
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <Button
          variant="primary"
          size="xs"
          leftIcon={<PenSquare className="h-3.5 w-3.5" />}
          onClick={openFreshCompose}
        >
          New
        </Button>
      </div>

      {/* Main Split View: List + Thread Reader */}
      <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
        {/* Conversation List Column */}
        <section
          aria-label="Conversations"
          className={`flex w-full shrink-0 flex-col border-r border-[var(--border)] bg-[var(--bg-surface)] lg:w-[356px] xl:w-[392px] ${
            activeThread && folder !== 'drafts' ? 'hidden lg:flex' : 'flex'
          }`}
        >
          {/* Search Bar */}
          <div className="flex h-13 shrink-0 items-center gap-2 border-b border-[var(--border)] px-3">
            <div className="relative min-w-0 flex-1">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--fg-muted)]"
                aria-hidden="true"
              />
              <input
                ref={searchInputRef}
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`Search ${activeFolderLabel.toLowerCase()}`}
                aria-label="Search mail"
                className="h-8 w-full rounded-md border border-[var(--border)] bg-[var(--bg-subtle)] pl-8 pr-7 text-[12.5px] text-[var(--fg-primary)] placeholder:text-[var(--fg-placeholder)] transition-colors hover:border-[var(--border-strong)] focus:border-[var(--border-focus)] focus:bg-[var(--bg-surface)] focus:outline-none"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--fg-muted)] hover:text-[var(--fg-primary)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <div ref={accountMenuRef} className="relative shrink-0">
              <button
                type="button"
                onClick={() => setAccountMenuOpen((prev) => !prev)}
                aria-label="Account details"
                aria-haspopup="dialog"
                aria-expanded={accountMenuOpen}
                className={`flex h-8 w-8 items-center justify-center rounded-full transition-shadow focus:outline-none ${
                  accountMenuOpen
                    ? 'ring-2 ring-[var(--border-strong)]'
                    : 'hover:ring-2 hover:ring-[var(--border)] focus-visible:ring-2 focus-visible:ring-[var(--border-focus)]'
                }`}
              >
                <AccountAvatar src={accountAvatarUrl} alt={accountName} size="sm" />
              </button>

              {accountMenuOpen && (
                <div
                  role="dialog"
                  aria-label="Account details"
                  className="absolute right-0 top-[calc(100%+6px)] z-50 w-[248px] rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] p-1 shadow-popover"
                >
                  <div className="flex items-center gap-2.5 rounded-md px-2 py-2">
                    <AccountAvatar src={accountAvatarUrl} alt={accountName} size="md" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-medium tracking-[-0.01em] text-[var(--fg-primary)]">
                        {accountName}
                      </div>
                      {accountEmail && (
                        <div className="truncate text-[11.5px] text-[var(--fg-muted)]">
                          {accountEmail}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="my-1 border-t border-[var(--border)]" />
                  <div className="px-2 py-1 text-[10.5px] font-medium text-[var(--fg-muted)]">
                    Account
                  </div>

                  <div className="space-y-0.5">
                    {accountEmail && (
                      <div className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5">
                        <div className="min-w-0 flex-1">
                          <div className="text-[10.5px] text-[var(--fg-muted)]">Email</div>
                          <div className="truncate text-[12px] text-[var(--fg-primary)]">
                            {accountEmail}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(accountEmail);
                              setCopiedEmail(true);
                              onNotify('Email copied');
                              window.setTimeout(() => setCopiedEmail(false), 1600);
                            } catch {
                              onNotify('Could not copy email');
                            }
                          }}
                          aria-label="Copy email address"
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
                        >
                          {copiedEmail ? (
                            <Check className="h-3.5 w-3.5 text-[var(--fg-primary)]" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    )}

                    {accountRole && (
                      <div className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5">
                        <span className="text-[11.5px] text-[var(--fg-muted)]">Role</span>
                        <span className="text-[12px] font-medium capitalize text-[var(--fg-primary)]">
                          {accountRole}
                        </span>
                      </div>
                    )}

                    {accountTitle && (
                      <div className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5">
                        <span className="text-[11.5px] text-[var(--fg-muted)]">Title</span>
                        <span className="truncate text-[12px] text-[var(--fg-primary)]">
                          {accountTitle}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Contextual Bulk Action Bar OR Folder Controls */}
          {folder !== 'drafts' && (
            <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--bg-surface)] px-3">
              {selectedThreadsList.length > 0 ? (
                <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={toggleCheckAll}
                      aria-label={allVisibleChecked ? 'Deselect all' : 'Select all'}
                      className="flex h-6 w-6 items-center justify-center rounded text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]"
                    >
                      <CheckSquare className="h-4 w-4" />
                    </button>
                    <span className="font-mono text-[11.5px] font-medium text-[var(--fg-primary)] tabular-nums">
                      {selectedThreadsList.length} selected
                    </span>
                  </div>

                  <div className="flex items-center gap-0.5">
                    {folder === 'trash' ? (
                      <>
                        <IconButton
                          label="Restore selected"
                          size="xs"
                          onClick={() => {
                            restoreIds(bulkIds);
                            setCheckedKeys(new Set());
                          }}
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                        </IconButton>
                        <IconButton
                          label="Delete forever"
                          variant="danger"
                          size="xs"
                          onClick={() => deleteForeverThreads(selectedThreadsList)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </IconButton>
                      </>
                    ) : (
                      <>
                        <IconButton
                          label="Mark as read"
                          size="xs"
                          onClick={() => {
                            setMessagesRead(bulkIds, true);
                            setCheckedKeys(new Set());
                          }}
                        >
                          <MailOpen className="h-3.5 w-3.5" />
                        </IconButton>
                        <IconButton
                          label="Mark as unread"
                          size="xs"
                          onClick={() => {
                            setMessagesRead(bulkIds, false);
                            setCheckedKeys(new Set());
                          }}
                        >
                          <Mail className="h-3.5 w-3.5" />
                        </IconButton>
                        <IconButton
                          label="Toggle star"
                          size="xs"
                          onClick={() => {
                            toggleStarIds(bulkIds);
                            setCheckedKeys(new Set());
                          }}
                        >
                          <Star className="h-3.5 w-3.5" />
                        </IconButton>
                        <IconButton
                          label="Move to Trash"
                          variant="danger"
                          size="xs"
                          onClick={() => {
                            moveIdsToTrash(
                              bulkIds,
                              `Moved ${selectedThreadsList.length} ${
                                selectedThreadsList.length === 1 ? 'conversation' : 'conversations'
                              } to Trash`
                            );
                            if (selectedThreadKey && checkedKeys.has(selectedThreadKey)) {
                              setSelectedThreadKey(null);
                            }
                            setCheckedKeys(new Set());
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </IconButton>
                      </>
                    )}
                    <IconButton
                      label="Clear selection"
                      size="xs"
                      onClick={() => setCheckedKeys(new Set())}
                    >
                      <X className="h-3.5 w-3.5" />
                    </IconButton>
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex min-w-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={toggleCheckAll}
                      disabled={visibleThreads.length === 0}
                      aria-label="Select all conversations"
                      className="flex h-6 w-6 items-center justify-center rounded text-[var(--fg-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] disabled:opacity-40"
                    >
                      <Square className="h-3.5 w-3.5" />
                    </button>
                    <div className="flex items-center gap-1 rounded-md bg-[var(--bg-subtle)] p-0.5">
                      {(['all', 'unread', 'starred'] as const).map((f) => (
                        <button
                          key={f}
                          type="button"
                          onClick={() => setQuickFilter(f)}
                          className={`rounded px-2 py-0.5 text-[11px] font-medium capitalize transition-colors ${
                            quickFilter === f
                              ? 'bg-[var(--bg-surface)] text-[var(--fg-primary)] shadow-sm'
                              : 'text-[var(--fg-muted)] hover:text-[var(--fg-primary)]'
                          }`}
                        >
                          {f}
                        </button>
                      ))}
                    </div>
                  </div>
                  {folder === 'trash' && counts.trash > 0 ? (
                    <button
                      type="button"
                      onClick={emptyTrash}
                      className="text-[11px] font-medium text-[var(--danger)] hover:underline whitespace-nowrap"
                    >
                      Empty trash
                    </button>
                  ) : (
                    <span className="font-mono text-[11px] text-[var(--fg-muted)] tabular-nums">
                      {visibleThreads.length}
                    </span>
                  )}
                </>
              )}
            </div>
          )}

          {/* Error / Notice Banners */}
          {!canFetchRemote && (
            <div className="flex items-start gap-2 border-b border-[var(--border)] bg-[var(--bg-subtle)] px-4 py-2 text-[11.5px] leading-relaxed text-[var(--fg-secondary)]">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
              <span>
                You&apos;re signed in without a mail server session. Sign in with email/password or
                OTP to sync Resend history.
              </span>
            </div>
          )}

          {remoteError && (
            <div className="flex items-start justify-between gap-2 border-b border-[var(--border)] bg-[var(--danger-soft)] px-4 py-2 text-[12px] text-[var(--danger)]">
              <div className="flex min-w-0 items-start gap-2">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <div className="min-w-0">
                  <p className="break-words">{remoteError}</p>
                  {restrictedKey && (
                    <p className="mt-0.5 text-[11px] opacity-85">
                      Local workspace sent logs still appear below.
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={handleRefreshAll}
                className="shrink-0 font-medium underline underline-offset-2 hover:opacity-80"
              >
                Retry
              </button>
            </div>
          )}

          {/* Drafts List View */}
          {folder === 'drafts' ? (
            <div className="min-h-0 flex-1 overflow-y-auto divide-y divide-[var(--border)]">
              {visibleDrafts.length === 0 ? (
                <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
                  <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--bg-subtle)] text-[var(--fg-muted)]">
                    <FileEdit className="h-4 w-4" />
                  </div>
                  <p className="text-[13px] font-medium text-[var(--fg-primary)]">No drafts saved</p>
                  <p className="mt-1 max-w-[220px] text-[12px] leading-relaxed text-[var(--fg-muted)]">
                    Unsent messages are automatically saved here as you write.
                  </p>
                </div>
              ) : (
                visibleDrafts.map((d) => (
                  <div
                    key={d.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => openExistingDraft(d)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        openExistingDraft(d);
                      }
                    }}
                    className="group flex cursor-pointer items-start justify-between gap-3 px-4 py-3.5 transition-colors hover:bg-[var(--bg-hover)]"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-[12.5px] font-medium text-[var(--danger)]">
                          Draft
                          {d.to.length > 0 && (
                            <span className="ml-1.5 font-normal text-[var(--fg-secondary)]">
                              to {d.to.join(', ')}
                            </span>
                          )}
                        </span>
                        <span className="shrink-0 font-mono text-[11px] text-[var(--fg-muted)] tabular-nums">
                          {formatListTime(d.updatedAt)}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate text-[12.5px] font-medium text-[var(--fg-primary)]">
                        {d.subject.trim() || '(No subject)'}
                      </div>
                      <div className="mt-0.5 truncate text-[12px] text-[var(--fg-muted)]">
                        {buildSnippet(d.body) || 'Empty draft'}
                      </div>
                    </div>
                    <IconButton
                      label="Discard draft"
                      variant="danger"
                      size="xs"
                      className="opacity-0 group-hover:opacity-100"
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteDraftById(d.id);
                        onNotify('Draft discarded.');
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </IconButton>
                  </div>
                ))
              )}
            </div>
          ) : (
            /* Threaded Conversation List */
            <div className="min-h-0 flex-1 overflow-y-auto divide-y divide-[var(--border)]">
              {loadingMessages && visibleThreads.length === 0 ? (
                <div className="divide-y divide-[var(--border)]" aria-busy="true">
                  {Array.from({ length: 6 }, (_, idx) => (
                    <div key={idx} className="flex items-start gap-3 px-4 py-3.5">
                      <div className="mt-0.5 h-4 w-4 shrink-0 animate-pulse rounded bg-[var(--bg-subtle)]" />
                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="flex items-center justify-between gap-4">
                          <div className="h-3 w-32 animate-pulse rounded bg-[var(--bg-subtle)]" />
                          <div className="h-2.5 w-10 animate-pulse rounded bg-[var(--bg-subtle)]" />
                        </div>
                        <div className="h-3 w-3/4 animate-pulse rounded bg-[var(--bg-subtle)]" />
                        <div className="h-2.5 w-full animate-pulse rounded bg-[var(--bg-subtle)]" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : visibleThreads.length === 0 ? (
                <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
                  <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--bg-subtle)] text-[var(--fg-muted)]">
                    {folder === 'inbox' ? (
                      <Inbox className="h-4 w-4" />
                    ) : folder === 'starred' ? (
                      <Star className="h-4 w-4" />
                    ) : folder === 'trash' ? (
                      <Trash2 className="h-4 w-4" />
                    ) : (
                      <Mail className="h-4 w-4" />
                    )}
                  </div>
                  <p className="text-[13px] font-medium text-[var(--fg-primary)]">
                    {search
                      ? 'No matching conversations'
                      : quickFilter !== 'all'
                        ? `No ${quickFilter} conversations`
                        : folder === 'inbox'
                          ? 'Your inbox is clear'
                          : folder === 'starred'
                            ? 'No starred messages'
                            : folder === 'trash'
                              ? 'Trash is empty'
                              : 'No messages yet'}
                  </p>
                  <p className="mt-1 max-w-[230px] text-[12px] leading-relaxed text-[var(--fg-muted)]">
                    {search || quickFilter !== 'all'
                      ? 'Try clearing your search or filter.'
                      : folder === 'inbox'
                        ? receivedSupported
                          ? 'New incoming messages will appear here.'
                          : 'Enable Resend Receiving to receive replies directly here.'
                        : folder === 'starred'
                          ? 'Star important emails to find them quickly.'
                          : folder === 'trash'
                            ? 'Deleted messages stay here until you empty trash.'
                            : 'Start a conversation by composing a message.'}
                  </p>
                  {search || quickFilter !== 'all' ? (
                    <Button
                      variant="secondary"
                      size="xs"
                      className="mt-4"
                      onClick={() => {
                        setSearch('');
                        setQuickFilter('all');
                      }}
                    >
                      Clear filters
                    </Button>
                  ) : (
                    folder !== 'trash' &&
                    folder !== 'inbox' &&
                    folder !== 'starred' && (
                      <Button
                        variant="secondary"
                        size="xs"
                        leftIcon={<PenSquare className="h-3.5 w-3.5" />}
                        onClick={openFreshCompose}
                        className="mt-4"
                      >
                        Compose
                      </Button>
                    )
                  )}
                </div>
              ) : (
                visibleThreads.map((thread) => {
                  const isSelected = thread.key === selectedThreadKey;
                  const isChecked = checkedKeys.has(thread.key);
                  const latest = thread.latest;
                  const threadIds = thread.messages.map((m) => m.id);
                  const primaryName =
                    latest.direction === 'received'
                      ? extractDisplayName(latest.from)
                      : latest.to.length > 0
                        ? extractDisplayName(latest.to[0]) +
                          (latest.to.length > 1 ? ` +${latest.to.length - 1}` : '')
                        : 'Unknown recipient';

                  return (
                    <div
                      key={thread.key}
                      role="button"
                      tabIndex={0}
                      onClick={() => openThread(thread)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          openThread(thread);
                        }
                      }}
                      className={`group flex w-full cursor-pointer items-start gap-2.5 px-3 py-3 text-left transition-colors duration-150 ${
                        isSelected
                          ? 'bg-[var(--bg-active)]'
                          : isChecked
                            ? 'bg-[var(--bg-subtle)]'
                            : 'hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      {/* Checkbox + Star */}
                      <div className="mt-0.5 flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          aria-label={isChecked ? 'Deselect conversation' : 'Select conversation'}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleCheckOne(thread.key);
                          }}
                          className={`flex h-5 w-5 items-center justify-center rounded ${
                            isChecked
                              ? 'text-[var(--fg-primary)]'
                              : 'text-[var(--fg-muted)] opacity-50 hover:opacity-100'
                          }`}
                        >
                          {isChecked ? (
                            <CheckSquare className="h-3.5 w-3.5" />
                          ) : (
                            <Square className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          aria-label={thread.hasStarred ? 'Unstar' : 'Star'}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleStarIds(threadIds, !thread.hasStarred);
                          }}
                          className={`flex h-5 w-5 items-center justify-center rounded transition-colors ${
                            thread.hasStarred
                              ? 'text-[var(--warning)]'
                              : 'text-[var(--fg-muted)] opacity-45 hover:opacity-100'
                          }`}
                        >
                          <Star
                            className="h-3.5 w-3.5"
                            fill={thread.hasStarred ? 'currentColor' : 'none'}
                          />
                        </button>
                      </div>

                      {/* Text Content */}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <span
                            className={`truncate text-[13px] ${
                              thread.hasUnread
                                ? 'font-semibold text-[var(--fg-primary)]'
                                : 'font-medium text-[var(--fg-primary)]'
                            }`}
                          >
                            {latest.direction === 'sent' && (
                              <span className="mr-1 font-normal text-[var(--fg-muted)]">To</span>
                            )}
                            {primaryName}
                            {thread.messages.length > 1 && (
                              <span className="ml-1.5 font-mono text-[11px] font-normal text-[var(--fg-muted)] tabular-nums">
                                {thread.messages.length}
                              </span>
                            )}
                          </span>
                          <span
                            className={`shrink-0 font-mono text-[11px] tabular-nums ${
                              thread.hasUnread
                                ? 'font-semibold text-[var(--fg-primary)]'
                                : 'text-[var(--fg-muted)]'
                            }`}
                          >
                            {formatListTime(latest.createdAt)}
                          </span>
                        </div>

                        <div className="mt-0.5 flex items-center gap-2">
                          <span
                            className={`min-w-0 flex-1 truncate text-[12.5px] ${
                              thread.hasUnread
                                ? 'font-semibold text-[var(--fg-primary)]'
                                : 'text-[var(--fg-secondary)]'
                            }`}
                          >
                            {thread.subject}
                          </span>
                          {thread.hasFailed && (
                            <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-[var(--danger)]">
                              <AlertCircle className="h-3 w-3" />
                              Failed
                            </span>
                          )}
                        </div>

                        <div className="mt-0.5 flex items-center justify-between gap-2">
                          <span className="min-w-0 flex-1 truncate text-[12px] text-[var(--fg-muted)]">
                            {latest.snippet ||
                              (latest.source === 'remote' ? 'Open to load message' : 'No preview')}
                          </span>

                          {/* Hover Quick Actions */}
                          <div className="hidden shrink-0 items-center gap-0.5 group-hover:flex">
                            {folder === 'trash' ? (
                              <button
                                type="button"
                                aria-label="Restore"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  restoreIds(threadIds);
                                }}
                                className="flex h-6 w-6 items-center justify-center rounded text-[var(--fg-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--fg-primary)]"
                              >
                                <RotateCcw className="h-3 w-3" />
                              </button>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  aria-label={thread.hasUnread ? 'Mark read' : 'Mark unread'}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setMessagesRead(threadIds, thread.hasUnread);
                                  }}
                                  className="flex h-6 w-6 items-center justify-center rounded text-[var(--fg-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--fg-primary)]"
                                >
                                  {thread.hasUnread ? (
                                    <MailOpen className="h-3 w-3" />
                                  ) : (
                                    <Mail className="h-3 w-3" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  aria-label="Reply"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openThread(thread);
                                    startInlineAction('reply', latest);
                                  }}
                                  className="flex h-6 w-6 items-center justify-center rounded text-[var(--fg-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--fg-primary)]"
                                >
                                  <Reply className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  aria-label="Move to Trash"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    moveIdsToTrash(threadIds, 'Moved conversation to Trash');
                                    if (selectedThreadKey === thread.key) {
                                      setSelectedThreadKey(null);
                                    }
                                  }}
                                  className="flex h-6 w-6 items-center justify-center rounded text-[var(--fg-muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </section>

        {/* Thread Reading Pane */}
        <section
          aria-label="Conversation view"
          className={`min-w-0 flex-1 flex-col bg-[var(--bg-canvas)] ${
            activeThread && folder !== 'drafts' ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {!activeThread || folder === 'drafts' ? (
            <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
              <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--bg-surface)] text-[var(--fg-muted)]">
                {folder === 'drafts' ? (
                  <FileEdit className="h-5 w-5" />
                ) : (
                  <Mail className="h-5 w-5" />
                )}
              </div>
              <p className="text-[14px] font-medium text-[var(--fg-primary)]">
                {folder === 'drafts' ? 'Select a draft to continue editing' : 'No conversation selected'}
              </p>
              <p className="mt-1 max-w-xs text-[12.5px] leading-relaxed text-[var(--fg-muted)]">
                {folder === 'drafts'
                  ? 'Drafts auto-save as you type and stay ready until you send or discard them.'
                  : 'Pick a thread from the list, or start a new email.'}
              </p>
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<PenSquare className="h-3.5 w-3.5" />}
                onClick={openFreshCompose}
                className="mt-4"
              >
                Compose email
              </Button>
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col">
              {/* Reading Pane Toolbar */}
              <div className="flex h-13 shrink-0 items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--bg-surface)] px-4 sm:px-6">
                <div className="flex items-center gap-1">
                  <IconButton
                    label="Back to list"
                    size="md"
                    className="lg:hidden"
                    onClick={() => setSelectedThreadKey(null)}
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </IconButton>

                  {folder === 'trash' ? (
                    <>
                      <Button
                        variant="ghost"
                        size="xs"
                        leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
                        onClick={() => {
                          restoreIds(activeThread.messages.map((m) => m.id));
                          setSelectedThreadKey(null);
                        }}
                      >
                        Restore
                      </Button>
                      <Button
                        variant="ghost"
                        size="xs"
                        className="text-[var(--danger)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                        leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                        onClick={() => deleteForeverThreads([activeThread])}
                      >
                        Delete forever
                      </Button>
                    </>
                  ) : (
                    <>
                      <IconButton
                        label="Mark unread"
                        size="md"
                        onClick={() => {
                          setMessagesRead(
                            activeThread.messages.map((m) => m.id),
                            false
                          );
                          setSelectedThreadKey(null);
                        }}
                      >
                        <Mail className="h-4 w-4" />
                      </IconButton>
                      <IconButton
                        label={activeThread.hasStarred ? 'Unstar' : 'Star'}
                        size="md"
                        className={activeThread.hasStarred ? 'text-[var(--warning)]' : ''}
                        onClick={() =>
                          toggleStarIds(
                            activeThread.messages.map((m) => m.id),
                            !activeThread.hasStarred
                          )
                        }
                      >
                        <Star
                          className="h-4 w-4"
                          fill={activeThread.hasStarred ? 'currentColor' : 'none'}
                        />
                      </IconButton>
                      <IconButton
                        label="Reply"
                        size="md"
                        onClick={() => startInlineAction('reply', activeThread.latest)}
                      >
                        <Reply className="h-4 w-4" />
                      </IconButton>
                      <IconButton
                        label="Forward"
                        size="md"
                        onClick={() => startInlineAction('forward', activeThread.latest)}
                      >
                        <Forward className="h-4 w-4" />
                      </IconButton>
                      <IconButton
                        label="Move to Trash"
                        variant="danger"
                        size="md"
                        onClick={() => {
                          moveIdsToTrash(
                            activeThread.messages.map((m) => m.id),
                            'Moved conversation to Trash'
                          );
                          setSelectedThreadKey(null);
                        }}
                      >
                        <Trash2 className="h-4 w-4" />
                      </IconButton>
                    </>
                  )}
                </div>

                {activeThread.messages.length > 1 && (
                  <Button
                    variant="ghost"
                    size="xs"
                    leftIcon={<ChevronsDownUp className="h-3.5 w-3.5" />}
                    onClick={() => {
                      if (expandedMsgIds.size === activeThread.messages.length) {
                        setExpandedMsgIds(new Set([activeThread.latest.id]));
                      } else {
                        setExpandedMsgIds(new Set(activeThread.messages.map((m) => m.id)));
                      }
                    }}
                  >
                    {expandedMsgIds.size === activeThread.messages.length
                      ? 'Collapse all'
                      : 'Expand all'}
                  </Button>
                )}
              </div>

              {/* Scrollable Thread Canvas */}
              <div className="min-h-0 flex-1 overflow-y-auto px-5 py-6 sm:px-9 sm:py-8">
                <div className="mx-auto max-w-[760px]">
                  <div className="mb-6">
                    <h1 className="font-display text-[21px] font-semibold leading-snug tracking-tight text-[var(--fg-primary)]">
                      {activeThread.subject}
                    </h1>
                    <div className="mt-1 flex items-center gap-2 text-[12px] text-[var(--fg-muted)]">
                      <span className="tabular-nums">
                        {activeThread.messages.length}{' '}
                        {activeThread.messages.length === 1 ? 'message' : 'messages'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{activeFolderLabel}</span>
                      {activeThread.hasFailed && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 font-medium text-[var(--danger)]">
                            <AlertCircle className="h-3 w-3" />
                            Delivery issue
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Chronological Thread Cards */}
                  <div className="space-y-3">
                    {activeThread.messages.map((msg, index) => {
                      const isLatest = index === activeThread.messages.length - 1;
                      const isExpanded = expandedMsgIds.has(msg.id) || activeThread.messages.length === 1;
                      const bodyParts = splitQuotedBody(msg.body);
                      const quotedVisible = shownQuotedIds.has(msg.id);
                      const isLoadingBody = loadingDetailIds.has(msg.id);
                      const detailsOpen = detailsOpenId === msg.id;
                      const hasMultipleParties = msg.to.length + msg.cc.length > 1;

                      if (!isExpanded) {
                        return (
                          <button
                            key={msg.id}
                            type="button"
                            onClick={() =>
                              setExpandedMsgIds((prev) => new Set([...prev, msg.id]))
                            }
                            className="flex w-full items-center gap-3 rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] px-4 py-3 text-left transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]"
                          >
                            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--bg-subtle)] text-[11px] font-semibold text-[var(--fg-secondary)]">
                              {getInitials(msg.from)}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-baseline justify-between gap-3">
                                <span className="truncate text-[13px] font-medium text-[var(--fg-primary)]">
                                  {extractDisplayName(msg.from)}
                                </span>
                                <span className="shrink-0 font-mono text-[11px] text-[var(--fg-muted)] tabular-nums">
                                  {formatListTime(msg.createdAt)}
                                </span>
                              </div>
                              <div className="mt-0.5 truncate text-[12px] text-[var(--fg-muted)]">
                                {msg.snippet || 'No preview available'}
                              </div>
                            </div>
                          </button>
                        );
                      }

                      return (
                        <article
                          key={msg.id}
                          className="rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] px-5 py-5"
                        >
                          {/* Message Header */}
                          <div className="flex items-start gap-3">
                            <div
                              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold ${
                                msg.status === 'failed'
                                  ? 'bg-[var(--danger-soft)] text-[var(--danger)]'
                                  : 'bg-[var(--bg-subtle)] text-[var(--fg-primary)]'
                              }`}
                            >
                              {getInitials(msg.from)}
                            </div>

                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-baseline gap-x-2">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (activeThread.messages.length > 1) {
                                          setExpandedMsgIds((prev) => {
                                            const next = new Set(prev);
                                            next.delete(msg.id);
                                            return next;
                                          });
                                        }
                                      }}
                                      className="truncate text-[13.5px] font-semibold text-[var(--fg-primary)] hover:underline"
                                    >
                                      {extractDisplayName(msg.from)}
                                    </button>
                                    <span className="truncate text-[12px] text-[var(--fg-muted)]">
                                      {extractBareAddress(msg.from)}
                                    </span>
                                  </div>

                                  <div className="relative mt-0.5 flex items-center gap-1 text-[12px] text-[var(--fg-muted)]">
                                    <span className="truncate">
                                      to{' '}
                                      {msg.to
                                        .map((addr) => extractDisplayName(addr))
                                        .join(', ') || '—'}
                                    </span>
                                    <button
                                      type="button"
                                      aria-label="Show recipient details"
                                      onClick={() =>
                                        setDetailsOpenId(detailsOpen ? null : msg.id)
                                      }
                                      className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
                                    >
                                      {detailsOpen ? (
                                        <ChevronUp className="h-3.5 w-3.5" />
                                      ) : (
                                        <ChevronDown className="h-3.5 w-3.5" />
                                      )}
                                    </button>

                                    {detailsOpen && (
                                      <div className="absolute left-0 top-full z-20 mt-1.5 w-[320px] max-w-[80vw] rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] p-3 text-[12px] shadow-popover">
                                        <dl className="space-y-1.5">
                                          <div className="flex gap-2">
                                            <dt className="w-16 shrink-0 text-[var(--fg-muted)]">From</dt>
                                            <dd className="min-w-0 break-all text-[var(--fg-primary)]">{msg.from}</dd>
                                          </div>
                                          <div className="flex gap-2">
                                            <dt className="w-16 shrink-0 text-[var(--fg-muted)]">To</dt>
                                            <dd className="min-w-0 break-all text-[var(--fg-primary)]">{msg.to.join(', ') || '—'}</dd>
                                          </div>
                                          {msg.cc.length > 0 && (
                                            <div className="flex gap-2">
                                              <dt className="w-16 shrink-0 text-[var(--fg-muted)]">Cc</dt>
                                              <dd className="min-w-0 break-all text-[var(--fg-primary)]">{msg.cc.join(', ')}</dd>
                                            </div>
                                          )}
                                          {msg.bcc.length > 0 && (
                                            <div className="flex gap-2">
                                              <dt className="w-16 shrink-0 text-[var(--fg-muted)]">Bcc</dt>
                                              <dd className="min-w-0 break-all text-[var(--fg-primary)]">{msg.bcc.join(', ')}</dd>
                                            </div>
                                          )}
                                          {msg.replyTo.length > 0 && (
                                            <div className="flex gap-2">
                                              <dt className="w-16 shrink-0 text-[var(--fg-muted)]">Reply-To</dt>
                                              <dd className="min-w-0 break-all text-[var(--fg-primary)]">{msg.replyTo.join(', ')}</dd>
                                            </div>
                                          )}
                                          <div className="flex gap-2">
                                            <dt className="w-16 shrink-0 text-[var(--fg-muted)]">Date</dt>
                                            <dd className="text-[var(--fg-primary)]">{formatFullTime(msg.createdAt)}</dd>
                                          </div>
                                          <div className="flex gap-2">
                                            <dt className="w-16 shrink-0 text-[var(--fg-muted)]">Status</dt>
                                            <dd className="capitalize text-[var(--fg-primary)]">
                                              {msg.status === 'failed'
                                                ? 'Failed'
                                                : msg.lastEvent || msg.direction}
                                            </dd>
                                          </div>
                                        </dl>
                                      </div>
                                    )}
                                  </div>
                                </div>

                                <div className="flex shrink-0 items-center gap-1">
                                  <span className="mr-1 font-mono text-[11px] text-[var(--fg-muted)] tabular-nums">
                                    {formatFullTime(msg.createdAt)}
                                  </span>
                                  <IconButton
                                    label={starredSet.has(msg.id) ? 'Unstar' : 'Star'}
                                    size="xs"
                                    className={starredSet.has(msg.id) ? 'text-[var(--warning)]' : ''}
                                    onClick={() => toggleStarIds([msg.id])}
                                  >
                                    <Star
                                      className="h-3.5 w-3.5"
                                      fill={starredSet.has(msg.id) ? 'currentColor' : 'none'}
                                    />
                                  </IconButton>
                                  <IconButton
                                    label="Copy sender address"
                                    size="xs"
                                    onClick={() => {
                                      const addr = extractBareAddress(
                                        msg.direction === 'received'
                                          ? msg.replyTo[0] || msg.from
                                          : msg.to[0] || msg.from
                                      );
                                      void navigator.clipboard
                                        .writeText(addr)
                                        .then(() => onNotify(`Copied ${addr}`))
                                        .catch(() => onNotify('Could not copy address.'));
                                    }}
                                  >
                                    <Copy className="h-3.5 w-3.5" />
                                  </IconButton>
                                  {folder !== 'trash' && (
                                    <IconButton
                                      label="Reply"
                                      size="xs"
                                      onClick={() => startInlineAction('reply', msg)}
                                    >
                                      <Reply className="h-3.5 w-3.5" />
                                    </IconButton>
                                  )}
                                </div>
                              </div>
                            </div>
                          </div>

                          {/* Failure Banner with working Retry */}
                          {msg.status === 'failed' && (
                            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--danger-border)] bg-[var(--danger-soft)] px-3.5 py-2.5 text-[12px] text-[var(--danger)]">
                              <span className="flex min-w-0 items-center gap-2">
                                <AlertCircle className="h-4 w-4 shrink-0" />
                                <span className="break-words">
                                  {msg.error || 'Delivery failed.'}
                                </span>
                              </span>
                              <Button
                                variant="secondary"
                                size="xs"
                                onClick={() => retryFailedMessage(msg)}
                              >
                                Retry send
                              </Button>
                            </div>
                          )}

                          {/* Body */}
                          <div className="mt-5">
                            {isLoadingBody ? (
                              <div className="space-y-2.5 py-1" aria-busy="true">
                                <div className="h-3.5 w-full animate-pulse rounded bg-[var(--bg-subtle)]" />
                                <div className="h-3.5 w-5/6 animate-pulse rounded bg-[var(--bg-subtle)]" />
                                <div className="h-3.5 w-2/3 animate-pulse rounded bg-[var(--bg-subtle)]" />
                              </div>
                            ) : msg.body ? (
                              <>
                                <div className="max-w-[68ch] whitespace-pre-wrap break-words text-[13.5px] leading-[1.68] text-[var(--fg-primary)]">
                                  {bodyParts.main}
                                </div>
                                {bodyParts.quoted && (
                                  <div className="mt-4">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setShownQuotedIds((prev) => {
                                          const next = new Set(prev);
                                          if (next.has(msg.id)) next.delete(msg.id);
                                          else next.add(msg.id);
                                          return next;
                                        })
                                      }
                                      className="inline-flex h-5 items-center rounded border border-[var(--border)] bg-[var(--bg-subtle)] px-2 text-[11px] font-medium text-[var(--fg-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
                                    >
                                      {quotedVisible ? 'Hide quoted text' : '•••'}
                                    </button>
                                    {quotedVisible && (
                                      <div className="mt-2.5 max-w-[68ch] whitespace-pre-wrap break-words border-t border-[var(--border)] pt-2.5 text-[12.5px] leading-relaxed text-[var(--fg-muted)]">
                                        {bodyParts.quoted}
                                      </div>
                                    )}
                                  </div>
                                )}
                              </>
                            ) : (
                              <p className="text-[13px] text-[var(--fg-muted)]">
                                No message body available for this record.
                              </p>
                            )}
                          </div>

                          {/* Footer Actions on latest message */}
                          {isLatest && folder !== 'trash' && !inlineMode && (
                            <div className="mt-6 flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-4">
                              <Button
                                variant="secondary"
                                size="sm"
                                leftIcon={<Reply className="h-3.5 w-3.5" />}
                                onClick={() => startInlineAction('reply', msg)}
                              >
                                Reply
                              </Button>
                              {hasMultipleParties && (
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  leftIcon={<ReplyAll className="h-3.5 w-3.5" />}
                                  onClick={() => startInlineAction('reply-all', msg)}
                                >
                                  Reply all
                                </Button>
                              )}
                              <Button
                                variant="ghost"
                                size="sm"
                                leftIcon={<Forward className="h-3.5 w-3.5" />}
                                onClick={() => startInlineAction('forward', msg)}
                              >
                                Forward
                              </Button>
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>

                  {/* Inline Reply / Reply-All / Forward Composer */}
                  {inlineMode && folder !== 'trash' && (
                    <div className="mt-4 overflow-hidden rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)]">
                      <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--bg-subtle)] px-4 py-2 text-[12px] font-medium text-[var(--fg-primary)]">
                        <span>
                          {inlineMode === 'forward'
                            ? 'Forward message'
                            : inlineMode === 'reply-all'
                              ? 'Reply all'
                              : 'Reply'}
                        </span>
                        <div className="flex items-center gap-1">
                          <IconButton
                            label="Pop out to floating composer"
                            size="xs"
                            onClick={() => {
                              const prefix = inlineMode === 'forward' ? 'Fwd: ' : 'Re: ';
                              setActiveDraft({
                                id: makeDraftId(),
                                to: inlineTo,
                                cc: inlineCc,
                                bcc: [],
                                replyTo: store.workspace.emailReplyTo || '',
                                subject: `${prefix}${activeThread.subject}`,
                                body: inlineBody,
                                updatedAt: new Date().toISOString(),
                              });
                              setInlineMode(null);
                              setInlineBody('');
                              setComposeMinimized(false);
                            }}
                          >
                            <Maximize2 className="h-3 w-3" />
                          </IconButton>
                          <IconButton
                            label="Cancel"
                            size="xs"
                            onClick={() => {
                              setInlineMode(null);
                              setInlineError('');
                            }}
                          >
                            <X className="h-3.5 w-3.5" />
                          </IconButton>
                        </div>
                      </div>

                      <RecipientChipInput
                        id="inline-to"
                        label="To"
                        values={inlineTo}
                        draftText={inlineToDraft}
                        members={store.members}
                        disabled={sendingInline}
                        placeholder="Add recipient"
                        onDraftChange={setInlineToDraft}
                        onValuesChange={setInlineTo}
                        trailing={
                          !inlineShowCc ? (
                            <button
                              type="button"
                              onClick={() => setInlineShowCc(true)}
                              className="mt-1 text-[11.5px] text-[var(--fg-muted)] hover:text-[var(--fg-primary)]"
                            >
                              Cc
                            </button>
                          ) : undefined
                        }
                      />

                      {inlineShowCc && (
                        <RecipientChipInput
                          id="inline-cc"
                          label="Cc"
                          values={inlineCc}
                          draftText={inlineCcDraft}
                          members={store.members}
                          disabled={sendingInline}
                          placeholder="Add CC"
                          onDraftChange={setInlineCcDraft}
                          onValuesChange={setInlineCc}
                        />
                      )}

                      <textarea
                        ref={inlineBodyRef}
                        rows={5}
                        disabled={sendingInline}
                        value={inlineBody}
                        onChange={(e) => {
                          setInlineBody(e.target.value);
                          if (inlineError) setInlineError('');
                        }}
                        onKeyDown={(e) => {
                          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                            e.preventDefault();
                            void handleInlineSend();
                          }
                        }}
                        placeholder="Write your reply…"
                        className="w-full resize-y bg-transparent px-4 py-3 text-[13.5px] leading-relaxed text-[var(--fg-primary)] placeholder:text-[var(--fg-placeholder)] focus:outline-none"
                      />

                      {inlineError && (
                        <div className="flex items-center gap-2 border-t border-[var(--border)] bg-[var(--danger-soft)] px-4 py-2 text-[12px] text-[var(--danger)]">
                          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                          <span>{inlineError}</span>
                        </div>
                      )}

                      <div className="flex items-center justify-between border-t border-[var(--border)] px-4 py-2.5">
                        <div className="flex items-center gap-2.5">
                          <Button
                            variant="primary"
                            size="sm"
                            leftIcon={
                              sendingInline ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Send className="h-3.5 w-3.5" />
                              )
                            }
                            disabled={sendingInline || (!configured && canFetchRemote)}
                            onClick={() => void handleInlineSend()}
                          >
                            {sendingInline ? 'Sending…' : 'Send'}
                          </Button>
                          {!configured && canFetchRemote && !loadingStatus ? (
                            <span className="text-[11px] text-[var(--fg-muted)]">
                              RESEND_API_KEY missing
                            </span>
                          ) : (
                            <span className="hidden text-[11px] text-[var(--fg-muted)] sm:inline">
                              ⌘↵
                            </span>
                          )}
                        </div>
                        <IconButton
                          label="Discard reply"
                          variant="danger"
                          size="sm"
                          disabled={sendingInline}
                          onClick={() => {
                            setInlineMode(null);
                            setInlineBody('');
                            setInlineError('');
                          }}
                        >
                          <Trash2 className="h-4 w-4" />
                        </IconButton>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Undo Trash Snackbar */}
      {undoState && (
        <div
          role="status"
          className="fixed bottom-5 left-5 z-50 flex items-center gap-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 py-2.5 text-[12.5px] text-[var(--fg-primary)] shadow-popover"
        >
          <span>{undoState.label}</span>
          <button
            type="button"
            onClick={() => {
              const ids = undoState.ids;
              setUndoState(null);
              restoreIds(ids);
            }}
            className="inline-flex items-center gap-1 font-semibold text-[var(--fg-primary)] underline underline-offset-2 hover:opacity-75"
          >
            <Undo2 className="h-3.5 w-3.5" />
            Undo
          </button>
          <button
            type="button"
            aria-label="Dismiss"
            onClick={() => setUndoState(null)}
            className="text-[var(--fg-muted)] hover:text-[var(--fg-primary)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Floating Gmail-style Composer */}
      {activeDraft && (
        <EmailComposer
          draft={activeDraft}
          members={store.members}
          templates={store.workspace.emailTemplates}
          workspaceName={store.workspace.name}
          senderName={(store.workspace.emailSenderName || store.workspace.name).trim()}
          configured={configured}
          canFetchRemote={canFetchRemote}
          loadingStatus={loadingStatus}
          minimized={composeMinimized}
          expanded={composeExpanded}
          sending={sendingCompose}
          error={composeError}
          savedLabel={savedLabel}
          onChange={(next) => {
            setActiveDraft(next);
            if (composeError) setComposeError('');
          }}
          onToggleMinimize={() => setComposeMinimized((prev) => !prev)}
          onToggleExpand={() => {
            setComposeMinimized(false);
            setComposeExpanded((prev) => !prev);
          }}
          onCloseKeepDraft={() => {
            if (activeDraft && !isDraftEmpty(activeDraft)) {
              setMeta((prev) => ({
                ...prev,
                drafts: [activeDraft, ...prev.drafts.filter((d) => d.id !== activeDraft.id)].slice(
                  0,
                  50
                ),
              }));
              onNotify('Saved to Drafts');
            }
            setActiveDraft(null);
            setComposeError('');
            setComposeMinimized(false);
            setComposeExpanded(false);
          }}
          onDiscard={() => {
            deleteDraftById(activeDraft.id);
            onNotify('Draft discarded');
          }}
          onSend={handleComposeSend}
        />
      )}
    </div>
  );
}
