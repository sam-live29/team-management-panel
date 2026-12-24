import React, { useMemo, useState } from 'react';
import { Plus, Search, Trash2 } from 'lucide-react';
import { ActiveRoute, PRIORITY_META, PlaneStoreState, Priority, WorkItem } from '../types/plane';
import { formatShortDate } from '../utils/planeLogic';
import { PriorityIcon, StateIcon } from './Icons';
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  IconButton,
  Input,
  PageHeader,
  Select,
  Tabs,
} from './ui';

interface YourWorkViewProps {
  store: PlaneStoreState;
  onNavigate: (route: ActiveRoute) => void;
  onSelectWorkItem: (id: string) => void;
  onUpdateState: (workItemId: string, stateId: string) => void;
  onUpdatePriority?: (workItemId: string, priority: Priority) => void;
  onDeleteWorkItem?: (workItemId: string) => void;
  onOpenNewWorkItem?: () => void;
}

type TabKey = 'assigned' | 'created' | 'subscribed';

export function YourWorkView({
  store,
  onNavigate,
  onSelectWorkItem,
  onUpdateState,
  onUpdatePriority,
  onDeleteWorkItem,
  onOpenNewWorkItem,
}: YourWorkViewProps) {
  const [tab, setTab] = useState<TabKey>('assigned');
  const [search, setSearch] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<'all' | Priority>('all');
  const [hideCompleted, setHideCompleted] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<WorkItem | null>(null);

  const currentUser =
    store.members.find((m) => m.id === store.workspace.currentUserId) ?? store.members[0];

  const assigned = currentUser
    ? store.workItems.filter((w) => w.assigneeIds.includes(currentUser.id))
    : [];
  const created = currentUser
    ? store.workItems.filter((w) => w.createdById === currentUser.id)
    : [];
  const subscribed = currentUser
    ? store.workItems.filter((w) => w.subscribedIds.includes(currentUser.id))
    : [];

  const baseItems = tab === 'assigned' ? assigned : tab === 'created' ? created : subscribed;
  const projectMap = new Map(store.projects.map((p) => [p.id, p]));
  const stateMap = new Map(store.states.map((s) => [s.id, s]));

  const visibleItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return baseItems.filter((item) => {
      if (priorityFilter !== 'all' && item.priority !== priorityFilter) return false;
      if (hideCompleted) {
        const grp = stateMap.get(item.stateId)?.group;
        if (grp === 'completed' || grp === 'cancelled') return false;
      }
      if (q) {
        const proj = projectMap.get(item.projectId);
        const key = `${proj?.identifier ?? ''}-${item.sequenceId}`.toLowerCase();
        if (!item.title.toLowerCase().includes(q) && !key.includes(q)) return false;
      }
      return true;
    });
  }, [baseItems, priorityFilter, hideCompleted, search, stateMap, projectMap]);

  const hasFilters = Boolean(search.trim()) || priorityFilter !== 'all' || hideCompleted;

  return (
    <div className="mx-auto w-full max-w-[1160px] space-y-5 px-5 py-7 sm:px-8 animate-fade-in">
      <PageHeader
        title="Your Work"
        description={
          currentUser
            ? `Items assigned to, created by, or subscribed to by ${currentUser.name}.`
            : 'Track tasks assigned to or created by your account.'
        }
        actions={
          onOpenNewWorkItem && store.projects.length > 0 ? (
            <Button variant="primary" size="sm" onClick={onOpenNewWorkItem}>
              <Plus className="h-3.5 w-3.5" />
              New work item
            </Button>
          ) : undefined
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs
          ariaLabel="Your work categories"
          value={tab}
          onChange={setTab}
          items={[
            { key: 'assigned', label: 'Assigned', count: assigned.length },
            { key: 'created', label: 'Created', count: created.length },
            { key: 'subscribed', label: 'Subscribed', count: subscribed.length },
          ]}
        />

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-44 sm:w-52">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--fg-muted)]" />
            <Input
              inputSize="sm"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search items..."
              aria-label="Search your work"
              className="pl-8"
            />
          </div>
          <div className="w-[144px]">
            <Select
              aria-label="Filter by priority"
              selectSize="sm"
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value as 'all' | Priority)}
            >
              <option value="all">Priority: All</option>
              {(Object.keys(PRIORITY_META) as Priority[]).map((p) => (
                <option key={p} value={p}>
                  {PRIORITY_META[p].label}
                </option>
              ))}
            </Select>
          </div>
          <Button
            variant={hideCompleted ? 'secondary' : 'ghost'}
            size="sm"
            onClick={() => setHideCompleted((v) => !v)}
          >
            {hideCompleted ? 'Showing open' : 'Hide completed'}
          </Button>
        </div>
      </div>

      {visibleItems.length === 0 ? (
        <EmptyState
          title={baseItems.length === 0 ? 'No work items here yet' : 'No matching work items'}
          description={
            baseItems.length === 0
              ? 'Items matching this category will appear automatically.'
              : 'Adjust your search, priority filter, or completed toggle.'
          }
          action={
            hasFilters ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setSearch('');
                  setPriorityFilter('all');
                  setHideCompleted(false);
                }}
              >
                Reset filters
              </Button>
            ) : undefined
          }
        />
      ) : (
        <Card className="divide-y divide-[var(--border)] overflow-hidden">
          {visibleItems.map((item) => {
            const proj = projectMap.get(item.projectId);
            const st = stateMap.get(item.stateId);
            const projStates = store.states
              .filter((s) => s.projectId === item.projectId)
              .sort((a, b) => a.order - b.order);

            return (
              <div
                key={item.id}
                className="flex min-h-[44px] flex-wrap items-center gap-3 px-4 py-2 transition-colors hover:bg-[var(--bg-hover)] sm:flex-nowrap"
              >
                <span className="w-16 shrink-0 font-mono text-[11px] text-[var(--fg-muted)] tabular-nums">
                  {proj?.identifier}-{item.sequenceId}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onNavigate({
                      kind: 'project',
                      projectId: item.projectId,
                      section: 'work-items',
                    });
                    onSelectWorkItem(item.id);
                  }}
                  className="min-w-0 flex-1 truncate text-left text-[13px] font-medium text-[var(--fg-primary)] hover:underline"
                >
                  {item.title}
                </button>
                <div className="flex shrink-0 items-center gap-2.5">
                  <div className="flex items-center gap-1.5">
                    {st && <StateIcon group={st.group} color={st.color} size={13} />}
                    <select
                      aria-label={`State for ${item.title}`}
                      value={item.stateId}
                      onChange={(e) => onUpdateState(item.id, e.target.value)}
                      className="rounded border border-transparent bg-transparent py-0.5 text-[12px] text-[var(--fg-secondary)] hover:border-[var(--border)] focus:border-[var(--border-focus)] focus:outline-none"
                    >
                      {projStates.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex items-center gap-1">
                    <PriorityIcon priority={item.priority} />
                    {onUpdatePriority && (
                      <select
                        aria-label={`Priority for ${item.title}`}
                        value={item.priority}
                        onChange={(e) => onUpdatePriority(item.id, e.target.value as Priority)}
                        className="rounded border border-transparent bg-transparent py-0.5 text-[12px] text-[var(--fg-secondary)] hover:border-[var(--border)] focus:border-[var(--border-focus)] focus:outline-none"
                      >
                        {(Object.keys(PRIORITY_META) as Priority[]).map((p) => (
                          <option key={p} value={p}>
                            {PRIORITY_META[p].label}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                  <span className="hidden w-16 text-right font-mono text-[11px] text-[var(--fg-muted)] tabular-nums sm:inline">
                    {formatShortDate(item.targetDate)}
                  </span>
                  {onDeleteWorkItem && (
                    <IconButton
                      size="xs"
                      variant="danger"
                      label={`Delete ${item.title}`}
                      onClick={() => setDeleteTarget(item)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </IconButton>
                  )}
                </div>
              </div>
            );
          })}
        </Card>
      )}

      <ConfirmDialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget && onDeleteWorkItem) onDeleteWorkItem(deleteTarget.id);
        }}
        title="Delete work item"
        description={`Delete "${deleteTarget?.title ?? ''}"? This cannot be undone.`}
        confirmLabel="Delete"
      />
    </div>
  );
}
