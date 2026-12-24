import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Eye,
  FileText,
  Loader2,
  Maximize2,
  Minimize2,
  Minus,
  PenLine,
  Send,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type { EmailTemplate, Member } from '../types/plane';
import { getWorkspaceTemplates, renderEmailTemplate } from '../utils/emailTemplates';
import { Button, IconButton } from './ui';

export const MAX_RECIPIENTS_PER_SEND = 10;

export interface EmailDraft {
  id: string;
  to: string[];
  cc: string[];
  bcc: string[];
  replyTo: string;
  subject: string;
  body: string;
  updatedAt: string;
  threadSubject?: string;
}

export interface EmailComposerProps {
  draft: EmailDraft;
  members: Member[];
  templates?: EmailTemplate[];
  workspaceName: string;
  senderName: string;
  fromEmail?: string;
  signature?: string;
  configured: boolean;
  canFetchRemote: boolean;
  loadingStatus: boolean;
  minimized: boolean;
  expanded: boolean;
  sending: boolean;
  error: string;
  savedLabel: string;
  onChange: (next: EmailDraft) => void;
  onToggleMinimize: () => void;
  onToggleExpand: () => void;
  onCloseKeepDraft: () => void;
  onDiscard: () => void;
  onSend: (resolved: EmailDraft) => Promise<void>;
}

export function parseRecipientTokens(raw: string): string[] {
  return raw
    .split(/[,;\s]+/)
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);
}

export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

type RecipientFieldKey = 'to' | 'cc' | 'bcc';

interface RecipientChipInputProps {
  id: string;
  label: string;
  values: string[];
  draftText: string;
  members: Member[];
  disabled: boolean;
  autoFocus?: boolean;
  placeholder?: string;
  trailing?: React.ReactNode;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  onDraftChange: (value: string) => void;
  onValuesChange: (next: string[]) => void;
}

export function RecipientChipInput({
  id,
  label,
  values,
  draftText,
  members,
  disabled,
  autoFocus,
  placeholder,
  trailing,
  inputRef,
  onDraftChange,
  onValuesChange,
}: RecipientChipInputProps) {
  const [focused, setFocused] = useState(false);

  const memberByEmail = useMemo(() => {
    const map = new Map<string, Member>();
    for (const m of members) {
      map.set(m.email.trim().toLowerCase(), m);
    }
    return map;
  }, [members]);

  const suggestions = useMemo(() => {
    const q = draftText.trim().toLowerCase();
    return members
      .filter((m) => {
        const email = m.email.trim().toLowerCase();
        if (!email || values.includes(email)) return false;
        if (!q) return true;
        return m.name.toLowerCase().includes(q) || email.includes(q) || m.role.toLowerCase().includes(q);
      })
      .slice(0, 6);
  }, [members, draftText, values]);

  const addMany = (rawList: string[]) => {
    const cleaned = rawList.map((v) => v.trim().toLowerCase()).filter(Boolean);
    if (cleaned.length === 0) return;
    const next = [...values];
    for (const addr of cleaned) {
      if (!next.includes(addr)) next.push(addr);
    }
    onValuesChange(next);
  };

  const commit = () => {
    if (!draftText.trim()) return;
    addMany(parseRecipientTokens(draftText));
    onDraftChange('');
  };

  return (
    <div className="relative border-b border-[var(--border)] px-4 py-2">
      <div className="flex items-start gap-2">
        <label htmlFor={id} className="mt-1 w-11 shrink-0 text-[12px] text-[var(--fg-muted)]">
          {label}
        </label>
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
          {values.map((addr) => {
            const valid = isValidEmail(addr);
            const matched = memberByEmail.get(addr.toLowerCase());
            return (
              <span
                key={addr}
                title={matched ? `${matched.name} (${addr})` : addr}
                className={`inline-flex max-w-full items-center gap-1.5 rounded-md border px-2 py-0.5 text-[12px] ${
                  valid
                    ? 'border-[var(--border)] bg-[var(--bg-subtle)] text-[var(--fg-primary)]'
                    : 'border-[var(--danger-border)] bg-[var(--danger-soft)] text-[var(--danger)]'
                }`}
              >
                <span className="truncate">{matched ? matched.name : addr}</span>
                <button
                  type="button"
                  aria-label={`Remove ${addr}`}
                  disabled={disabled}
                  onClick={() => onValuesChange(values.filter((v) => v !== addr))}
                  className="shrink-0 opacity-60 hover:opacity-100"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            );
          })}
          <input
            ref={inputRef}
            id={id}
            type="text"
            autoFocus={autoFocus}
            disabled={disabled}
            value={draftText}
            onFocus={() => setFocused(true)}
            onBlur={() => {
              window.setTimeout(() => setFocused(false), 140);
              commit();
            }}
            onChange={(e) => onDraftChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ',' || e.key === 'Tab') {
                if (draftText.trim()) {
                  e.preventDefault();
                  commit();
                }
              } else if (e.key === 'Backspace' && !draftText && values.length > 0) {
                onValuesChange(values.slice(0, -1));
              }
            }}
            onPaste={(e) => {
              const pasted = e.clipboardData.getData('text');
              if (/[,;\s]/.test(pasted)) {
                e.preventDefault();
                addMany(parseRecipientTokens(pasted));
              }
            }}
            placeholder={values.length === 0 ? placeholder : ''}
            className="h-6 min-w-[120px] flex-1 bg-transparent text-[13px] text-[var(--fg-primary)] placeholder:text-[var(--fg-placeholder)] focus:outline-none"
          />
        </div>
        {trailing}
      </div>

      {focused && suggestions.length > 0 && (
        <div className="absolute left-4 right-4 top-full z-30 mt-1 overflow-hidden rounded-md border border-[var(--border)] bg-[var(--bg-surface)] py-1 shadow-popover">
          {suggestions.map((m) => (
            <button
              key={m.id}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                addMany([m.email]);
                onDraftChange('');
              }}
              className="flex w-full items-center justify-between gap-3 px-3 py-1.5 text-left text-[12.5px] transition-colors hover:bg-[var(--bg-hover)]"
            >
              <span className="flex min-w-0 items-center gap-2">
                <span className="truncate font-medium text-[var(--fg-primary)]">{m.name}</span>
                <span className="shrink-0 text-[11px] text-[var(--fg-muted)]">{m.role}</span>
              </span>
              <span className="truncate text-[12px] text-[var(--fg-muted)]">{m.email}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function EmailComposer({
  draft,
  members,
  templates,
  workspaceName,
  senderName,
  fromEmail,
  signature = '',
  configured,
  canFetchRemote,
  loadingStatus,
  minimized,
  expanded,
  sending,
  error,
  savedLabel,
  onChange,
  onToggleMinimize,
  onToggleExpand,
  onCloseKeepDraft,
  onDiscard,
  onSend,
}: EmailComposerProps) {
  const [showCc, setShowCc] = useState(draft.cc.length > 0);
  const [showBcc, setShowBcc] = useState(draft.bcc.length > 0);
  const [showReplyTo, setShowReplyTo] = useState(Boolean(draft.replyTo));
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [teamPickerOpen, setTeamPickerOpen] = useState(false);
  const [previewMode, setPreviewMode] = useState(false);

  const [toDraftText, setToDraftText] = useState('');
  const [ccDraftText, setCcDraftText] = useState('');
  const [bccDraftText, setBccDraftText] = useState('');

  const toInputRef = useRef<HTMLInputElement | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);
  const templatesRef = useRef<HTMLDivElement | null>(null);
  const teamPickerRef = useRef<HTMLDivElement | null>(null);

  const availableTemplates = useMemo(() => getWorkspaceTemplates(templates), [templates]);

  useEffect(() => {
    if (draft.cc.length > 0) setShowCc(true);
    if (draft.bcc.length > 0) setShowBcc(true);
  }, [draft.cc.length, draft.bcc.length]);

  useEffect(() => {
    if (!templatesOpen && !teamPickerOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (templatesOpen && templatesRef.current && !templatesRef.current.contains(e.target as Node)) {
        setTemplatesOpen(false);
      }
      if (teamPickerOpen && teamPickerRef.current && !teamPickerRef.current.contains(e.target as Node)) {
        setTeamPickerOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [templatesOpen, teamPickerOpen]);

  const totalRecipients = useMemo(() => {
    const unique = new Set([
      ...draft.to,
      ...draft.cc,
      ...draft.bcc,
      ...parseRecipientTokens(toDraftText),
      ...parseRecipientTokens(ccDraftText),
      ...parseRecipientTokens(bccDraftText),
    ]);
    return unique.size;
  }, [draft.to, draft.cc, draft.bcc, toDraftText, ccDraftText, bccDraftText]);

  const overRecipientLimit = totalRecipients > MAX_RECIPIENTS_PER_SEND;

  const updateField = (key: RecipientFieldKey, next: string[]) => {
    onChange({ ...draft, [key]: next, updatedAt: new Date().toISOString() });
  };

  const addTeamMembers = (emails: string[]) => {
    const next = [...draft.to];
    for (const raw of emails) {
      const normalized = raw.trim().toLowerCase();
      if (normalized && !next.includes(normalized)) next.push(normalized);
    }
    updateField('to', next.slice(0, MAX_RECIPIENTS_PER_SEND));
    setTeamPickerOpen(false);
  };

  const insertSignature = () => {
    const clean = signature.trim();
    if (!clean) return;
    const nextBody = draft.body.includes(clean)
      ? draft.body
      : `${draft.body.trimEnd()}${draft.body.trim() ? '\n\n' : ''}${clean}`;
    onChange({ ...draft, body: nextBody, updatedAt: new Date().toISOString() });
    setPreviewMode(false);
    window.setTimeout(() => bodyRef.current?.focus(), 20);
  };

  const resolveAndSend = async () => {
    const mergedTo = Array.from(new Set([...draft.to, ...parseRecipientTokens(toDraftText)]));
    const mergedCc = Array.from(new Set([...draft.cc, ...parseRecipientTokens(ccDraftText)]));
    const mergedBcc = Array.from(new Set([...draft.bcc, ...parseRecipientTokens(bccDraftText)]));
    if (toDraftText.trim()) setToDraftText('');
    if (ccDraftText.trim()) setCcDraftText('');
    if (bccDraftText.trim()) setBccDraftText('');
    await onSend({
      ...draft,
      to: mergedTo,
      cc: mergedCc,
      bcc: mergedBcc,
      updatedAt: new Date().toISOString(),
    });
  };

  const applyTemplate = (tpl: EmailTemplate) => {
    const vars = {
      workspace: workspaceName,
      email: draft.to[0] || '',
      senderName,
      loginUrl: typeof window !== 'undefined' ? window.location.origin : '',
    };
    const nextSubject = draft.subject.trim()
      ? draft.subject
      : renderEmailTemplate(tpl.subject, vars);
    const renderedBody = renderEmailTemplate(tpl.body, vars);
    const nextBody = draft.body.trim() ? `${draft.body}\n\n${renderedBody}` : renderedBody;
    onChange({
      ...draft,
      subject: nextSubject,
      body: nextBody,
      updatedAt: new Date().toISOString(),
    });
    setTemplatesOpen(false);
    setPreviewMode(false);
    window.setTimeout(() => bodyRef.current?.focus(), 20);
  };

  const roleGroups = useMemo(() => {
    const map = new Map<string, Member[]>();
    for (const m of members) {
      const list = map.get(m.role) ?? [];
      list.push(m);
      map.set(m.role, list);
    }
    return Array.from(map.entries());
  }, [members]);

  return (
    <div
      role="dialog"
      aria-label="Compose email"
      className={`fixed z-50 flex flex-col overflow-hidden rounded-t-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-dialog transition-all duration-150 ${
        expanded && !minimized
          ? 'bottom-0 left-0 right-0 h-[88vh] w-full sm:left-auto sm:right-6 sm:w-[760px] sm:max-w-[calc(100vw-3rem)]'
          : minimized
            ? 'bottom-0 right-3 h-11 w-[260px] sm:right-6 sm:w-[320px]'
            : 'bottom-0 left-0 right-0 h-[580px] max-h-[86vh] w-full sm:left-auto sm:right-6 sm:w-[560px] sm:max-w-[calc(100vw-3rem)]'
      }`}
    >
      {/* Header */}
      <div
        onClick={() => {
          if (minimized) onToggleMinimize();
        }}
        className="flex h-11 shrink-0 cursor-pointer items-center justify-between border-b border-[var(--border)] bg-[var(--bg-subtle)] px-4 text-[13px] font-medium text-[var(--fg-primary)]"
      >
        <div className="flex min-w-0 items-center gap-2 pr-3">
          <span className="truncate">{draft.subject.trim() || 'New message'}</span>
          {!minimized && savedLabel && (
            <span className="hidden shrink-0 text-[11px] font-normal text-[var(--fg-muted)] sm:inline">
              · {savedLabel}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            aria-label={minimized ? 'Restore composer' : 'Minimize composer'}
            onClick={(e) => {
              e.stopPropagation();
              onToggleMinimize();
            }}
            className="flex h-7 w-7 items-center justify-center rounded text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            aria-label={expanded ? 'Exit full view' : 'Expand composer'}
            onClick={(e) => {
              e.stopPropagation();
              onToggleExpand();
            }}
            className="hidden h-7 w-7 items-center justify-center rounded text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] sm:flex"
          >
            {expanded ? (
              <Minimize2 className="h-3.5 w-3.5" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" />
            )}
          </button>
          <button
            type="button"
            aria-label="Save draft and close"
            title="Save draft & close"
            onClick={(e) => {
              e.stopPropagation();
              onCloseKeepDraft();
            }}
            className="flex h-7 w-7 items-center justify-center rounded text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {!minimized && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void resolveAndSend();
          }}
          noValidate
          className="flex min-h-0 flex-1 flex-col"
        >
          {/* From line (clear sender identity) */}
          <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-1.5 text-[11.5px] text-[var(--fg-muted)]">
            <span className="min-w-0 truncate">
              From{' '}
              <span className="text-[var(--fg-secondary)]">
                {senderName}
                {fromEmail ? ` <${fromEmail}>` : ''}
              </span>
            </span>
            <span
              className={`shrink-0 font-mono tabular-nums ${
                overRecipientLimit ? 'font-medium text-[var(--danger)]' : 'text-[var(--fg-muted)]'
              }`}
              title={`Up to ${MAX_RECIPIENTS_PER_SEND} unique recipients per send`}
            >
              {totalRecipients}/{MAX_RECIPIENTS_PER_SEND}
            </span>
          </div>

          <RecipientChipInput
            id="compose-to"
            label="To"
            values={draft.to}
            draftText={toDraftText}
            members={members}
            disabled={sending}
            autoFocus={draft.to.length === 0}
            placeholder="Recipients"
            inputRef={toInputRef}
            onDraftChange={setToDraftText}
            onValuesChange={(next) => updateField('to', next)}
            trailing={
              <div className="mt-1 flex shrink-0 items-center gap-2 text-[11.5px] text-[var(--fg-muted)]">
                {!showCc && (
                  <button
                    type="button"
                    onClick={() => setShowCc(true)}
                    className="hover:text-[var(--fg-primary)]"
                  >
                    Cc
                  </button>
                )}
                {!showBcc && (
                  <button
                    type="button"
                    onClick={() => setShowBcc(true)}
                    className="hover:text-[var(--fg-primary)]"
                  >
                    Bcc
                  </button>
                )}
                {!showReplyTo && (
                  <button
                    type="button"
                    onClick={() => setShowReplyTo(true)}
                    className="hover:text-[var(--fg-primary)] whitespace-nowrap"
                  >
                    Reply-To
                  </button>
                )}
              </div>
            }
          />

          {showCc && (
            <RecipientChipInput
              id="compose-cc"
              label="Cc"
              values={draft.cc}
              draftText={ccDraftText}
              members={members}
              disabled={sending}
              placeholder="CC recipients"
              onDraftChange={setCcDraftText}
              onValuesChange={(next) => updateField('cc', next)}
            />
          )}

          {showBcc && (
            <RecipientChipInput
              id="compose-bcc"
              label="Bcc"
              values={draft.bcc}
              draftText={bccDraftText}
              members={members}
              disabled={sending}
              placeholder="BCC recipients"
              onDraftChange={setBccDraftText}
              onValuesChange={(next) => updateField('bcc', next)}
            />
          )}

          {showReplyTo && (
            <div className="flex items-center gap-2 border-b border-[var(--border)] px-4 py-2">
              <label
                htmlFor="compose-reply-to"
                className="w-14 shrink-0 text-[12px] text-[var(--fg-muted)]"
              >
                Reply-To
              </label>
              <input
                id="compose-reply-to"
                type="email"
                disabled={sending}
                value={draft.replyTo}
                onChange={(e) =>
                  onChange({ ...draft, replyTo: e.target.value, updatedAt: new Date().toISOString() })
                }
                placeholder="you@domain.com"
                className="min-w-0 flex-1 bg-transparent text-[13px] text-[var(--fg-primary)] placeholder:text-[var(--fg-placeholder)] focus:outline-none"
              />
            </div>
          )}

          <div className="flex items-center gap-2 border-b border-[var(--border)] px-4 py-2.5">
            <input
              id="compose-subject"
              type="text"
              maxLength={200}
              disabled={sending}
              value={draft.subject}
              onChange={(e) =>
                onChange({ ...draft, subject: e.target.value, updatedAt: new Date().toISOString() })
              }
              placeholder="Subject"
              aria-label="Subject"
              className="min-w-0 flex-1 bg-transparent text-[13.5px] font-medium text-[var(--fg-primary)] placeholder:font-normal placeholder:text-[var(--fg-placeholder)] focus:outline-none"
            />
            <div className="flex shrink-0 items-center rounded-md border border-[var(--border)] bg-[var(--bg-subtle)] p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setPreviewMode(false)}
                className={`rounded px-2 py-0.5 font-medium transition-colors ${
                  !previewMode
                    ? 'bg-[var(--bg-surface)] text-[var(--fg-primary)]'
                    : 'text-[var(--fg-muted)] hover:text-[var(--fg-primary)]'
                }`}
              >
                Write
              </button>
              <button
                type="button"
                onClick={() => setPreviewMode(true)}
                className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium transition-colors ${
                  previewMode
                    ? 'bg-[var(--bg-surface)] text-[var(--fg-primary)]'
                    : 'text-[var(--fg-muted)] hover:text-[var(--fg-primary)]'
                }`}
              >
                <Eye className="h-3 w-3" />
                Preview
              </button>
            </div>
          </div>

          {previewMode ? (
            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
              <div className="space-y-1 border-b border-[var(--border)] pb-3 text-[12px] text-[var(--fg-muted)]">
                <div>
                  To:{' '}
                  <span className="text-[var(--fg-primary)]">
                    {draft.to.length > 0 ? draft.to.join(', ') : 'No recipients yet'}
                  </span>
                </div>
                {draft.cc.length > 0 && (
                  <div>
                    Cc: <span className="text-[var(--fg-primary)]">{draft.cc.join(', ')}</span>
                  </div>
                )}
                {draft.bcc.length > 0 && (
                  <div>
                    Bcc: <span className="text-[var(--fg-primary)]">{draft.bcc.join(', ')}</span>
                  </div>
                )}
                <div>
                  Subject:{' '}
                  <span className="font-medium text-[var(--fg-primary)]">
                    {draft.subject.trim() || '(No subject)'}
                  </span>
                </div>
              </div>
              <div className="mt-4 max-w-[65ch] whitespace-pre-wrap break-words text-[13.5px] leading-[1.68] text-[var(--fg-primary)]">
                {draft.body.trim() || (
                  <span className="text-[var(--fg-muted)]">Your message preview will appear here.</span>
                )}
              </div>
            </div>
          ) : (
            <textarea
              ref={bodyRef}
              id="compose-body"
              maxLength={10000}
              autoFocus={draft.to.length > 0}
              disabled={sending}
              value={draft.body}
              onChange={(e) =>
                onChange({ ...draft, body: e.target.value, updatedAt: new Date().toISOString() })
              }
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                  e.preventDefault();
                  void resolveAndSend();
                }
              }}
              placeholder="Write your message…"
              aria-label="Message body"
              className="min-h-0 flex-1 resize-none bg-transparent px-4 py-3.5 text-[13.5px] leading-relaxed text-[var(--fg-primary)] placeholder:text-[var(--fg-placeholder)] focus:outline-none"
            />
          )}

          {(error || overRecipientLimit) && (
            <div
              role="alert"
              aria-live="polite"
              className="flex items-center gap-2 border-t border-[var(--border)] bg-[var(--danger-soft)] px-4 py-2 text-[12px] text-[var(--danger)]"
            >
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span>
                {error ||
                  `You can send to at most ${MAX_RECIPIENTS_PER_SEND} unique recipients at once.`}
              </span>
            </div>
          )}

          {/* Footer Toolbar */}
          <div className="flex shrink-0 items-center justify-between gap-2 border-t border-[var(--border)] bg-[var(--bg-surface)] px-4 py-2.5">
            <div className="flex items-center gap-1.5">
              <Button
                type="submit"
                variant="primary"
                size="sm"
                leftIcon={
                  sending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Send className="h-3.5 w-3.5" />
                  )
                }
                disabled={sending || overRecipientLimit || (!configured && canFetchRemote)}
                title="Send (⌘/Ctrl + Enter)"
              >
                {sending ? 'Sending…' : 'Send'}
              </Button>

              <div ref={templatesRef} className="relative">
                <IconButton
                  label="Insert template"
                  size="sm"
                  disabled={sending}
                  onClick={() => {
                    setTeamPickerOpen(false);
                    setTemplatesOpen((prev) => !prev);
                  }}
                >
                  <FileText className="h-4 w-4" />
                </IconButton>

                {templatesOpen && (
                  <div className="absolute bottom-full left-0 z-30 mb-1.5 w-60 overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] py-1 shadow-popover">
                    <div className="border-b border-[var(--border)] px-3 py-1.5 text-[11px] font-medium text-[var(--fg-muted)]">
                      Insert template
                    </div>
                    {availableTemplates.map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => applyTemplate(tpl)}
                        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[12.5px] text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]"
                      >
                        <span className="truncate">{tpl.name}</span>
                        {draft.subject === tpl.subject && (
                          <Check className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {members.length > 0 && (
                <div ref={teamPickerRef} className="relative">
                  <IconButton
                    label="Add team recipients"
                    size="sm"
                    disabled={sending}
                    onClick={() => {
                      setTemplatesOpen(false);
                      setTeamPickerOpen((prev) => !prev);
                    }}
                  >
                    <Users className="h-4 w-4" />
                  </IconButton>

                  {teamPickerOpen && (
                    <div className="absolute bottom-full left-0 z-30 mb-1.5 w-64 overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] py-1 shadow-popover">
                      <div className="border-b border-[var(--border)] px-3 py-1.5 text-[11px] font-medium text-[var(--fg-muted)]">
                        Quick-add team
                      </div>
                      <button
                        type="button"
                        onClick={() => addTeamMembers(members.map((m) => m.email))}
                        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[12.5px] font-medium text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]"
                      >
                        <span>All team members</span>
                        <span className="font-mono text-[11px] text-[var(--fg-muted)] tabular-nums">
                          {members.length}
                        </span>
                      </button>
                      {roleGroups.length > 1 && (
                        <>
                          <div className="my-1 border-t border-[var(--border)]" />
                          {roleGroups.map(([role, list]) => (
                            <button
                              key={role}
                              type="button"
                              onClick={() => addTeamMembers(list.map((m) => m.email))}
                              className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-[12px] text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
                            >
                              <span className="truncate">Role: {role}</span>
                              <span className="font-mono text-[11px] text-[var(--fg-muted)] tabular-nums">
                                {list.length}
                              </span>
                            </button>
                          ))}
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}

              {signature.trim() && (
                <IconButton
                  label="Insert signature"
                  size="sm"
                  disabled={sending}
                  onClick={insertSignature}
                >
                  <PenLine className="h-4 w-4" />
                </IconButton>
              )}

              {!configured && canFetchRemote && !loadingStatus ? (
                <span className="ml-1 text-[11.5px] text-[var(--fg-muted)]">
                  RESEND_API_KEY required
                </span>
              ) : (
                <span className="ml-1 hidden text-[11px] text-[var(--fg-muted)] sm:inline">
                  ⌘↵
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              {draft.body.length > 0 && (
                <span className="hidden font-mono text-[11px] text-[var(--fg-muted)] tabular-nums sm:inline">
                  {draft.body.length}
                </span>
              )}
              <IconButton
                label="Discard draft"
                variant="danger"
                size="sm"
                disabled={sending}
                onClick={onDiscard}
              >
                <Trash2 className="h-4 w-4" />
              </IconButton>
            </div>
          </div>
        </form>
      )}
    </div>
  );
}
