import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronsDownUp,
  Copy,
  FileEdit,
  Forward,
  Inbox,
  Keyboard,
  Loader2,
  Mail,
  MailOpen,
  Maximize2,
  PenSquare,
  Plus,
  Printer,
  RefreshCw,
  Reply,
  ReplyAll,
  RotateCcw,
  Search,
  Send,
  Settings2,
  SlidersHorizontal,
  Square,
  Star,
  Tag,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { apiUrl } from '../lib/api';
import type { EmailLogEntry, PlaneStoreState } from '../types/plane';
import {
  EmailComposer,
  MAX_RECIPIENTS_PER_SEND,
  isValidEmail,
  parseRecipientTokens,
  RecipientChipInput,
  type EmailDraft,
} from './EmailComposer';
import { Button, Dialog, Field, IconButton, Input, SegmentedControl, Textarea } from './ui';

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
  allArchived: boolean;
  hasInbox: boolean;
  hasSent: boolean;
  labels: string[];
}

interface MailLocalMeta {
  readIds: string[];
  starredIds: string[];
  archivedIds: string[];
  trashedIds: string[];
  hiddenIds: string[];
  labels: string[];
  labelMap: Record<string, string[]>;
  drafts: EmailDraft[];
  signature: string;
  density: 'comfortable' | 'compact';
  sortOrder: 'newest' | 'oldest';
  defaultFolder: 'all' | 'inbox';
}

type MailFolder = 'inbox' | 'starred' | 'sent' | 'drafts' | 'archive' | 'all' | 'failed' | 'trash';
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
  onUpdateMailState?: (next: NonNullable<PlaneStoreState['mailState']>) => void;
  onSendEmail: (input: SendEmailInput) => Promise<{ ok: boolean; error?: string }>;
  onDeleteEmailLog?: (id: string) => void;
  onRefreshStatus?: () => void;
  onNotify: (message: string) => void;
}

const DEFAULT_LABELS = ['Important', 'Follow-up'];

const EMPTY_META: MailLocalMeta = {
  readIds: [],
  starredIds: [],
  archivedIds: [],
  trashedIds: [],
  hiddenIds: [],
  labels: DEFAULT_LABELS,
  labelMap: {},
  drafts: [],
  signature: '',
  density: 'comfortable',
  sortOrder: 'newest',
  defaultFolder: 'all',
};

function loadMailMeta(storageKey: string): MailLocalMeta {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return EMPTY_META;
    const parsed = JSON.parse(raw) as Partial<MailLocalMeta>;
    const rawLabelMap =
      parsed.labelMap && typeof parsed.labelMap === 'object' && !Array.isArray(parsed.labelMap)
        ? parsed.labelMap
        : {};
    const safeLabelMap: Record<string, string[]> = {};
    for (const [k, v] of Object.entries(rawLabelMap)) {
      if (Array.isArray(v)) {
        safeLabelMap[k] = v.filter((x): x is string => typeof x === 'string' && x.trim().length > 0);
      }
    }
    return {
      readIds: Array.isArray(parsed.readIds) ? parsed.readIds.filter((x) => typeof x === 'string') : [],
      starredIds: Array.isArray(parsed.starredIds) ? parsed.starredIds.filter((x) => typeof x === 'string') : [],
      archivedIds: Array.isArray(parsed.archivedIds) ? parsed.archivedIds.filter((x) => typeof x === 'string') : [],
      trashedIds: Array.isArray(parsed.trashedIds) ? parsed.trashedIds.filter((x) => typeof x === 'string') : [],
      hiddenIds: Array.isArray(parsed.hiddenIds) ? parsed.hiddenIds.filter((x) => typeof x === 'string') : [],
      labels: Array.isArray(parsed.labels)
        ? parsed.labels.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
        : DEFAULT_LABELS,
      labelMap: safeLabelMap,
      drafts: Array.isArray(parsed.drafts)
        ? parsed.drafts.filter((d): d is EmailDraft => Boolean(d && typeof d.id === 'string'))
        : [],
      signature: typeof parsed.signature === 'string' ? parsed.signature : '',
      density: parsed.density === 'compact' ? 'compact' : 'comfortable',
      sortOrder: parsed.sortOrder === 'oldest' ? 'oldest' : 'newest',
      defaultFolder: parsed.defaultFolder === 'inbox' ? 'inbox' : 'all',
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
  return text.replace(/\s+/g, ' ').trim().slice(0, 140);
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

// Safely linkify plain-text URLs and emails without HTML injection
function renderSafeBodyText(text: string): React.ReactNode {
  const tokenRegex = /(https?:\/\/[^\s<>()]+|[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g;
  const parts = text.split(tokenRegex);
  return parts.map((part, idx) => {
    if (/^https?:\/\//.test(part)) {
      const cleaned = part.replace(/[.,;:!?)]+$/, '');
      const trailing = part.slice(cleaned.length);
      return (
        <React.Fragment key={idx}>
          <a
            href={cleaned}
            target="_blank"
            rel="noopener noreferrer"
            className="underline decoration-[var(--border-strong)] underline-offset-2 hover:text-[var(--fg-primary)] hover:decoration-[var(--fg-primary)]"
          >
            {cleaned}
          </a>
          {trailing}
        </React.Fragment>
      );
    }
    if (/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(part)) {
      return (
        <a
          key={idx}
          href={`mailto:${part}`}
          className="underline decoration-[var(--border-strong)] underline-offset-2 hover:decoration-[var(--fg-primary)]"
        >
          {part}
        </a>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

// Parse lightweight Gmail-style search query operators
function matchesSearchQuery(thread: EmailThread, rawQuery: string): boolean {
  const trimmed = rawQuery.trim();
  if (!trimmed) return true;
  const tokens = trimmed.match(/(?:[^\s"]+|"[^"]*")+/g) ?? [];
  for (const rawTok of tokens) {
    const tok = rawTok.replace(/^"|"$/g, '').toLowerCase();
    const colonIdx = tok.indexOf(':');
    if (colonIdx > 0) {
      const op = tok.slice(0, colonIdx);
      const val = tok.slice(colonIdx + 1);
      if (op === 'from') {
        if (!thread.messages.some((m) => m.from.toLowerCase().includes(val))) return false;
        continue;
      }
      if (op === 'to') {
        if (!thread.messages.some((m) => [...m.to, ...m.cc].some((a) => a.toLowerCase().includes(val)))) {
          return false;
        }
        continue;
      }
      if (op === 'subject') {
        if (!thread.subject.toLowerCase().includes(val)) return false;
        continue;
      }
      if (op === 'label') {
        if (!thread.labels.some((l) => l.toLowerCase().includes(val))) return false;
        continue;
      }
      if (op === 'is') {
        if (val === 'unread' && !thread.hasUnread) return false;
        if (val === 'read' && thread.hasUnread) return false;
        if (val === 'starred' && !thread.hasStarred) return false;
        if (val === 'sent' && !thread.hasSent) return false;
        if (val === 'received' && !thread.hasInbox) return false;
        if (val === 'failed' && !thread.hasFailed) return false;
        continue;
      }
      if (op === 'in') {
        if (val === 'trash' && !thread.allTrashed) return false;
        if (val === 'archive' && !thread.allArchived) return false;
        if (val === 'inbox' && (!thread.hasInbox || thread.allArchived || thread.allTrashed)) return false;
        if (val === 'sent' && (!thread.hasSent || thread.allTrashed)) return false;
        continue;
      }
    }
    const matchedText =
      thread.subject.toLowerCase().includes(tok) ||
      thread.labels.some((l) => l.toLowerCase().includes(tok)) ||
      thread.messages.some(
        (m) =>
          m.from.toLowerCase().includes(tok) ||
          m.to.some((addr) => addr.toLowerCase().includes(tok)) ||
          m.cc.some((addr) => addr.toLowerCase().includes(tok)) ||
          m.snippet.toLowerCase().includes(tok) ||
          m.body.toLowerCase().includes(tok)
      );
    if (!matchedText) return false;
  }
  return true;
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
  onUpdateWorkspace,
  onUpdateMailState,
  onSendEmail,
  onDeleteEmailLog,
  onRefreshStatus,
  onNotify,
}: EmailSettingsTabProps) {
  const storageKey = useMemo(
    () => `tm_mail_meta_${store.workspace.slug || 'default'}`,
    [store.workspace.slug]
  );

  const initialMeta = useMemo<MailLocalMeta>(() => {
    const server = store.mailState;
    if (server) {
      return {
        readIds: server.readIds ?? [],
        starredIds: server.starredIds ?? [],
        archivedIds: server.archivedIds ?? [],
        trashedIds: server.trashedIds ?? [],
        hiddenIds: server.hiddenIds ?? [],
        labels: server.labels?.length ? server.labels : DEFAULT_LABELS,
        labelMap: server.labelMap ?? {},
        drafts: (server.drafts ?? []).map((d) => ({
          id: d.id,
          to: d.to ?? [],
          cc: d.cc ?? [],
          bcc: d.bcc ?? [],
          replyTo: d.replyTo ?? '',
          subject: d.subject ?? '',
          body: d.body ?? '',
          updatedAt: d.updatedAt,
        })),
        signature: server.signature ?? '',
        density: server.density === 'compact' ? 'compact' : 'comfortable',
        sortOrder: 'newest',
        defaultFolder: server.defaultFolder === 'inbox' ? 'inbox' : 'all',
      };
    }
    return loadMailMeta(storageKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);

  const [meta, setMeta] = useState<MailLocalMeta>(initialMeta);
  const [folder, setFolder] = useState<MailFolder>(initialMeta.defaultFolder);
  const [activeLabelFilter, setActiveLabelFilter] = useState<string | null>(null);
  const [quickFilter, setQuickFilter] = useState<QuickFilter>('all');
  const [search, setSearch] = useState('');
  const [searchHelpOpen, setSearchHelpOpen] = useState(false);
  const [selectedThreadKey, setSelectedThreadKey] = useState<string | null>(null);
  const [checkedKeys, setCheckedKeys] = useState<Set<string>>(new Set());
  const [expandedMsgIds, setExpandedMsgIds] = useState<Set<string>>(new Set());
  const [detailsOpenId, setDetailsOpenId] = useState<string | null>(null);
  const [shownQuotedIds, setShownQuotedIds] = useState<Set<string>>(new Set());

  // Label menus & creator
  const [newLabelOpen, setNewLabelOpen] = useState(false);
  const [newLabelDraft, setNewLabelDraft] = useState('');
  const [selectMenuOpen, setSelectMenuOpen] = useState(false);
  const [labelMenuOpen, setLabelMenuOpen] = useState<'toolbar' | 'bulk' | null>(null);

  // Dialogs
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [senderNameDraft, setSenderNameDraft] = useState(store.workspace.emailSenderName || '');
  const [replyToDraft, setReplyToDraft] = useState(store.workspace.emailReplyTo || '');
  const [signatureDraft, setSignatureDraft] = useState(meta.signature);

  // Undo banner
  const [undoState, setUndoState] = useState<{
    label: string;
    ids: string[];
    kind: 'trash' | 'archive';
  } | null>(null);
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

  // Floating Gmail-style composer
  const [activeDraft, setActiveDraft] = useState<EmailDraft | null>(null);
  const [composeMinimized, setComposeMinimized] = useState(false);
  const [composeExpanded, setComposeExpanded] = useState(false);
  const [composeError, setComposeError] = useState('');
  const [sendingCompose, setSendingCompose] = useState(false);
  const [savedLabel, setSavedLabel] = useState('');
  const draftSaveTimerRef = useRef<number | null>(null);

  // Menus & popovers
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [copiedEmail, setCopiedEmail] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const selectMenuRef = useRef<HTMLDivElement>(null);
  const searchHelpRef = useRef<HTMLDivElement>(null);
  const labelMenuRef = useRef<HTMLDivElement>(null);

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
  const configured = Boolean(emailStatus?.configured || remoteConfigured);

  const memberByEmail = useMemo(() => {
    const map = new Map<string, (typeof store.members)[number]>();
    for (const m of store.members) {
      map.set(m.email.trim().toLowerCase(), m);
    }
    return map;
  }, [store.members]);

  const resolveSenderName = useCallback(
    (raw: string) => {
      const bare = extractBareAddress(raw).toLowerCase();
      const member = memberByEmail.get(bare);
      if (member?.name?.trim()) return member.name.trim();
      return extractDisplayName(raw);
    },
    [memberByEmail]
  );

  const resolveSenderInitials = useCallback(
    (raw: string) => {
      const bare = extractBareAddress(raw).toLowerCase();
      const member = memberByEmail.get(bare);
      if (member?.initials?.trim()) return member.initials.trim().toUpperCase();
      if (member?.name?.trim()) return getInitials(member.name.trim());
      return getInitials(raw);
    },
    [memberByEmail]
  );

  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (accountMenuOpen && accountMenuRef.current && !accountMenuRef.current.contains(target)) {
        setAccountMenuOpen(false);
      }
      if (selectMenuOpen && selectMenuRef.current && !selectMenuRef.current.contains(target)) {
        setSelectMenuOpen(false);
      }
      if (searchHelpOpen && searchHelpRef.current && !searchHelpRef.current.contains(target)) {
        setSearchHelpOpen(false);
      }
      if (labelMenuOpen && labelMenuRef.current && !labelMenuRef.current.contains(target)) {
        setLabelMenuOpen(null);
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, [accountMenuOpen, selectMenuOpen, searchHelpOpen, labelMenuOpen]);

  // Hydrate once when store.mailState arrives asynchronously after mount
  const hydratedFromServerRef = useRef(Boolean(store.mailState));
  const serverSyncSkipRef = useRef(true);
  useEffect(() => {
    if (hydratedFromServerRef.current || !store.mailState) return;
    hydratedFromServerRef.current = true;
    serverSyncSkipRef.current = true;
    const server = store.mailState;
    setMeta((prev) => ({
      ...prev,
      readIds: server.readIds ?? [],
      starredIds: server.starredIds ?? [],
      archivedIds: server.archivedIds ?? [],
      trashedIds: server.trashedIds ?? [],
      hiddenIds: server.hiddenIds ?? [],
      labels: server.labels?.length ? server.labels : DEFAULT_LABELS,
      labelMap: server.labelMap ?? {},
      drafts: (server.drafts ?? []).map((d) => ({
        id: d.id,
        to: d.to ?? [],
        cc: d.cc ?? [],
        bcc: d.bcc ?? [],
        replyTo: d.replyTo ?? '',
        subject: d.subject ?? '',
        body: d.body ?? '',
        updatedAt: d.updatedAt,
      })),
      signature: server.signature ?? '',
      density: server.density === 'compact' ? 'compact' : 'comfortable',
      defaultFolder: server.defaultFolder === 'inbox' ? 'inbox' : 'all',
    }));
  }, [store.mailState]);

  // Persist mail metadata locally & sync to server workspace store
  useEffect(() => {
    saveMailMeta(storageKey, meta);
    if (serverSyncSkipRef.current) {
      serverSyncSkipRef.current = false;
      return;
    }
    onUpdateMailState?.({
      readIds: meta.readIds,
      starredIds: meta.starredIds,
      archivedIds: meta.archivedIds,
      trashedIds: meta.trashedIds,
      hiddenIds: meta.hiddenIds,
      labels: meta.labels,
      labelMap: meta.labelMap,
      drafts: meta.drafts.map((d) => ({
        id: d.id,
        to: d.to,
        cc: d.cc,
        bcc: d.bcc,
        replyTo: d.replyTo || undefined,
        subject: d.subject,
        body: d.body,
        updatedAt: d.updatedAt,
      })),
      signature: meta.signature,
      density: meta.density,
      defaultFolder: meta.defaultFolder,
    });
  }, [storageKey, meta, onUpdateMailState]);

  const showUndo = useCallback((label: string, ids: string[], kind: 'trash' | 'archive') => {
    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    setUndoState({ label, ids, kind });
    undoTimerRef.current = window.setTimeout(() => setUndoState(null), 5500);
  }, []);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
      if (draftSaveTimerRef.current) window.clearTimeout(draftSaveTimerRef.current);
    };
  }, []);

  const readSet = useMemo(() => new Set(meta.readIds), [meta.readIds]);
  const starredSet = useMemo(() => new Set(meta.starredIds), [meta.starredIds]);
  const archivedSet = useMemo(() => new Set(meta.archivedIds), [meta.archivedIds]);
  const trashedSet = useMemo(() => new Set(meta.trashedIds), [meta.trashedIds]);
  const hiddenSet = useMemo(() => new Set(meta.hiddenIds), [meta.hiddenIds]);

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
      if (data.error) setRemoteError(data.error);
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

  // Open composer when navigating from Team view with initialTo
  useEffect(() => {
    if (!initialTo) return;
    const parsed = Array.from(new Set(parseRecipientTokens(initialTo)));
    setActiveDraft({
      id: makeDraftId(),
      to: parsed.slice(0, MAX_RECIPIENTS_PER_SEND),
      cc: [],
      bcc: [],
      replyTo: store.workspace.emailReplyTo || '',
      subject: '',
      body: meta.signature.trim() ? `\n\n${meta.signature.trim()}` : '',
      updatedAt: new Date().toISOString(),
    });
    setComposeError('');
    setSavedLabel('');
    setComposeMinimized(false);
    onClearInitialTo?.();
  }, [initialTo, onClearInitialTo, store.workspace.emailReplyTo, meta.signature]);

  // Auto-save floating draft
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

  // Merge remote Resend messages & local logs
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

    return Array.from(byId.values())
      .filter((msg) => !hiddenSet.has(msg.id))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [
    store.emailLogs,
    remoteMessages,
    detailCache,
    emailStatus?.fromEmail,
    currentUserEmail,
    onDeleteEmailLog,
    hiddenSet,
  ]);

  // Group into conversations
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
      const allArchived = !allTrashed && sorted.every((m) => archivedSet.has(m.id) || trashedSet.has(m.id));
      const hasInbox = sorted.some(
        (m) => m.direction === 'received' && !trashedSet.has(m.id) && !archivedSet.has(m.id)
      );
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
        allArchived,
        hasInbox,
        hasSent,
        labels: meta.labelMap[key] ?? [],
      });
    }

    return result.sort((a, b) => {
      const diff = new Date(b.latest.createdAt).getTime() - new Date(a.latest.createdAt).getTime();
      return meta.sortOrder === 'oldest' ? -diff : diff;
    });
  }, [allEmails, readSet, starredSet, archivedSet, trashedSet, meta.labelMap, meta.sortOrder]);

  const counts = useMemo(() => {
    const labelCounts: Record<string, number> = {};
    for (const lbl of meta.labels) {
      labelCounts[lbl] = allThreads.filter((t) => !t.allTrashed && t.labels.includes(lbl)).length;
    }
    return {
      inboxUnread: allThreads.filter((t) => !t.allTrashed && !t.allArchived && t.hasInbox && t.hasUnread).length,
      starred: allThreads.filter((t) => !t.allTrashed && t.hasStarred).length,
      sent: allThreads.filter((t) => !t.allTrashed && t.hasSent).length,
      drafts: meta.drafts.length,
      archive: allThreads.filter((t) => t.allArchived).length,
      all: allThreads.filter((t) => !t.allTrashed).length,
      failed: allThreads.filter((t) => !t.allTrashed && t.hasFailed).length,
      trash: allThreads.filter((t) => t.allTrashed).length,
      labelCounts,
    };
  }, [allThreads, meta.drafts.length, meta.labels]);

  const hasSearchOperators = /\b(?:from|to|subject|is|in|label):/i.test(search);

  const visibleThreads = useMemo(() => {
    if (folder === 'drafts') return [];
    return allThreads.filter((t) => {
      if (activeLabelFilter) {
        if (t.allTrashed || !t.labels.includes(activeLabelFilter)) return false;
      } else if (!hasSearchOperators) {
        if (folder === 'trash') {
          if (!t.allTrashed) return false;
        } else if (folder === 'archive') {
          if (!t.allArchived) return false;
        } else {
          if (t.allTrashed) return false;
          if (folder === 'inbox' && (!t.hasInbox || t.allArchived)) return false;
          if (folder === 'starred' && !t.hasStarred) return false;
          if (folder === 'sent' && !t.hasSent) return false;
          if (folder === 'failed' && !t.hasFailed) return false;
        }
      }
      if (quickFilter === 'unread' && !t.hasUnread) return false;
      if (quickFilter === 'starred' && !t.hasStarred) return false;
      return matchesSearchQuery(t, search);
    });
  }, [allThreads, folder, activeLabelFilter, quickFilter, search, hasSearchOperators]);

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

  const activeThreadIdx = useMemo(
    () => visibleThreads.findIndex((t) => t.key === selectedThreadKey),
    [visibleThreads, selectedThreadKey]
  );

  // Lazy-fetch bodies for remote messages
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

  const openThread = useCallback(
    (thread: EmailThread) => {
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
    },
    [readSet]
  );

  // --- Mutations ---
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

  const archiveIds = useCallback(
    (ids: string[], label: string) => {
      if (ids.length === 0) return;
      setMeta((prev) => ({
        ...prev,
        archivedIds: Array.from(new Set([...prev.archivedIds, ...ids])),
      }));
      showUndo(label, ids, 'archive');
    },
    [showUndo]
  );

  const unarchiveIds = useCallback(
    (ids: string[]) => {
      const removeSet = new Set(ids);
      setMeta((prev) => ({
        ...prev,
        archivedIds: prev.archivedIds.filter((id) => !removeSet.has(id)),
      }));
      onNotify(ids.length === 1 ? 'Moved to Inbox.' : `Moved ${ids.length} messages to Inbox.`);
    },
    [onNotify]
  );

  const moveIdsToTrash = useCallback(
    (ids: string[], label: string) => {
      if (ids.length === 0) return;
      const addSet = new Set(ids);
      setMeta((prev) => ({
        ...prev,
        trashedIds: Array.from(new Set([...prev.trashedIds, ...ids])),
        archivedIds: prev.archivedIds.filter((id) => !addSet.has(id)),
      }));
      showUndo(label, ids, 'trash');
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
      const keys = new Set<string>();
      for (const t of threads) {
        keys.add(t.key);
        for (const m of t.messages) {
          ids.add(m.id);
          if (m.canDelete && onDeleteEmailLog) {
            onDeleteEmailLog(m.id);
          }
        }
      }
      setMeta((prev) => {
        const nextMap = { ...prev.labelMap };
        keys.forEach((k) => delete nextMap[k]);
        const nextHidden = new Set(prev.hiddenIds);
        ids.forEach((id) => nextHidden.add(id));
        return {
          ...prev,
          trashedIds: prev.trashedIds.filter((id) => !ids.has(id)),
          archivedIds: prev.archivedIds.filter((id) => !ids.has(id)),
          starredIds: prev.starredIds.filter((id) => !ids.has(id)),
          readIds: prev.readIds.filter((id) => !ids.has(id)),
          hiddenIds: Array.from(nextHidden),
          labelMap: nextMap,
        };
      });
      setSelectedThreadKey(null);
      setCheckedKeys(new Set());
      onNotify('Deleted permanently.');
    },
    [onDeleteEmailLog, onNotify]
  );

  const toggleLabelOnThreads = useCallback((threadKeys: string[], label: string) => {
    setMeta((prev) => {
      const nextMap = { ...prev.labelMap };
      const allHave = threadKeys.every((k) => (nextMap[k] ?? []).includes(label));
      for (const k of threadKeys) {
        const existing = nextMap[k] ?? [];
        if (allHave) {
          const filtered = existing.filter((l) => l !== label);
          if (filtered.length > 0) nextMap[k] = filtered;
          else delete nextMap[k];
        } else if (!existing.includes(label)) {
          nextMap[k] = [...existing, label];
        }
      }
      return { ...prev, labelMap: nextMap };
    });
  }, []);

  const handleCreateLabel = () => {
    const clean = newLabelDraft.trim();
    if (!clean) return;
    if (meta.labels.some((l) => l.toLowerCase() === clean.toLowerCase())) {
      onNotify(`Label "${clean}" already exists.`);
      return;
    }
    setMeta((prev) => ({ ...prev, labels: [...prev.labels, clean] }));
    setNewLabelDraft('');
    setNewLabelOpen(false);
    onNotify(`Created label "${clean}".`);
  };

  const handleDeleteLabel = (label: string) => {
    setMeta((prev) => {
      const nextMap: Record<string, string[]> = {};
      for (const [k, list] of Object.entries(prev.labelMap)) {
        const filtered = list.filter((l) => l !== label);
        if (filtered.length > 0) nextMap[k] = filtered;
      }
      return {
        ...prev,
        labels: prev.labels.filter((l) => l !== label),
        labelMap: nextMap,
      };
    });
    if (activeLabelFilter === label) setActiveLabelFilter(null);
    onNotify(`Removed label "${label}".`);
  };

  // --- Composer ---
  const openFreshCompose = useCallback(() => {
    setActiveDraft({
      id: makeDraftId(),
      to: [],
      cc: [],
      bcc: [],
      replyTo: store.workspace.emailReplyTo || '',
      subject: '',
      body: meta.signature.trim() ? `\n\n${meta.signature.trim()}` : '',
      updatedAt: new Date().toISOString(),
    });
    setComposeError('');
    setSavedLabel('');
    setComposeMinimized(false);
  }, [store.workspace.emailReplyTo, meta.signature]);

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
          ].filter((addr) => isValidEmail(addr) && !uniqueTo.includes(addr) && addr !== ownEmail);
          ccList = Array.from(new Set(allOthers));
        }
        setInlineTo(uniqueTo);
        setInlineCc(ccList);
        setInlineShowCc(ccList.length > 0);
        setInlineBody(meta.signature.trim() ? `\n\n${meta.signature.trim()}` : '');
      }
      setInlineToDraft('');
      setInlineCcDraft('');
      setInlineError('');
      setInlineMode(mode);
      window.setTimeout(() => inlineBodyRef.current?.focus(), 30);
    },
    [currentUserEmail, emailStatus?.fromEmail, meta.signature]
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

  // --- Bulk Selection ---
  const allVisibleChecked =
    visibleThreads.length > 0 && visibleThreads.every((t) => checkedKeys.has(t.key));
  const selectedThreadsList = useMemo(
    () => visibleThreads.filter((t) => checkedKeys.has(t.key)),
    [visibleThreads, checkedKeys]
  );

  const selectByRule = (rule: 'all' | 'none' | 'read' | 'unread' | 'starred' | 'unstarred') => {
    if (rule === 'none') setCheckedKeys(new Set());
    else if (rule === 'all') setCheckedKeys(new Set(visibleThreads.map((t) => t.key)));
    else if (rule === 'read') setCheckedKeys(new Set(visibleThreads.filter((t) => !t.hasUnread).map((t) => t.key)));
    else if (rule === 'unread') setCheckedKeys(new Set(visibleThreads.filter((t) => t.hasUnread).map((t) => t.key)));
    else if (rule === 'starred') setCheckedKeys(new Set(visibleThreads.filter((t) => t.hasStarred).map((t) => t.key)));
    else if (rule === 'unstarred') setCheckedKeys(new Set(visibleThreads.filter((t) => !t.hasStarred).map((t) => t.key)));
    setSelectMenuOpen(false);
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

  // --- Mail Settings ---
  const openMailSettings = () => {
    setSenderNameDraft(store.workspace.emailSenderName || store.workspace.name);
    setReplyToDraft(store.workspace.emailReplyTo || '');
    setSignatureDraft(meta.signature);
    setAccountMenuOpen(false);
    setSettingsOpen(true);
  };

  const applyMailSettings = () => {
    if (replyToDraft.trim() && !isValidEmail(replyToDraft.trim())) {
      onNotify('Enter a valid Reply-To email address.');
      return;
    }
    onUpdateWorkspace?.({
      emailSenderName: senderNameDraft.trim() || store.workspace.name,
      emailReplyTo: replyToDraft.trim(),
    });
    setMeta((prev) => ({ ...prev, signature: signatureDraft }));
    setSettingsOpen(false);
    onNotify('Mail preferences saved.');
  };

  const saveMailSettings = (e: React.FormEvent) => {
    e.preventDefault();
    applyMailSettings();
  };

  // --- Gmail Keyboard Shortcuts ---
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

      if (e.key === 'Escape') {
        if (shortcutsOpen) setShortcutsOpen(false);
        else if (settingsOpen) setSettingsOpen(false);
        else if (accountMenuOpen) setAccountMenuOpen(false);
        else if (labelMenuOpen) setLabelMenuOpen(null);
        else if (selectMenuOpen) setSelectMenuOpen(false);
        else if (searchHelpOpen) setSearchHelpOpen(false);
        else if (detailsOpenId) setDetailsOpenId(null);
        else if (inlineMode) setInlineMode(null);
        else if (checkedKeys.size > 0) setCheckedKeys(new Set());
        return;
      }

      if (inInput || e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === '?') {
        e.preventDefault();
        setShortcutsOpen((prev) => !prev);
      } else if (e.key === 'c') {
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
      } else if (e.key === 'x' && activeThread) {
        e.preventDefault();
        toggleCheckOne(activeThread.key);
      } else if (e.key === 'r' && activeThread && folder !== 'drafts') {
        e.preventDefault();
        startInlineAction('reply', activeThread.latest);
      } else if (e.key === 'a' && activeThread && folder !== 'drafts') {
        e.preventDefault();
        startInlineAction('reply-all', activeThread.latest);
      } else if (e.key === 'f' && activeThread && folder !== 'drafts') {
        e.preventDefault();
        startInlineAction('forward', activeThread.latest);
      } else if (e.key === 's' && activeThread) {
        e.preventDefault();
        toggleStarIds(activeThread.messages.map((m) => m.id), !activeThread.hasStarred);
      } else if (e.key === 'e' && activeThread && folder !== 'trash' && folder !== 'archive') {
        e.preventDefault();
        archiveIds(activeThread.messages.map((m) => m.id), 'Conversation archived');
        setSelectedThreadKey(null);
      } else if (e.key === '#' && activeThread && folder !== 'trash') {
        e.preventDefault();
        moveIdsToTrash(activeThread.messages.map((m) => m.id), 'Moved conversation to Trash');
        setSelectedThreadKey(null);
      } else if (e.key === 'u' && activeThread) {
        e.preventDefault();
        setMessagesRead(activeThread.messages.map((m) => m.id), false);
        setSelectedThreadKey(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    accountMenuOpen,
    activeThread,
    archiveIds,
    checkedKeys.size,
    detailsOpenId,
    folder,
    inlineMode,
    labelMenuOpen,
    moveIdsToTrash,
    openFreshCompose,
    openThread,
    searchHelpOpen,
    selectMenuOpen,
    selectedThreadKey,
    setMessagesRead,
    settingsOpen,
    shortcutsOpen,
    startInlineAction,
    toggleStarIds,
    visibleThreads,
  ]);

  const folders: Array<{
    key: MailFolder;
    label: string;
    icon: React.ReactNode;
    count: number;
    highlight?: boolean;
  }> = [
    { key: 'inbox', label: 'Inbox', icon: <Inbox className="h-4 w-4" />, count: counts.inboxUnread, highlight: counts.inboxUnread > 0 },
    { key: 'starred', label: 'Starred', icon: <Star className="h-4 w-4" />, count: counts.starred },
    { key: 'sent', label: 'Sent', icon: <Send className="h-4 w-4" />, count: counts.sent },
    { key: 'drafts', label: 'Drafts', icon: <FileEdit className="h-4 w-4" />, count: counts.drafts },
    { key: 'archive', label: 'Archive', icon: <Archive className="h-4 w-4" />, count: counts.archive },
    { key: 'all', label: 'All mail', icon: <Mail className="h-4 w-4" />, count: counts.all },
    ...(counts.failed > 0 || folder === 'failed'
      ? [{ key: 'failed' as const, label: 'Failed', icon: <AlertCircle className="h-4 w-4" />, count: counts.failed, highlight: true }]
      : []),
    { key: 'trash', label: 'Trash', icon: <Trash2 className="h-4 w-4" />, count: counts.trash },
  ];

  const activeFolderLabel = activeLabelFilter
    ? activeLabelFilter
    : folders.find((f) => f.key === folder)?.label ?? 'Mail';

  const containerClass = embedded
    ? 'relative flex h-[720px] min-h-[580px] flex-col overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] md:flex-row'
    : 'relative flex h-full min-h-[520px] flex-col overflow-hidden bg-[var(--bg-canvas)] md:flex-row';

  const switchFolder = (next: MailFolder) => {
    setFolder(next);
    setActiveLabelFilter(null);
    setQuickFilter('all');
    setSelectedThreadKey(null);
    setCheckedKeys(new Set());
    setInlineMode(null);
  };

  const selectLabelFilter = (label: string) => {
    setActiveLabelFilter(label);
    setQuickFilter('all');
    setSelectedThreadKey(null);
    setCheckedKeys(new Set());
    setInlineMode(null);
  };

  const rowPadClass = meta.density === 'compact' ? 'px-3 py-2' : 'px-3 py-3';

  return (
    <div className={containerClass}>
      {/* Left Navigation Rail (Desktop) */}
      <aside className="hidden w-[216px] shrink-0 flex-col border-r border-[var(--border)] bg-[var(--bg-surface)] p-3 md:flex">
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
            const active = !activeLabelFilter && folder === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => switchFolder(item.key)}
                className={`flex w-full items-center justify-between rounded-md px-2.5 py-[7px] text-[13px] transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[var(--bg-active)] font-medium text-[var(--fg-primary)]'
                    : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <span className={`shrink-0 ${active ? 'text-[var(--fg-primary)]' : 'text-[var(--fg-muted)]'}`}>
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

        {/* Custom Labels */}
        <div className="mt-5 border-t border-[var(--border)] pt-3">
          <div className="mb-1.5 flex items-center justify-between px-2.5">
            <span className="text-[11px] font-medium text-[var(--fg-muted)]">Labels</span>
            <IconButton
              label="Create label"
              size="xs"
              onClick={() => setNewLabelOpen((prev) => !prev)}
            >
              <Plus className="h-3.5 w-3.5" />
            </IconButton>
          </div>

          {newLabelOpen && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleCreateLabel();
              }}
              className="mb-2 flex items-center gap-1 px-1"
            >
              <input
                type="text"
                autoFocus
                maxLength={24}
                value={newLabelDraft}
                onChange={(e) => setNewLabelDraft(e.target.value)}
                placeholder="Label name"
                className="h-7 min-w-0 flex-1 rounded-md border border-[var(--border)] bg-[var(--bg-subtle)] px-2 text-[12px] text-[var(--fg-primary)] placeholder:text-[var(--fg-placeholder)] focus:border-[var(--border-focus)] focus:outline-none"
              />
              <IconButton label="Add label" type="submit" size="xs" variant="secondary">
                <Check className="h-3 w-3" />
              </IconButton>
            </form>
          )}

          <div className="space-y-0.5">
            {meta.labels.map((lbl) => {
              const active = activeLabelFilter === lbl;
              const cnt = counts.labelCounts[lbl] ?? 0;
              return (
                <div
                  key={lbl}
                  className={`group flex items-center justify-between rounded-md px-2.5 py-1.5 text-[12.5px] transition-colors ${
                    active
                      ? 'bg-[var(--bg-active)] font-medium text-[var(--fg-primary)]'
                      : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => selectLabelFilter(lbl)}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                  >
                    <Tag className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
                    <span className="truncate">{lbl}</span>
                  </button>
                  <div className="flex shrink-0 items-center gap-1">
                    {cnt > 0 && (
                      <span className="font-mono text-[11px] text-[var(--fg-muted)] tabular-nums group-hover:hidden">
                        {cnt}
                      </span>
                    )}
                    <button
                      type="button"
                      aria-label={`Delete label ${lbl}`}
                      onClick={() => handleDeleteLabel(lbl)}
                      className="hidden h-4 w-4 items-center justify-center rounded text-[var(--fg-muted)] hover:text-[var(--danger)] group-hover:flex"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              );
            })}
            {meta.labels.length === 0 && (
              <p className="px-2.5 py-1 text-[11.5px] text-[var(--fg-muted)]">No labels yet</p>
            )}
          </div>
        </div>

        {/* Footer Controls */}
        <div className="mt-auto space-y-2 border-t border-[var(--border)] px-2 pt-3 text-[11.5px] text-[var(--fg-muted)]">
          <div className="flex items-center justify-between gap-2">
            <span className="min-w-0 truncate" title={emailStatus?.fromEmail}>
              {loadingStatus
                ? 'Checking mail…'
                : !canFetchRemote
                  ? 'Local view'
                  : configured
                    ? emailStatus?.fromEmail || 'Connected'
                    : 'Not configured'}
            </span>
            <div className="flex shrink-0 items-center gap-0.5">
              <IconButton label="Keyboard shortcuts" size="xs" onClick={() => setShortcutsOpen(true)}>
                <Keyboard className="h-3.5 w-3.5" />
              </IconButton>
              <IconButton label="Mail settings" size="xs" onClick={openMailSettings}>
                <Settings2 className="h-3.5 w-3.5" />
              </IconButton>
            </div>
          </div>
        </div>
      </aside>

      {/* Mobile Folder Bar */}
      <div className="no-print flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--bg-surface)] px-3 py-2 md:hidden">
        <div className="flex min-w-0 items-center gap-1 overflow-x-auto">
          {folders.map((item) => {
            const active = !activeLabelFilter && folder === item.key;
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

      {/* Main Split View: List + Reader */}
      <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
        {/* Conversation List Column */}
        <section
          aria-label="Conversations"
          className={`no-print flex w-full shrink-0 flex-col border-r border-[var(--border)] bg-[var(--bg-surface)] lg:w-[372px] xl:w-[408px] ${
            activeThread && folder !== 'drafts' ? 'hidden lg:flex' : 'flex'
          }`}
        >
          {/* Search Bar + Filter Helper + Account Avatar */}
          <div className="flex h-13 shrink-0 items-center gap-2 border-b border-[var(--border)] px-3">
            <div ref={searchHelpRef} className="relative min-w-0 flex-1">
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
                className="h-8 w-full rounded-md border border-[var(--border)] bg-[var(--bg-subtle)] pl-8 pr-14 text-[12.5px] text-[var(--fg-primary)] placeholder:text-[var(--fg-placeholder)] transition-colors hover:border-[var(--border-strong)] focus:border-[var(--border-focus)] focus:bg-[var(--bg-surface)] focus:outline-none"
              />
              <div className="absolute right-1.5 top-1/2 flex -translate-y-1/2 items-center gap-0.5">
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    aria-label="Clear search"
                    className="flex h-5 w-5 items-center justify-center rounded text-[var(--fg-muted)] hover:text-[var(--fg-primary)]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSearchHelpOpen((prev) => !prev)}
                  aria-label="Search filters"
                  title="Search operators"
                  className={`flex h-5 w-5 items-center justify-center rounded transition-colors ${
                    searchHelpOpen || hasSearchOperators
                      ? 'bg-[var(--bg-active)] text-[var(--fg-primary)]'
                      : 'text-[var(--fg-muted)] hover:text-[var(--fg-primary)]'
                  }`}
                >
                  <SlidersHorizontal className="h-3 w-3" />
                </button>
              </div>

              {searchHelpOpen && (
                <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-40 rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] p-2.5 shadow-popover">
                  <div className="mb-1.5 text-[11px] font-medium text-[var(--fg-muted)]">
                    Quick search filters
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { label: 'Unread', token: 'is:unread' },
                      { label: 'Starred', token: 'is:starred' },
                      { label: 'Sent', token: 'is:sent' },
                      { label: 'Received', token: 'is:received' },
                      { label: 'Archive', token: 'in:archive' },
                      { label: 'From…', token: 'from:' },
                      { label: 'Subject…', token: 'subject:' },
                      ...meta.labels.slice(0, 3).map((l) => ({
                        label: l,
                        token: `label:"${l}"`,
                      })),
                    ].map((op) => (
                      <button
                        key={op.token}
                        type="button"
                        onClick={() => {
                          setSearch((prev) =>
                            prev.includes(op.token)
                              ? prev
                              : `${prev.trim()} ${op.token}`.trim()
                          );
                          searchInputRef.current?.focus();
                          if (!op.token.endsWith(':')) setSearchHelpOpen(false);
                        }}
                        className="rounded-md border border-[var(--border)] bg-[var(--bg-subtle)] px-2 py-1 text-[11.5px] text-[var(--fg-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--fg-primary)]"
                      >
                        {op.label}
                      </button>
                    ))}
                  </div>
                </div>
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
                  className="absolute right-0 top-[calc(100%+6px)] z-50 w-[256px] rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] p-1 shadow-popover"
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
                  <div className="space-y-0.5 text-[12px]">
                    {accountEmail && (
                      <div className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5">
                        <span className="min-w-0 truncate text-[var(--fg-secondary)]">{accountEmail}</span>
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
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--fg-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
                        >
                          {copiedEmail ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                        </button>
                      </div>
                    )}
                    {accountRole && (
                      <div className="flex items-center justify-between px-2 py-1">
                        <span className="text-[var(--fg-muted)]">Role</span>
                        <span className="font-medium text-[var(--fg-primary)]">{accountRole}</span>
                      </div>
                    )}
                    {accountTitle && (
                      <div className="flex items-center justify-between px-2 py-1">
                        <span className="text-[var(--fg-muted)]">Title</span>
                        <span className="truncate text-[var(--fg-primary)]">{accountTitle}</span>
                      </div>
                    )}
                  </div>
                  <div className="my-1 border-t border-[var(--border)]" />
                  <button
                    type="button"
                    onClick={openMailSettings}
                    className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12.5px] text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
                  >
                    <Settings2 className="h-3.5 w-3.5" />
                    <span>Mail preferences &amp; signature</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      setShortcutsOpen(true);
                    }}
                    className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12.5px] text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
                  >
                    <Keyboard className="h-3.5 w-3.5" />
                    <span>Keyboard shortcuts</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Bulk Action Bar OR Gmail Controls Bar */}
          {folder !== 'drafts' && (
            <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--bg-surface)] px-3">
              {selectedThreadsList.length > 0 ? (
                <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => selectByRule(allVisibleChecked ? 'none' : 'all')}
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
                        {folder === 'archive' ? (
                          <IconButton
                            label="Move to Inbox"
                            size="xs"
                            onClick={() => {
                              unarchiveIds(bulkIds);
                              setCheckedKeys(new Set());
                            }}
                          >
                            <ArchiveRestore className="h-3.5 w-3.5" />
                          </IconButton>
                        ) : (
                          <IconButton
                            label="Archive selected"
                            size="xs"
                            onClick={() => {
                              archiveIds(
                                bulkIds,
                                `Archived ${selectedThreadsList.length} ${
                                  selectedThreadsList.length === 1 ? 'conversation' : 'conversations'
                                }`
                              );
                              if (selectedThreadKey && checkedKeys.has(selectedThreadKey)) {
                                setSelectedThreadKey(null);
                              }
                              setCheckedKeys(new Set());
                            }}
                          >
                            <Archive className="h-3.5 w-3.5" />
                          </IconButton>
                        )}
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

                        <div ref={labelMenuOpen === 'bulk' ? labelMenuRef : undefined} className="relative">
                          <IconButton
                            label="Apply label"
                            size="xs"
                            onClick={() => setLabelMenuOpen(labelMenuOpen === 'bulk' ? null : 'bulk')}
                          >
                            <Tag className="h-3.5 w-3.5" />
                          </IconButton>
                          {labelMenuOpen === 'bulk' && (
                            <div className="absolute right-0 top-full z-40 mt-1 w-44 rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] py-1 shadow-popover">
                              <div className="border-b border-[var(--border)] px-3 py-1 text-[11px] font-medium text-[var(--fg-muted)]">
                                Label selected
                              </div>
                              {meta.labels.map((lbl) => {
                                const keys = selectedThreadsList.map((t) => t.key);
                                const allHave = keys.every((k) => (meta.labelMap[k] ?? []).includes(lbl));
                                return (
                                  <button
                                    key={lbl}
                                    type="button"
                                    onClick={() => toggleLabelOnThreads(keys, lbl)}
                                    className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-[12px] text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]"
                                  >
                                    <span className="truncate">{lbl}</span>
                                    {allHave && <Check className="h-3 w-3 shrink-0" />}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>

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
                    <IconButton label="Clear selection" size="xs" onClick={() => setCheckedKeys(new Set())}>
                      <X className="h-3.5 w-3.5" />
                    </IconButton>
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex min-w-0 items-center gap-1.5">
                    <div ref={selectMenuRef} className="relative flex items-center">
                      <button
                        type="button"
                        onClick={() => selectByRule(allVisibleChecked ? 'none' : 'all')}
                        disabled={visibleThreads.length === 0}
                        aria-label="Select all conversations"
                        className="flex h-6 w-5 items-center justify-center rounded-l text-[var(--fg-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] disabled:opacity-40"
                      >
                        <Square className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={visibleThreads.length === 0}
                        aria-label="Select conversations by status"
                        onClick={() => setSelectMenuOpen((prev) => !prev)}
                        className="flex h-6 w-4 items-center justify-center rounded-r text-[var(--fg-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] disabled:opacity-40"
                      >
                        <ChevronDown className="h-3 w-3" />
                      </button>
                      {selectMenuOpen && (
                        <div className="absolute left-0 top-full z-40 mt-1 w-32 rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] py-1 shadow-popover">
                          {(['all', 'none', 'read', 'unread', 'starred', 'unstarred'] as const).map((r) => (
                            <button
                              key={r}
                              type="button"
                              onClick={() => selectByRule(r)}
                              className="flex w-full items-center px-3 py-1.5 text-left text-[12px] capitalize text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
                            >
                              {r}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-0.5 rounded-md bg-[var(--bg-subtle)] p-0.5">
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

                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        setMeta((prev) => ({
                          ...prev,
                          sortOrder: prev.sortOrder === 'newest' ? 'oldest' : 'newest',
                        }))
                      }
                      title="Toggle sort order"
                      className="hidden rounded px-1.5 py-0.5 text-[11px] text-[var(--fg-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] sm:inline"
                    >
                      {meta.sortOrder === 'newest' ? 'Newest' : 'Oldest'}
                    </button>
                    <IconButton
                      label="Refresh mail"
                      size="xs"
                      disabled={loadingMessages}
                      onClick={handleRefreshAll}
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${loadingMessages ? 'animate-spin' : ''}`} />
                    </IconButton>
                    {folder === 'trash' && counts.trash > 0 ? (
                      <button
                        type="button"
                        onClick={() => deleteForeverThreads(allThreads.filter((t) => t.allTrashed))}
                        className="ml-1 text-[11px] font-medium text-[var(--danger)] hover:underline whitespace-nowrap"
                      >
                        Empty
                      </button>
                    ) : (
                      <span className="min-w-[18px] text-right font-mono text-[11px] text-[var(--fg-muted)] tabular-nums">
                        {visibleThreads.length}
                      </span>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {/* Active label filter context bar */}
          {activeLabelFilter && (
            <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--bg-subtle)] px-3 py-1.5 text-[11.5px] text-[var(--fg-secondary)]">
              <span className="truncate">
                Label: <span className="font-medium text-[var(--fg-primary)]">{activeLabelFilter}</span>
              </span>
              <button
                type="button"
                onClick={() => setActiveLabelFilter(null)}
                className="text-[var(--fg-muted)] hover:text-[var(--fg-primary)]"
              >
                Clear
              </button>
            </div>
          )}

          {/* Notices */}
          {!canFetchRemote && (
            <div className="flex items-start gap-2 border-b border-[var(--border)] bg-[var(--bg-subtle)] px-4 py-2 text-[11.5px] leading-relaxed text-[var(--fg-secondary)]">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
              <span>Sign in with email/password or OTP to sync live Resend mail history.</span>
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

          {/* Drafts View */}
          {folder === 'drafts' && !activeLabelFilter ? (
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
                    {folder === 'archive' ? (
                      <Archive className="h-4 w-4" />
                    ) : folder === 'inbox' ? (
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
                          : folder === 'archive'
                            ? 'Nothing archived'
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
                        : folder === 'archive'
                          ? 'Archived threads stay out of your inbox and remain searchable.'
                          : 'Start a conversation by composing a message.'}
                  </p>
                  {(search || quickFilter !== 'all') && (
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
                      className={`group flex w-full cursor-pointer items-start gap-2.5 text-left transition-colors duration-150 ${rowPadClass} ${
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
                          {isChecked ? <CheckSquare className="h-3.5 w-3.5" /> : <Square className="h-3.5 w-3.5" />}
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
                          <Star className="h-3.5 w-3.5" fill={thread.hasStarred ? 'currentColor' : 'none'} />
                        </button>
                      </div>

                      {/* Row Text */}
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
                              thread.hasUnread ? 'font-semibold text-[var(--fg-primary)]' : 'text-[var(--fg-muted)]'
                            }`}
                          >
                            {formatListTime(latest.createdAt)}
                          </span>
                        </div>

                        <div className="mt-0.5 flex items-center gap-2">
                          <span
                            className={`min-w-0 flex-1 truncate text-[12.5px] ${
                              thread.hasUnread ? 'font-semibold text-[var(--fg-primary)]' : 'text-[var(--fg-secondary)]'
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
                            {thread.labels.length > 0 && (
                              <span className="mr-1.5 font-medium text-[var(--fg-secondary)]">
                                {thread.labels.join(' · ')} ·
                              </span>
                            )}
                            {latest.snippet || (latest.source === 'remote' ? 'Open to load message' : 'No preview')}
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
                                {folder === 'archive' ? (
                                  <button
                                    type="button"
                                    aria-label="Move to Inbox"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      unarchiveIds(threadIds);
                                    }}
                                    className="flex h-6 w-6 items-center justify-center rounded text-[var(--fg-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--fg-primary)]"
                                  >
                                    <ArchiveRestore className="h-3 w-3" />
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    aria-label="Archive"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      archiveIds(threadIds, 'Conversation archived');
                                      if (selectedThreadKey === thread.key) setSelectedThreadKey(null);
                                    }}
                                    className="flex h-6 w-6 items-center justify-center rounded text-[var(--fg-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--fg-primary)]"
                                  >
                                    <Archive className="h-3 w-3" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  aria-label={thread.hasUnread ? 'Mark read' : 'Mark unread'}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setMessagesRead(threadIds, thread.hasUnread);
                                  }}
                                  className="flex h-6 w-6 items-center justify-center rounded text-[var(--fg-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--fg-primary)]"
                                >
                                  {thread.hasUnread ? <MailOpen className="h-3 w-3" /> : <Mail className="h-3 w-3" />}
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
                                    if (selectedThreadKey === thread.key) setSelectedThreadKey(null);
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
          className={`email-print-region min-w-0 flex-1 flex-col bg-[var(--bg-canvas)] ${
            activeThread && folder !== 'drafts' ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {!activeThread || folder === 'drafts' ? (
            <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
              <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--bg-surface)] text-[var(--fg-muted)]">
                {folder === 'drafts' ? <FileEdit className="h-5 w-5" /> : <Mail className="h-5 w-5" />}
              </div>
              <p className="text-[14px] font-medium text-[var(--fg-primary)]">
                {folder === 'drafts' ? 'Select a draft to continue editing' : 'No conversation selected'}
              </p>
              <p className="mt-1 max-w-xs text-[12.5px] leading-relaxed text-[var(--fg-muted)]">
                {folder === 'drafts'
                  ? 'Drafts auto-save as you type and stay ready until you send or discard them.'
                  : 'Pick a thread from the list, use J/K to navigate, or press C to compose.'}
              </p>
              <div className="mt-4 flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<PenSquare className="h-3.5 w-3.5" />}
                  onClick={openFreshCompose}
                >
                  Compose email
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  leftIcon={<Keyboard className="h-3.5 w-3.5" />}
                  onClick={() => setShortcutsOpen(true)}
                >
                  Shortcuts
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col">
              {/* Reading Pane Toolbar */}
              <div className="no-print flex h-13 shrink-0 items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--bg-surface)] px-4 sm:px-6">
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
                      {activeThread.allArchived ? (
                        <IconButton
                          label="Move to Inbox"
                          size="md"
                          onClick={() => {
                            unarchiveIds(activeThread.messages.map((m) => m.id));
                            if (folder === 'archive') setSelectedThreadKey(null);
                          }}
                        >
                          <ArchiveRestore className="h-4 w-4" />
                        </IconButton>
                      ) : (
                        <IconButton
                          label="Archive (E)"
                          size="md"
                          onClick={() => {
                            archiveIds(activeThread.messages.map((m) => m.id), 'Conversation archived');
                            setSelectedThreadKey(null);
                          }}
                        >
                          <Archive className="h-4 w-4" />
                        </IconButton>
                      )}
                      <IconButton
                        label="Mark unread (U)"
                        size="md"
                        onClick={() => {
                          setMessagesRead(activeThread.messages.map((m) => m.id), false);
                          setSelectedThreadKey(null);
                        }}
                      >
                        <Mail className="h-4 w-4" />
                      </IconButton>
                      <IconButton
                        label={activeThread.hasStarred ? 'Unstar (S)' : 'Star (S)'}
                        size="md"
                        className={activeThread.hasStarred ? 'text-[var(--warning)]' : ''}
                        onClick={() =>
                          toggleStarIds(
                            activeThread.messages.map((m) => m.id),
                            !activeThread.hasStarred
                          )
                        }
                      >
                        <Star className="h-4 w-4" fill={activeThread.hasStarred ? 'currentColor' : 'none'} />
                      </IconButton>

                      <div ref={labelMenuOpen === 'toolbar' ? labelMenuRef : undefined} className="relative">
                        <IconButton
                          label="Labels"
                          size="md"
                          onClick={() => setLabelMenuOpen(labelMenuOpen === 'toolbar' ? null : 'toolbar')}
                        >
                          <Tag className="h-4 w-4" />
                        </IconButton>
                        {labelMenuOpen === 'toolbar' && (
                          <div className="absolute left-0 top-full z-40 mt-1 w-48 rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] py-1 shadow-popover">
                            <div className="border-b border-[var(--border)] px-3 py-1.5 text-[11px] font-medium text-[var(--fg-muted)]">
                              Apply labels
                            </div>
                            {meta.labels.map((lbl) => {
                              const applied = activeThread.labels.includes(lbl);
                              return (
                                <button
                                  key={lbl}
                                  type="button"
                                  onClick={() => toggleLabelOnThreads([activeThread.key], lbl)}
                                  className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-[12.5px] text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]"
                                >
                                  <span className="truncate">{lbl}</span>
                                  {applied && <Check className="h-3.5 w-3.5 shrink-0" />}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      <div className="mx-1 hidden h-4 w-px bg-[var(--border)] sm:block" aria-hidden="true" />
                      <IconButton
                        label="Reply (R)"
                        size="md"
                        onClick={() => startInlineAction('reply', activeThread.latest)}
                      >
                        <Reply className="h-4 w-4" />
                      </IconButton>
                      <IconButton
                        label="Forward (F)"
                        size="md"
                        onClick={() => startInlineAction('forward', activeThread.latest)}
                      >
                        <Forward className="h-4 w-4" />
                      </IconButton>
                      <IconButton
                        label="Print thread"
                        size="md"
                        className="hidden sm:inline-flex"
                        onClick={() => window.print()}
                      >
                        <Printer className="h-4 w-4" />
                      </IconButton>
                      <IconButton
                        label="Move to Trash (#)"
                        variant="danger"
                        size="md"
                        onClick={() => {
                          moveIdsToTrash(activeThread.messages.map((m) => m.id), 'Moved conversation to Trash');
                          setSelectedThreadKey(null);
                        }}
                      >
                        <Trash2 className="h-4 w-4" />
                      </IconButton>
                    </>
                  )}
                </div>

                {/* Right toolbar controls: Expand/Collapse + Prev/Next */}
                <div className="flex shrink-0 items-center gap-1">
                  {activeThread.messages.length > 1 && (
                    <Button
                      variant="ghost"
                      size="xs"
                      className="hidden sm:inline-flex"
                      leftIcon={<ChevronsDownUp className="h-3.5 w-3.5" />}
                      onClick={() => {
                        if (expandedMsgIds.size === activeThread.messages.length) {
                          setExpandedMsgIds(new Set([activeThread.latest.id]));
                        } else {
                          setExpandedMsgIds(new Set(activeThread.messages.map((m) => m.id)));
                        }
                      }}
                    >
                      {expandedMsgIds.size === activeThread.messages.length ? 'Collapse' : 'Expand all'}
                    </Button>
                  )}

                  {activeThreadIdx >= 0 && visibleThreads.length > 1 && (
                    <div className="flex items-center gap-0.5 pl-1">
                      <span className="mr-1 hidden font-mono text-[11px] text-[var(--fg-muted)] tabular-nums sm:inline">
                        {activeThreadIdx + 1} of {visibleThreads.length}
                      </span>
                      <IconButton
                        label="Previous conversation (K)"
                        size="xs"
                        disabled={activeThreadIdx <= 0}
                        onClick={() => {
                          const prev = visibleThreads[activeThreadIdx - 1];
                          if (prev) openThread(prev);
                        }}
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </IconButton>
                      <IconButton
                        label="Next conversation (J)"
                        size="xs"
                        disabled={activeThreadIdx >= visibleThreads.length - 1}
                        onClick={() => {
                          const next = visibleThreads[activeThreadIdx + 1];
                          if (next) openThread(next);
                        }}
                      >
                        <ChevronRight className="h-4 w-4" />
                      </IconButton>
                    </div>
                  )}
                </div>
              </div>

              {/* Scrollable Thread Canvas */}
              <div className="min-h-0 flex-1 overflow-y-auto px-5 py-6 sm:px-9 sm:py-8">
                <div className="mx-auto max-w-[760px]">
                  <div className="mb-6">
                    <h1 className="font-display text-[21px] font-semibold leading-snug tracking-tight text-[var(--fg-primary)]">
                      {activeThread.subject}
                    </h1>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[var(--fg-muted)]">
                      <span className="tabular-nums">
                        {activeThread.messages.length}{' '}
                        {activeThread.messages.length === 1 ? 'message' : 'messages'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{activeThread.allArchived ? 'Archived' : activeFolderLabel}</span>
                      {activeThread.labels.length > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[var(--fg-secondary)]">
                            {activeThread.labels.join(' · ')}
                          </span>
                        </>
                      )}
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

                  {/* Messages */}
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
                            onClick={() => setExpandedMsgIds((prev) => new Set([...prev, msg.id]))}
                            className="flex w-full items-center gap-3 rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] px-4 py-3 text-left transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]"
                          >
                            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--bg-subtle)] text-[11px] font-semibold text-[var(--fg-secondary)]">
                              {resolveSenderInitials(msg.from)}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-baseline justify-between gap-3">
                                <span className="truncate text-[13px] font-medium text-[var(--fg-primary)]">
                                  {resolveSenderName(msg.from)}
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

                      const senderDisplay = resolveSenderName(msg.from);
                      const senderBare = extractBareAddress(msg.from);

                      return (
                        <article
                          key={msg.id}
                          className="rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] px-5 py-5"
                        >
                          <div className="flex items-start gap-3">
                            <div
                              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold ${
                                msg.status === 'failed'
                                  ? 'bg-[var(--danger-soft)] text-[var(--danger)]'
                                  : 'bg-[var(--bg-subtle)] text-[var(--fg-primary)]'
                              }`}
                            >
                              {resolveSenderInitials(msg.from)}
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
                                      {senderDisplay}
                                    </button>
                                    {senderBare &&
                                      senderDisplay.toLowerCase() !== senderBare.toLowerCase() && (
                                        <span className="truncate text-[12px] text-[var(--fg-muted)]">
                                          {senderBare}
                                        </span>
                                      )}
                                  </div>

                                  <div className="relative mt-0.5 flex items-center gap-1 text-[12px] text-[var(--fg-muted)]">
                                    <span className="truncate">
                                      to {msg.to.map((addr) => resolveSenderName(addr)).join(', ') || '—'}
                                      {msg.cc.length > 0 && `, cc ${msg.cc.map(resolveSenderName).join(', ')}`}
                                    </span>
                                    <button
                                      type="button"
                                      aria-label="Show recipient details"
                                      onClick={() => setDetailsOpenId(detailsOpen ? null : msg.id)}
                                      className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
                                    >
                                      {detailsOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                                    </button>

                                    {detailsOpen && (
                                      <div className="absolute left-0 top-full z-20 mt-1.5 w-[340px] max-w-[82vw] rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] p-3 text-[12px] shadow-popover">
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
                                              {msg.status === 'failed' ? 'Failed' : msg.lastEvent || msg.direction}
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
                                    <Star className="h-3.5 w-3.5" fill={starredSet.has(msg.id) ? 'currentColor' : 'none'} />
                                  </IconButton>
                                  <IconButton
                                    label="Copy address"
                                    size="xs"
                                    onClick={() => {
                                      const addr = extractBareAddress(
                                        msg.direction === 'received' ? msg.replyTo[0] || msg.from : msg.to[0] || msg.from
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

                          {msg.status === 'failed' && (
                            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--danger-border)] bg-[var(--danger-soft)] px-3.5 py-2.5 text-[12px] text-[var(--danger)]">
                              <span className="flex min-w-0 items-center gap-2">
                                <AlertCircle className="h-4 w-4 shrink-0" />
                                <span className="break-words">{msg.error || 'Delivery failed.'}</span>
                              </span>
                              <Button variant="secondary" size="xs" onClick={() => retryFailedMessage(msg)}>
                                Retry send
                              </Button>
                            </div>
                          )}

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
                                  {renderSafeBodyText(bodyParts.main)}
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
                                        {renderSafeBodyText(bodyParts.quoted)}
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
                              sendingInline ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />
                            }
                            disabled={sendingInline || (!configured && canFetchRemote)}
                            onClick={() => void handleInlineSend()}
                          >
                            {sendingInline ? 'Sending…' : 'Send'}
                          </Button>
                          <span className="hidden text-[11px] text-[var(--fg-muted)] sm:inline">⌘↵</span>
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

      {/* Undo Snackbar */}
      {undoState && (
        <div
          role="status"
          className="fixed bottom-5 left-5 z-50 flex items-center gap-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 py-2.5 text-[12.5px] text-[var(--fg-primary)] shadow-popover"
        >
          <span>{undoState.label}</span>
          <button
            type="button"
            onClick={() => {
              const { ids, kind } = undoState;
              setUndoState(null);
              if (kind === 'archive') unarchiveIds(ids);
              else restoreIds(ids);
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
          fromEmail={emailStatus?.fromEmail || currentUserEmail}
          signature={meta.signature}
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
                drafts: [activeDraft, ...prev.drafts.filter((d) => d.id !== activeDraft.id)].slice(0, 50),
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

      {/* Keyboard Shortcuts Dialog */}
      <Dialog
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
        title="Keyboard shortcuts"
        description="Navigate and triage your workspace inbox without leaving the keyboard."
        size="sm"
      >
        <div className="divide-y divide-[var(--border)] text-[12.5px]">
          {[
            ['C', 'Compose new email'],
            ['/', 'Focus search bar'],
            ['J / K', 'Next / previous conversation'],
            ['X', 'Select or deselect conversation'],
            ['R / A / F', 'Reply / Reply all / Forward'],
            ['S', 'Star or unstar'],
            ['E', 'Archive conversation'],
            ['#', 'Move to Trash'],
            ['U', 'Mark unread'],
            ['⌘↵ / Ctrl↵', 'Send message'],
            ['?', 'Toggle shortcuts help'],
          ].map(([key, label]) => (
            <div key={key} className="flex items-center justify-between py-2">
              <span className="text-[var(--fg-secondary)]">{label}</span>
              <kbd className="rounded border border-[var(--border)] bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--fg-primary)]">
                {key}
              </kbd>
            </div>
          ))}
        </div>
      </Dialog>

      {/* Mail Preferences & Signature Dialog */}
      <Dialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        title="Mail preferences"
        description="Configure sender identity, signature, and inbox display."
        size="md"
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setSettingsOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" onClick={applyMailSettings}>
              Save preferences
            </Button>
          </div>
        }
      >
        <form onSubmit={saveMailSettings} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Sender display name" htmlFor="mail-sender-name">
              <Input
                id="mail-sender-name"
                value={senderNameDraft}
                onChange={(e) => setSenderNameDraft(e.target.value)}
                placeholder={store.workspace.name}
              />
            </Field>
            <Field label="Default Reply-To" htmlFor="mail-reply-to">
              <Input
                id="mail-reply-to"
                type="email"
                value={replyToDraft}
                onChange={(e) => setReplyToDraft(e.target.value)}
                placeholder="ops@company.com"
              />
            </Field>
          </div>

          <Field
            label="Email signature"
            htmlFor="mail-signature"
            hint="Automatically appended to new messages and replies (saved in this browser)."
          >
            <Textarea
              id="mail-signature"
              rows={3}
              value={signatureDraft}
              onChange={(e) => setSignatureDraft(e.target.value)}
              placeholder={`Best regards,\n${accountName}`}
            />
          </Field>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <div className="text-[12px] font-medium text-[var(--fg-secondary)]">List density</div>
              <SegmentedControl<'comfortable' | 'compact'>
                ariaLabel="Mail list density"
                value={meta.density}
                onChange={(density) => setMeta((prev) => ({ ...prev, density }))}
                items={[
                  { key: 'comfortable', label: 'Comfortable' },
                  { key: 'compact', label: 'Compact' },
                ]}
              />
            </div>

            <div className="space-y-1.5">
              <div className="text-[12px] font-medium text-[var(--fg-secondary)]">Default folder</div>
              <SegmentedControl<'all' | 'inbox'>
                ariaLabel="Default mail folder"
                value={meta.defaultFolder}
                onChange={(defaultFolder) => setMeta((prev) => ({ ...prev, defaultFolder }))}
                items={[
                  { key: 'all', label: 'All mail' },
                  { key: 'inbox', label: 'Inbox' },
                ]}
              />
            </div>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
