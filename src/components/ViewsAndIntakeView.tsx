import React, { useState } from 'react';
import {
  ArrowRight,
  Check,
  Clock,
  Copy,
  Inbox,
  Pencil,
  Plus,
  RotateCcw,
  Star,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  EMPTY_FILTERS,
  GroupByOption,
  IntakeItem,
  IntakeStatus,
  LayoutType,
  PRIORITY_META,
  PlaneStoreState,
  Priority,
  Project,
  SavedView,
} from '../types/plane';
import { countActiveFilters, formatRelativeTime } from '../utils/planeLogic';
import { PriorityIcon } from './Icons';
import {
  Button,
  Card,
  ConfirmDialog,
  Dialog,
  EmptyState,
  Field,
  IconButton,
  Input,
  PageHeader,
  SegmentedControl,
  Select,
  Textarea,
} from './ui';

interface ViewsViewProps {
  store: PlaneStoreState;
  project: Project;
  onApplyView: (view: SavedView) => void;
  onCreateView: (input: Omit<SavedView, 'id' | 'createdById' | 'createdAt'>) => void;
  onUpdateView: (viewId: string, patch: Partial<SavedView>) => void;
  onDuplicateView: (viewId: string) => void;
  onToggleFavorite: (viewId: string) => void;
  onDeleteView: (viewId: string) => void;
}

export function ViewsView({
  store,
  project,
  onApplyView,
  onCreateView,
  onUpdateView,
  onDuplicateView,
  onToggleFavorite,
  onDeleteView,
}: ViewsViewProps) {
  const [deleteTarget, setDeleteTarget] = useState<SavedView | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingView, setEditingView] = useState<SavedView | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [layout, setLayout] = useState<LayoutType>('list');
  const [groupBy, setGroupBy] = useState<GroupByOption>('state');
  const [error, setError] = useState('');

  const projectViews = store.views.filter((v) => v.projectId === project.id);

  const openCreate = () => {
    setEditingView(null);
    setName('');
    setDescription('');
    setLayout('list');
    setGroupBy('state');
    setError('');
    setDialogOpen(true);
  };

  const openEdit = (view: SavedView) => {
    setEditingView(view);
    setName(view.name);
    setDescription(view.description);
    setLayout(view.layout);
    setGroupBy(view.groupBy);
    setError('');
    setDialogOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('View name is required.');
      return;
    }
    if (editingView) {
      onUpdateView(editingView.id, {
        name: name.trim(),
        description: description.trim(),
        layout,
        groupBy,
      });
    } else {
      onCreateView({
        projectId: project.id,
        name: name.trim(),
        description: description.trim(),
        filters: { ...EMPTY_FILTERS },
        layout,
        groupBy,
        isFavorite: false,
      });
    }
    setDialogOpen(false);
  };

  return (
    <div className="mx-auto w-full max-w-[1160px] space-y-6 px-5 py-7 sm:px-8 animate-fade-in">
      <PageHeader
        title="Views"
        description={`Saved filter presets and layouts for ${project.name}.`}
        actions={
          <Button variant="primary" size="sm" onClick={openCreate}>
            <Plus className="h-3.5 w-3.5" />
            New view
          </Button>
        }
      />

      {projectViews.length === 0 ? (
        <EmptyState
          title="No saved views yet"
          description='Create a view preset above, or apply filters in Work Items and click "Save View".'
          action={
            <Button variant="primary" size="sm" onClick={openCreate}>
              <Plus className="h-3.5 w-3.5" />
              New view
            </Button>
          }
        />
      ) : (
        <Card className="divide-y divide-[var(--border)] overflow-hidden">
          {projectViews.map((view) => {
            const filterCount = countActiveFilters(view.filters);
            return (
              <div
                key={view.id}
                className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5 transition-colors hover:bg-[var(--bg-hover)]"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onApplyView(view)}
                      className="font-display text-[13px] font-semibold text-[var(--fg-primary)] hover:underline"
                    >
                      {view.name}
                    </button>
                    <span className="text-[11px] text-[var(--fg-muted)] capitalize">
                      · {view.layout}
                    </span>
                    <span className="text-[11px] text-[var(--fg-muted)] tabular-nums">
                      · {filterCount} {filterCount === 1 ? 'filter' : 'filters'}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[12px] text-[var(--fg-secondary)]">
                    {view.description || `Grouped by ${view.groupBy}`}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <IconButton
                    size="sm"
                    label={`Favorite ${view.name}`}
                    onClick={() => onToggleFavorite(view.id)}
                  >
                    <Star
                      className={`h-3.5 w-3.5 ${
                        view.isFavorite ? 'fill-[var(--fg-primary)] text-[var(--fg-primary)]' : ''
                      }`}
                    />
                  </IconButton>
                  <IconButton
                    size="sm"
                    label={`Edit ${view.name}`}
                    onClick={() => openEdit(view)}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </IconButton>
                  <IconButton
                    size="sm"
                    label={`Duplicate ${view.name}`}
                    onClick={() => onDuplicateView(view.id)}
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </IconButton>
                  <IconButton
                    size="sm"
                    variant="danger"
                    label={`Delete ${view.name}`}
                    onClick={() => setDeleteTarget(view)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </IconButton>
                  <Button
                    variant="secondary"
                    size="xs"
                    className="ml-1"
                    onClick={() => onApplyView(view)}
                  >
                    Open
                    <ArrowRight className="h-3 w-3" />
                  </Button>
                </div>
              </div>
            );
          })}
        </Card>
      )}

      <Dialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        title={editingView ? 'Edit view' : 'Create view'}
        description={
          editingView
            ? 'Update the name, description, layout, or grouping for this saved view.'
            : `Save a reusable layout and grouping preset for ${project.name}.`
        }
        size="md"
        onSubmit={handleSubmit}
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setDialogOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" type="submit">
              {editingView ? 'Save changes' : 'Create view'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="View name" htmlFor="vw-name" error={error}>
            <Input
              id="vw-name"
              autoFocus
              hasError={!!error}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError('');
              }}
              placeholder="e.g. High Priority Board"
            />
          </Field>
          <Field label="Description" htmlFor="vw-desc" hint="Optional">
            <Textarea
              id="vw-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What this preset shows"
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Layout" htmlFor="vw-layout">
              <Select
                id="vw-layout"
                value={layout}
                onChange={(e) => setLayout(e.target.value as LayoutType)}
              >
                <option value="list">List</option>
                <option value="kanban">Kanban</option>
                <option value="spreadsheet">Spreadsheet</option>
                <option value="calendar">Calendar</option>
                <option value="gantt">Gantt</option>
              </Select>
            </Field>
            <Field label="Group by" htmlFor="vw-group">
              <Select
                id="vw-group"
                value={groupBy}
                onChange={(e) => setGroupBy(e.target.value as GroupByOption)}
              >
                <option value="state">State</option>
                <option value="priority">Priority</option>
                <option value="cycle">Cycle</option>
                <option value="module">Module</option>
                <option value="assignee">Assignee</option>
                <option value="none">None</option>
              </Select>
            </Field>
          </div>
        </div>
      </Dialog>

      <ConfirmDialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && onDeleteView(deleteTarget.id)}
        title="Delete view"
        description={`Delete saved view "${deleteTarget?.name ?? ''}"? Work items are unaffected.`}
        confirmLabel="Delete view"
      />
    </div>
  );
}

interface IntakeViewProps {
  store: PlaneStoreState;
  project: Project;
  onCreateIntake: (input: {
    projectId: string;
    title: string;
    description: string;
    priority: Priority;
    source: IntakeItem['source'];
    submittedBy: string;
  }) => void;
  onDeleteIntake: (intakeId: string) => void;
  onAccept: (intakeId: string) => void;
  onUpdateStatus: (intakeId: string, status: IntakeStatus) => void;
  onOpenWorkItem: (workItemId: string) => void;
}

export function IntakeView({
  store,
  project,
  onCreateIntake,
  onDeleteIntake,
  onAccept,
  onUpdateStatus,
  onOpenWorkItem,
}: IntakeViewProps) {
  const projectIntake = store.intakeItems.filter((i) => i.projectId === project.id);
  const [statusFilter, setStatusFilter] = useState<'all' | IntakeStatus>('pending');
  const [selectedId, setSelectedId] = useState<string | null>(
    projectIntake.find((i) => i.status === 'pending')?.id ?? projectIntake[0]?.id ?? null
  );
  const [createOpen, setCreateOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<IntakeItem | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<Priority>('medium');
  const [source, setSource] = useState<IntakeItem['source']>('Support');
  const [submittedBy, setSubmittedBy] = useState('');
  const [error, setError] = useState('');

  const visible = projectIntake.filter((i) =>
    statusFilter === 'all' ? true : i.status === statusFilter
  );
  const selected = visible.find((i) => i.id === selectedId) ?? visible[0] ?? null;

  const openCreate = () => {
    setTitle('');
    setDescription('');
    setPriority('medium');
    setSource('Support');
    const me = store.members.find((m) => m.id === store.workspace.currentUserId);
    setSubmittedBy(me?.name ?? '');
    setError('');
    setCreateOpen(true);
  };

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('Title is required.');
      return;
    }
    onCreateIntake({
      projectId: project.id,
      title: title.trim(),
      description: description.trim(),
      priority,
      source,
      submittedBy: submittedBy.trim() || 'Team Member',
    });
    setStatusFilter('pending');
    setCreateOpen(false);
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--bg-surface)] px-5 py-2.5 sm:px-6">
        <div className="flex items-center gap-2">
          <Inbox className="h-4 w-4 text-[var(--fg-muted)]" />
          <h1 className="font-display text-[14px] font-semibold text-[var(--fg-primary)]">
            Intake
          </h1>
          <span className="text-[12px] text-[var(--fg-muted)] tabular-nums">
            · {projectIntake.filter((i) => i.status === 'pending').length} pending
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl
            ariaLabel="Filter intake status"
            value={statusFilter}
            onChange={setStatusFilter}
            items={[
              { key: 'pending', label: 'Pending' },
              { key: 'accepted', label: 'Accepted' },
              { key: 'snoozed', label: 'Snoozed' },
              { key: 'declined', label: 'Declined' },
              { key: 'all', label: 'All' },
            ]}
          />
          <Button variant="primary" size="sm" onClick={openCreate}>
            <Plus className="h-3.5 w-3.5" />
            Add item
          </Button>
        </div>
      </div>

      <div className="flex flex-1 flex-col overflow-hidden md:flex-row">
        <div className="w-full shrink-0 overflow-y-auto border-b border-[var(--border)] bg-[var(--bg-surface)] md:w-[340px] md:border-b-0 md:border-r">
          {visible.length === 0 ? (
            <div className="px-6 py-12 text-center text-[12px] text-[var(--fg-muted)]">
              No {statusFilter === 'all' ? '' : statusFilter} intake items in {project.name}.
            </div>
          ) : (
            <div className="divide-y divide-[var(--border)]">
              {visible.map((item) => {
                const active = selected?.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedId(item.id)}
                    className={`block w-full px-4 py-3 text-left transition-colors ${
                      active ? 'bg-[var(--bg-hover)]' : 'hover:bg-[var(--bg-hover)]/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--fg-muted)]">
                      <span>
                        {item.source} · {item.status}
                      </span>
                      <span className="font-mono tabular-nums">
                        {formatRelativeTime(item.submittedAt)}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-2">
                      <PriorityIcon priority={item.priority} size={12} />
                      <span className="truncate text-[13px] font-medium text-[var(--fg-primary)]">
                        {item.title}
                      </span>
                    </div>
                    <div className="mt-0.5 truncate text-[11px] text-[var(--fg-muted)]">
                      From {item.submittedBy}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          {!selected ? (
            <div className="flex h-full items-center justify-center text-[13px] text-[var(--fg-muted)]">
              Select an intake item to review.
            </div>
          ) : (
            <div className="max-w-2xl space-y-5 animate-fade-in">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-[var(--fg-muted)]">
                    <span>{selected.source}</span>
                    <span aria-hidden="true">·</span>
                    <span>Submitted by {selected.submittedBy}</span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1">
                      <PriorityIcon priority={selected.priority} size={12} />
                      {PRIORITY_META[selected.priority].label}
                    </span>
                  </div>
                  <h2 className="mt-2 font-display text-[20px] font-semibold tracking-tight text-[var(--fg-primary)]">
                    {selected.title}
                  </h2>
                </div>
                <IconButton
                  size="sm"
                  variant="danger"
                  label={`Delete ${selected.title}`}
                  onClick={() => setDeleteTarget(selected)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </IconButton>
              </div>

              <div className="rounded-md border border-[var(--border)] bg-[var(--bg-surface)] p-4 text-[13px] leading-relaxed text-[var(--fg-secondary)]">
                {selected.description || 'No additional description provided.'}
              </div>

              {selected.status === 'accepted' && selected.convertedWorkItemId ? (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-[var(--border)] bg-[var(--bg-surface)] p-4">
                  <span className="text-[12px] font-medium text-[var(--fg-primary)]">
                    Accepted and added to {project.name} Work Items.
                  </span>
                  <Button
                    variant="secondary"
                    size="xs"
                    onClick={() => onOpenWorkItem(selected.convertedWorkItemId!)}
                  >
                    Open work item
                    <ArrowRight className="h-3 w-3" />
                  </Button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Button variant="primary" size="sm" onClick={() => onAccept(selected.id)}>
                    <Check className="h-3.5 w-3.5" />
                    Accept into project
                  </Button>
                  {selected.status !== 'pending' && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => onUpdateStatus(selected.id, 'pending')}
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Restore to pending
                    </Button>
                  )}
                  {selected.status !== 'snoozed' && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => onUpdateStatus(selected.id, 'snoozed')}
                    >
                      <Clock className="h-3.5 w-3.5" />
                      Snooze
                    </Button>
                  )}
                  {selected.status !== 'declined' && (
                    <Button
                      variant="dangerOutline"
                      size="sm"
                      onClick={() => onUpdateStatus(selected.id, 'declined')}
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      Decline
                    </Button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <Dialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Add intake item"
        description={`Submit a new request or bug report into ${project.name}'s triage queue.`}
        size="md"
        onSubmit={handleCreate}
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" type="submit">
              Submit item
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="Title" htmlFor="in-title" error={error}>
            <Input
              id="in-title"
              autoFocus
              hasError={!!error}
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (error) setError('');
              }}
              placeholder="e.g. Support SSO logout redirect"
            />
          </Field>
          <Field label="Description" htmlFor="in-desc" hint="Optional">
            <Textarea
              id="in-desc"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Steps to reproduce or request details"
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Priority" htmlFor="in-priority">
              <Select
                id="in-priority"
                value={priority}
                onChange={(e) => setPriority(e.target.value as Priority)}
              >
                {(Object.keys(PRIORITY_META) as Priority[]).map((p) => (
                  <option key={p} value={p}>
                    {PRIORITY_META[p].label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Source" htmlFor="in-source">
              <Select
                id="in-source"
                value={source}
                onChange={(e) => setSource(e.target.value as IntakeItem['source'])}
              >
                <option value="Support">Support</option>
                <option value="Email">Email</option>
                <option value="Slack">Slack</option>
                <option value="GitHub">GitHub</option>
              </Select>
            </Field>
          </div>
          <Field label="Submitted by" htmlFor="in-by">
            <Input
              id="in-by"
              value={submittedBy}
              onChange={(e) => setSubmittedBy(e.target.value)}
              placeholder="Requester name or email"
            />
          </Field>
        </div>
      </Dialog>

      <ConfirmDialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            onDeleteIntake(deleteTarget.id);
            if (selectedId === deleteTarget.id) setSelectedId(null);
          }
        }}
        title="Delete intake item"
        description={`Delete "${deleteTarget?.title ?? ''}" from Intake?`}
        confirmLabel="Delete item"
      />
    </div>
  );
}
