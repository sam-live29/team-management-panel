import React, { useEffect, useState } from 'react';
import { CheckSquare, Copy, Plus, Send, Trash2, X } from 'lucide-react';
import {
  PRIORITY_META,
  Priority,
  PlaneStoreState,
  Project,
  WorkItem,
} from '../types/plane';
import { formatRelativeTime } from '../utils/planeLogic';
import { MemberAvatar, PriorityIcon, StateIcon } from './Icons';
import { Button, ConfirmDialog, Drawer, IconButton, Input, Select, Textarea } from './ui';

interface WorkItemDetailDrawerProps {
  item: WorkItem | null;
  project: Project | null;
  store: PlaneStoreState;
  onClose: () => void;
  onUpdate: (id: string, patch: Partial<WorkItem>) => void;
  onDelete: (id: string) => void;
  onDuplicate: (id: string) => void;
  onAddSubItem: (workItemId: string, title: string) => void;
  onToggleSubItem: (workItemId: string, subItemId: string) => void;
  onDeleteSubItem: (workItemId: string, subItemId: string) => void;
  onAddComment: (workItemId: string, body: string) => void;
}

export function WorkItemDetailDrawer({
  item,
  project,
  store,
  onClose,
  onUpdate,
  onDelete,
  onDuplicate,
  onAddSubItem,
  onToggleSubItem,
  onDeleteSubItem,
  onAddComment,
}: WorkItemDetailDrawerProps) {
  const [titleDraft, setTitleDraft] = useState('');
  const [descDraft, setDescDraft] = useState('');
  const [newSubTitle, setNewSubTitle] = useState('');
  const [commentDraft, setCommentDraft] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (item) {
      setTitleDraft(item.title);
      setDescDraft(item.description);
      setConfirmDelete(false);
    }
  }, [item?.id]);

  if (!item || !project) return null;

  const projectStates = store.states
    .filter((s) => s.projectId === project.id)
    .sort((a, b) => a.order - b.order);
  const projectLabels = store.labels.filter((l) => l.projectId === project.id);
  const projectCycles = store.cycles.filter((c) => c.projectId === project.id);
  const projectModules = store.modules.filter((m) => m.projectId === project.id);
  const memberMap = new Map(store.members.map((m) => [m.id, m]));
  const currentState = projectStates.find((s) => s.id === item.stateId);

  const toggleAssignee = (memberId: string) => {
    const exists = item.assigneeIds.includes(memberId);
    onUpdate(item.id, {
      assigneeIds: exists
        ? item.assigneeIds.filter((id) => id !== memberId)
        : [...item.assigneeIds, memberId],
    });
  };

  const toggleLabel = (labelId: string) => {
    const exists = item.labelIds.includes(labelId);
    onUpdate(item.id, {
      labelIds: exists
        ? item.labelIds.filter((id) => id !== labelId)
        : [...item.labelIds, labelId],
    });
  };

  const toggleModule = (moduleId: string) => {
    const exists = item.moduleIds.includes(moduleId);
    onUpdate(item.id, {
      moduleIds: exists
        ? item.moduleIds.filter((id) => id !== moduleId)
        : [...item.moduleIds, moduleId],
    });
  };

  return (
    <>
      <Drawer
        open={!!item}
        onClose={onClose}
        ariaLabel={`${project.identifier}-${item.sequenceId} details`}
        maxWidthClass="max-w-[900px]"
      >
        {/* Top bar */}
        <div className="flex h-12 shrink-0 items-center justify-between border-b border-[var(--border)] px-5">
          <div className="flex items-center gap-2 text-[12px] text-[var(--fg-muted)]">
            <span className="font-medium text-[var(--fg-primary)]">{project.name}</span>
            <span aria-hidden="true">/</span>
            <span className="font-mono tabular-nums">
              {project.identifier}-{item.sequenceId}
            </span>
          </div>
          <div className="flex items-center gap-1">
            <IconButton label="Duplicate work item" onClick={() => onDuplicate(item.id)}>
              <Copy className="h-3.5 w-3.5" />
            </IconButton>
            <IconButton
              label="Delete work item"
              variant="danger"
              onClick={() => setConfirmDelete(true)}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </IconButton>
            <IconButton label="Close work item detail" onClick={onClose} className="ml-1">
              <X className="h-4 w-4" />
            </IconButton>
          </div>
        </div>

        {/* Body */}
        <div className="flex flex-1 flex-col overflow-hidden md:flex-row">
          <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
            <div>
              <input
                type="text"
                aria-label="Work item title"
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onBlur={() => {
                  const trimmed = titleDraft.trim();
                  if (trimmed && trimmed !== item.title) {
                    onUpdate(item.id, { title: trimmed });
                  } else {
                    setTitleDraft(item.title);
                  }
                }}
                className="w-full bg-transparent font-display text-[20px] font-semibold tracking-tight text-[var(--fg-primary)] focus:outline-none"
              />
              <textarea
                aria-label="Work item description"
                rows={4}
                value={descDraft}
                onChange={(e) => setDescDraft(e.target.value)}
                onBlur={() => {
                  if (descDraft !== item.description) {
                    onUpdate(item.id, { description: descDraft });
                  }
                }}
                placeholder="Add description..."
                className="mt-3 w-full resize-y rounded-md border border-transparent bg-transparent py-1 text-[13px] leading-relaxed text-[var(--fg-secondary)] placeholder:text-[var(--fg-placeholder)] transition-colors hover:border-[var(--border)] focus:border-[var(--border-focus)] focus:bg-[var(--bg-subtle)] focus:px-3 focus:outline-none"
              />
            </div>

            {/* Sub-items */}
            <section className="border-t border-[var(--border)] pt-5">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="flex items-center gap-2 text-[12px] font-semibold text-[var(--fg-primary)]">
                  <CheckSquare className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                  Sub-items
                  <span className="font-mono font-normal text-[var(--fg-muted)] tabular-nums">
                    {item.subItems.filter((s) => s.completed).length}/{item.subItems.length}
                  </span>
                </h3>
              </div>

              <div className="space-y-1.5">
                {item.subItems.map((sub) => (
                  <div
                    key={sub.id}
                    className="group flex items-center gap-2.5 rounded-md border border-[var(--border)] bg-[var(--bg-subtle)] px-3 py-1.5"
                  >
                    <input
                      type="checkbox"
                      checked={sub.completed}
                      onChange={() => onToggleSubItem(item.id, sub.id)}
                      aria-label={`Mark ${sub.title} ${sub.completed ? 'incomplete' : 'complete'}`}
                      className="h-3.5 w-3.5 rounded border-[var(--border-strong)] accent-[#171717] dark:accent-[#ededed]"
                    />
                    <span
                      className={`flex-1 text-[12px] ${
                        sub.completed
                          ? 'text-[var(--fg-muted)] line-through'
                          : 'text-[var(--fg-primary)]'
                      }`}
                    >
                      {sub.title}
                    </span>
                    <button
                      type="button"
                      onClick={() => onDeleteSubItem(item.id, sub.id)}
                      aria-label={`Delete sub-item ${sub.title}`}
                      className="text-[var(--fg-muted)] opacity-0 transition-opacity group-hover:opacity-100 hover:text-[var(--danger)]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newSubTitle.trim()) return;
                  onAddSubItem(item.id, newSubTitle);
                  setNewSubTitle('');
                }}
                className="mt-2.5 flex items-center gap-2"
              >
                <Input
                  type="text"
                  inputSize="sm"
                  value={newSubTitle}
                  onChange={(e) => setNewSubTitle(e.target.value)}
                  placeholder="Add a sub-item..."
                  className="flex-1"
                />
                <Button type="submit" variant="secondary" size="sm" disabled={!newSubTitle.trim()}>
                  <Plus className="h-3.5 w-3.5" />
                  Add
                </Button>
              </form>
            </section>

            {/* Activity & Comments */}
            <section className="border-t border-[var(--border)] pt-5">
              <h3 className="mb-3 text-[12px] font-semibold text-[var(--fg-primary)]">Activity</h3>
              <div className="space-y-3">
                {item.comments.length === 0 ? (
                  <p className="text-[12px] text-[var(--fg-muted)]">No activity yet.</p>
                ) : (
                  item.comments.map((entry) => {
                    const author = memberMap.get(entry.authorId) ?? store.members[0];
                    if (entry.kind === 'activity') {
                      return (
                        <div
                          key={entry.id}
                          className="flex items-center gap-2 text-[12px] text-[var(--fg-muted)]"
                        >
                          <MemberAvatar member={author} size="xs" />
                          <span>
                            <strong className="font-medium text-[var(--fg-secondary)]">
                              {author.name}
                            </strong>{' '}
                            {entry.body}
                          </span>
                          <span className="font-mono text-[11px] tabular-nums">
                            · {formatRelativeTime(entry.createdAt)}
                          </span>
                        </div>
                      );
                    }
                    return (
                      <div
                        key={entry.id}
                        className="rounded-md border border-[var(--border)] bg-[var(--bg-subtle)] p-3"
                      >
                        <div className="flex items-center gap-2">
                          <MemberAvatar member={author} size="xs" />
                          <span className="text-[12px] font-medium text-[var(--fg-primary)]">
                            {author.name}
                          </span>
                          <span className="font-mono text-[11px] text-[var(--fg-muted)] tabular-nums">
                            {formatRelativeTime(entry.createdAt)}
                          </span>
                        </div>
                        <p className="mt-2 whitespace-pre-wrap text-[12px] leading-relaxed text-[var(--fg-secondary)]">
                          {entry.body}
                        </p>
                      </div>
                    );
                  })
                )}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!commentDraft.trim()) return;
                  onAddComment(item.id, commentDraft);
                  setCommentDraft('');
                }}
                className="mt-4 flex items-end gap-2"
              >
                <Textarea
                  rows={2}
                  value={commentDraft}
                  onChange={(e) => setCommentDraft(e.target.value)}
                  placeholder="Write a comment..."
                  className="flex-1 resize-none"
                />
                <Button type="submit" variant="primary" size="sm" disabled={!commentDraft.trim()}>
                  <Send className="h-3 w-3" />
                  Comment
                </Button>
              </form>
            </section>
          </div>

          {/* Properties Sidebar */}
          <aside className="w-full shrink-0 border-t border-[var(--border)] bg-[var(--bg-canvas)] p-5 md:w-[272px] md:overflow-y-auto md:border-l md:border-t-0">
            <h3 className="mb-4 text-[11px] font-medium text-[var(--fg-muted)]">Properties</h3>

            <div className="space-y-4 text-[12px]">
              <div>
                <label htmlFor="prop-state" className="mb-1.5 block text-[11px] text-[var(--fg-muted)]">
                  State
                </label>
                <div className="flex items-center gap-2 rounded-md border border-[var(--border)] bg-[var(--bg-surface)] px-2.5 h-8">
                  {currentState && (
                    <StateIcon group={currentState.group} color={currentState.color} size={13} />
                  )}
                  <select
                    id="prop-state"
                    value={item.stateId}
                    onChange={(e) => onUpdate(item.id, { stateId: e.target.value })}
                    className="w-full bg-transparent text-[12px] font-medium text-[var(--fg-primary)] focus:outline-none"
                  >
                    {projectStates.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="prop-priority" className="mb-1.5 block text-[11px] text-[var(--fg-muted)]">
                  Priority
                </label>
                <div className="flex items-center gap-2 rounded-md border border-[var(--border)] bg-[var(--bg-surface)] px-2.5 h-8">
                  <PriorityIcon priority={item.priority} size={12} />
                  <select
                    id="prop-priority"
                    value={item.priority}
                    onChange={(e) =>
                      onUpdate(item.id, { priority: e.target.value as Priority })
                    }
                    className="w-full bg-transparent text-[12px] font-medium text-[var(--fg-primary)] focus:outline-none"
                  >
                    {(['urgent', 'high', 'medium', 'low', 'none'] as Priority[]).map((p) => (
                      <option key={p} value={p}>
                        {PRIORITY_META[p].label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <span className="mb-1.5 block text-[11px] text-[var(--fg-muted)]">Assignees</span>
                <div className="space-y-1">
                  {store.members.map((m) => {
                    const active = item.assigneeIds.includes(m.id);
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => toggleAssignee(m.id)}
                        className={`flex w-full items-center gap-2 rounded-md border px-2 py-1.5 text-left transition-colors ${
                          active
                            ? 'border-[var(--border-focus)] bg-[var(--bg-hover)] text-[var(--fg-primary)]'
                            : 'border-[var(--border)] bg-[var(--bg-surface)] text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        <MemberAvatar member={m} size="xs" />
                        <span className="flex-1 truncate text-[12px] font-medium">{m.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="prop-start" className="mb-1.5 block text-[11px] text-[var(--fg-muted)]">
                    Start date
                  </label>
                  <Input
                    id="prop-start"
                    type="date"
                    inputSize="sm"
                    value={item.startDate ?? ''}
                    onChange={(e) => onUpdate(item.id, { startDate: e.target.value || null })}
                    className="px-2 font-mono text-[11px] tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="prop-target" className="mb-1.5 block text-[11px] text-[var(--fg-muted)]">
                    Target date
                  </label>
                  <Input
                    id="prop-target"
                    type="date"
                    inputSize="sm"
                    value={item.targetDate ?? ''}
                    onChange={(e) => onUpdate(item.id, { targetDate: e.target.value || null })}
                    className="px-2 font-mono text-[11px] tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="prop-estimate" className="mb-1.5 block text-[11px] text-[var(--fg-muted)]">
                  Estimate
                </label>
                <Select
                  id="prop-estimate"
                  selectSize="sm"
                  value={item.estimatePoint ?? ''}
                  onChange={(e) =>
                    onUpdate(item.id, {
                      estimatePoint: e.target.value ? Number(e.target.value) : null,
                    })
                  }
                  className="font-mono text-[12px] tabular-nums"
                >
                  <option value="">No estimate</option>
                  {[1, 2, 3, 5, 8, 13].map((pt) => (
                    <option key={pt} value={pt}>
                      {pt} points
                    </option>
                  ))}
                </Select>
              </div>

              <div>
                <label htmlFor="prop-cycle" className="mb-1.5 block text-[11px] text-[var(--fg-muted)]">
                  Cycle
                </label>
                <Select
                  id="prop-cycle"
                  selectSize="sm"
                  value={item.cycleId ?? ''}
                  onChange={(e) => onUpdate(item.id, { cycleId: e.target.value || null })}
                >
                  <option value="">No cycle</option>
                  {projectCycles.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </div>

              {projectModules.length > 0 && (
                <div>
                  <span className="mb-1.5 block text-[11px] text-[var(--fg-muted)]">Modules</span>
                  <div className="flex flex-wrap gap-1.5">
                    {projectModules.map((mod) => {
                      const active = item.moduleIds.includes(mod.id);
                      return (
                        <button
                          key={mod.id}
                          type="button"
                          onClick={() => toggleModule(mod.id)}
                          className={`rounded-md border px-2 py-1 text-[11px] transition-colors ${
                            active
                              ? 'border-[var(--border-focus)] bg-[var(--bg-hover)] font-medium text-[var(--fg-primary)]'
                              : 'border-[var(--border)] bg-[var(--bg-surface)] text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
                          }`}
                        >
                          {mod.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {projectLabels.length > 0 && (
                <div>
                  <span className="mb-1.5 block text-[11px] text-[var(--fg-muted)]">Labels</span>
                  <div className="flex flex-wrap gap-1.5">
                    {projectLabels.map((lbl) => {
                      const active = item.labelIds.includes(lbl.id);
                      return (
                        <button
                          key={lbl.id}
                          type="button"
                          onClick={() => toggleLabel(lbl.id)}
                          className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] transition-colors ${
                            active
                              ? 'border-[var(--border-focus)] bg-[var(--bg-hover)] font-medium text-[var(--fg-primary)]'
                              : 'border-[var(--border)] bg-[var(--bg-surface)] text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
                          }`}
                        >
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: lbl.color }}
                            aria-hidden="true"
                          />
                          {lbl.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </aside>
        </div>
      </Drawer>

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => {
          onDelete(item.id);
          onClose();
        }}
        title="Delete work item"
        description={`Are you sure you want to delete "${item.title}" (${project.identifier}-${item.sequenceId})? This action cannot be undone.`}
        confirmLabel="Delete"
      />
    </>
  );
}
