import React, { useEffect, useState } from 'react';
import { BookOpen, Eye, Lock, Pencil, Plus, Star, Trash2, Unlock } from 'lucide-react';
import { PageDoc, PlaneStoreState, Project } from '../types/plane';
import { formatRelativeTime } from '../utils/planeLogic';
import { Button, ConfirmDialog, EmptyState, IconButton, SegmentedControl } from './ui';

interface PagesViewProps {
  store: PlaneStoreState;
  project: Project;
  initialPageId?: string;
  onCreatePage: (projectId: string, title?: string, content?: string) => PageDoc;
  onUpdatePage: (pageId: string, patch: Partial<PageDoc>) => void;
  onDeletePage: (pageId: string) => void;
  onCreateWorkItemFromPage: (title: string, description: string) => void;
}

function renderMarkdownPreview(
  content: string,
  onToggleChecklist: (lineIndex: number) => void
) {
  const lines = content.split('\n');
  return (
    <div className="space-y-2.5 text-[14px] leading-relaxed text-[var(--fg-secondary)]">
      {lines.map((line, idx) => {
        if (line.startsWith('# ')) {
          return (
            <h1
              key={idx}
              className="pt-2 font-display text-[24px] font-semibold tracking-tight text-[var(--fg-primary)]"
            >
              {line.slice(2)}
            </h1>
          );
        }
        if (line.startsWith('## ')) {
          return (
            <h2
              key={idx}
              className="pt-3 font-display text-[18px] font-semibold text-[var(--fg-primary)]"
            >
              {line.slice(3)}
            </h2>
          );
        }
        if (line.startsWith('- [x] ') || line.startsWith('- [ ] ')) {
          const checked = line.startsWith('- [x] ');
          return (
            <label key={idx} className="flex cursor-pointer select-none items-start gap-2.5">
              <input
                type="checkbox"
                checked={checked}
                onChange={() => onToggleChecklist(idx)}
                className="mt-1 h-3.5 w-3.5 rounded border-[var(--border-strong)] accent-[#171717] dark:accent-[#ededed]"
              />
              <span
                className={
                  checked ? 'text-[var(--fg-muted)] line-through' : 'text-[var(--fg-primary)]'
                }
              >
                {line.slice(6)}
              </span>
            </label>
          );
        }
        if (line.startsWith('- ')) {
          return (
            <div key={idx} className="flex items-start gap-2.5 pl-1">
              <span className="mt-2.5 h-1 w-1 shrink-0 rounded-full bg-[var(--fg-muted)]" />
              <span>{line.slice(2)}</span>
            </div>
          );
        }
        if (/^\d+\.\s/.test(line)) {
          return (
            <p key={idx} className="pl-1 text-[var(--fg-secondary)]">
              {line}
            </p>
          );
        }
        if (line.trim() === '') return <div key={idx} className="h-1" />;
        return <p key={idx}>{line}</p>;
      })}
    </div>
  );
}

export function PagesView({
  store,
  project,
  initialPageId,
  onCreatePage,
  onUpdatePage,
  onDeletePage,
  onCreateWorkItemFromPage,
}: PagesViewProps) {
  const projectPages = store.pages.filter((p) => p.projectId === project.id && !p.isArchived);
  const [selectedId, setSelectedId] = useState<string | null>(
    initialPageId ?? projectPages[0]?.id ?? null
  );
  const [mode, setMode] = useState<'edit' | 'preview'>('preview');
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (initialPageId && projectPages.some((p) => p.id === initialPageId)) {
      setSelectedId(initialPageId);
    } else if (!selectedId || !projectPages.some((p) => p.id === selectedId)) {
      setSelectedId(projectPages[0]?.id ?? null);
    }
  }, [initialPageId, project.id, projectPages.length]);

  const activePage = projectPages.find((p) => p.id === selectedId) ?? projectPages[0] ?? null;

  const handleToggleChecklistLine = (lineIdx: number) => {
    if (!activePage || activePage.isLocked) return;
    const lines = activePage.content.split('\n');
    const target = lines[lineIdx];
    if (!target) return;
    if (target.startsWith('- [x] ')) {
      lines[lineIdx] = '- [ ] ' + target.slice(6);
    } else if (target.startsWith('- [ ] ')) {
      lines[lineIdx] = '- [x] ' + target.slice(6);
    }
    onUpdatePage(activePage.id, { content: lines.join('\n') });
  };

  return (
    <div className="flex h-full flex-col overflow-hidden md:flex-row">
      <aside className="flex w-full shrink-0 flex-col border-b border-[var(--border)] bg-[var(--bg-surface)] md:w-[248px] md:border-b-0 md:border-r">
        <div className="flex h-12 items-center justify-between border-b border-[var(--border)] px-4">
          <div className="flex items-center gap-2 text-[12px] font-semibold text-[var(--fg-primary)]">
            <BookOpen className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
            Pages
          </div>
          <Button
            variant="secondary"
            size="xs"
            onClick={() => {
              const doc = onCreatePage(project.id, 'Untitled page', '# Untitled page\n\nStart writing...');
              setSelectedId(doc.id);
              setMode('edit');
            }}
          >
            <Plus className="h-3 w-3" />
            New
          </Button>
        </div>

        <div className="flex-1 space-y-0.5 overflow-y-auto p-2">
          {projectPages.length === 0 ? (
            <div className="px-3 py-8 text-center text-[12px] text-[var(--fg-muted)]">
              No pages yet.
            </div>
          ) : (
            projectPages.map((pg) => {
              const active = activePage?.id === pg.id;
              return (
                <button
                  key={pg.id}
                  type="button"
                  onClick={() => setSelectedId(pg.id)}
                  className={`flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left transition-colors ${
                    active
                      ? 'bg-[var(--bg-hover)] font-medium text-[var(--fg-primary)]'
                      : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                  }`}
                >
                  <span className="min-w-0 flex-1 truncate text-[12.5px]">{pg.title}</span>
                  {pg.isFavorite && (
                    <Star className="h-3 w-3 shrink-0 fill-[var(--fg-primary)] text-[var(--fg-primary)]" />
                  )}
                  {pg.isLocked && <Lock className="h-3 w-3 shrink-0 text-[var(--fg-muted)]" />}
                </button>
              );
            })
          )}
        </div>
      </aside>

      <div className="flex flex-1 flex-col overflow-hidden bg-[var(--bg-canvas)]">
        {!activePage ? (
          <div className="flex h-full items-center justify-center p-6">
            <EmptyState
              icon={BookOpen}
              title="No page selected"
              description="Capture specifications, runbooks, and meeting notes alongside your project."
              action={
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    const doc = onCreatePage(
                      project.id,
                      'Getting Started',
                      '# Getting Started\n\n- [ ] Outline project milestones'
                    );
                    setSelectedId(doc.id);
                    setMode('edit');
                  }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Create first page
                </Button>
              }
            />
          </div>
        ) : (
          <>
            <div className="flex h-12 flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--bg-surface)] px-5">
              <div className="flex items-center gap-2 text-[12px] text-[var(--fg-muted)]">
                <span className="font-mono tabular-nums">
                  Updated {formatRelativeTime(activePage.updatedAt)}
                </span>
                {activePage.isLocked && (
                  <span className="text-[var(--fg-secondary)]">· Locked</span>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <SegmentedControl
                  ariaLabel="Page editor mode"
                  value={mode}
                  onChange={setMode}
                  items={[
                    { key: 'preview', label: 'Read', icon: Eye },
                    { key: 'edit', label: 'Edit', icon: Pencil, disabled: activePage.isLocked },
                  ]}
                />

                <Button
                  variant="secondary"
                  size="xs"
                  className="hidden sm:inline-flex"
                  onClick={() =>
                    onCreateWorkItemFromPage(
                      `Follow up: ${activePage.title}`,
                      activePage.content.slice(0, 320)
                    )
                  }
                >
                  Convert to work item
                </Button>

                <IconButton
                  label={activePage.isFavorite ? 'Remove favorite' : 'Favorite page'}
                  onClick={() =>
                    onUpdatePage(activePage.id, { isFavorite: !activePage.isFavorite })
                  }
                >
                  <Star
                    className={`h-3.5 w-3.5 ${
                      activePage.isFavorite
                        ? 'fill-[var(--fg-primary)] text-[var(--fg-primary)]'
                        : ''
                    }`}
                  />
                </IconButton>

                <IconButton
                  label={activePage.isLocked ? 'Unlock page' : 'Lock page'}
                  onClick={() => {
                    const nextLocked = !activePage.isLocked;
                    onUpdatePage(activePage.id, { isLocked: nextLocked });
                    if (nextLocked) setMode('preview');
                  }}
                >
                  {activePage.isLocked ? (
                    <Lock className="h-3.5 w-3.5" />
                  ) : (
                    <Unlock className="h-3.5 w-3.5" />
                  )}
                </IconButton>

                <IconButton
                  variant="danger"
                  label={`Delete ${activePage.title}`}
                  onClick={() => setConfirmDelete(true)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </IconButton>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-8 sm:px-12">
              <div className="mx-auto max-w-[740px] space-y-5">
                <input
                  type="text"
                  disabled={activePage.isLocked}
                  aria-label="Page title"
                  value={activePage.title}
                  onChange={(e) => onUpdatePage(activePage.id, { title: e.target.value })}
                  className="w-full bg-transparent font-display text-[28px] font-semibold tracking-tight text-[var(--fg-primary)] focus:outline-none disabled:opacity-90"
                />

                {mode === 'edit' && !activePage.isLocked ? (
                  <textarea
                    aria-label="Page content"
                    rows={18}
                    value={activePage.content}
                    onChange={(e) => onUpdatePage(activePage.id, { content: e.target.value })}
                    placeholder="Write using # headings, - bullets, and - [ ] checklists..."
                    className="w-full resize-none rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] p-4 font-mono text-[12px] leading-relaxed text-[var(--fg-primary)] focus:border-[var(--border-focus)] focus:outline-none"
                  />
                ) : (
                  <div className="pt-1">
                    {renderMarkdownPreview(activePage.content, handleToggleChecklistLine)}
                  </div>
                )}
              </div>
            </div>

            <ConfirmDialog
              open={confirmDelete}
              onClose={() => setConfirmDelete(false)}
              onConfirm={() => onDeletePage(activePage.id)}
              title="Delete page"
              description={`Delete "${activePage.title}"? This action cannot be undone.`}
              confirmLabel="Delete page"
            />
          </>
        )}
      </div>
    </div>
  );
}
