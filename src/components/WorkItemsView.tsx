import React, { useMemo, useState } from 'react';
import {
  BookmarkPlus,
  Calendar as CalendarIcon,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Filter,
  GanttChartSquare,
  Kanban,
  List,
  MessageSquare,
  Plus,
  Search,
  SlidersHorizontal,
  Table2,
  X,
} from 'lucide-react';
import { TODAY_ISO } from '../data/seedData';
import {
  DEFAULT_DISPLAY,
  DisplayOptions,
  EMPTY_FILTERS,
  FilterState,
  GroupByOption,
  LayoutType,
  OrderByOption,
  PRIORITY_META,
  Priority,
  PlaneStoreState,
  Project,
  WorkItem,
} from '../types/plane';
import {
  computeGanttBounds,
  countActiveFilters,
  diffDaysIso,
  filterIssues,
  formatShortDate,
  getMonthCalendarCells,
  groupIssues,
  sortIssues,
} from '../utils/planeLogic';
import { AvatarStack, MemberAvatar, PriorityIcon, StateIcon } from './Icons';
import { Button, EmptyState, IconButton, Popover, SegmentedControl, Select } from './ui';

interface WorkItemsViewProps {
  store: PlaneStoreState;
  project: Project;
  initialFilters?: FilterState;
  initialLayout?: LayoutType;
  initialGroupBy?: GroupByOption;
  headerBadge?: string;
  onSelectWorkItem: (id: string) => void;
  onCreateWorkItemQuick: (payload: {
    projectId: string;
    title: string;
    stateId?: string;
    priority?: Priority;
    cycleId?: string | null;
    moduleIds?: string[];
  }) => void;
  onOpenNewWorkItemModal: (defaultStateId?: string) => void;
  onUpdateWorkItem: (id: string, patch: Partial<WorkItem>) => void;
  onSaveAsView: (filters: FilterState, layout: LayoutType, groupBy: GroupByOption) => void;
}

function getInitialMonth(iso: string): { year: number; month: number } {
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) {
    const now = new Date();
    return { year: now.getUTCFullYear(), month: now.getUTCMonth() };
  }
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() };
}

export function WorkItemsView({
  store,
  project,
  initialFilters,
  initialLayout = 'list',
  initialGroupBy = 'state',
  headerBadge,
  onSelectWorkItem,
  onCreateWorkItemQuick,
  onOpenNewWorkItemModal,
  onUpdateWorkItem,
  onSaveAsView,
}: WorkItemsViewProps) {
  const todayMonth = useMemo(() => getInitialMonth(TODAY_ISO), []);
  const [layout, setLayout] = useState<LayoutType>(initialLayout);
  const [filters, setFilters] = useState<FilterState>(initialFilters ?? EMPTY_FILTERS);
  const [display, setDisplay] = useState<DisplayOptions>({
    ...DEFAULT_DISPLAY,
    groupBy: initialGroupBy,
  });
  const [filterOpen, setFilterOpen] = useState(false);
  const [displayOpen, setDisplayOpen] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [quickAddGroup, setQuickAddGroup] = useState<string | null>(null);
  const [quickAddTitle, setQuickAddTitle] = useState('');
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverGroup, setDragOverGroup] = useState<string | null>(null);
  const [calendarMonth, setCalendarMonth] = useState<{ year: number; month: number }>(todayMonth);

  const projectStates = useMemo(
    () =>
      store.states
        .filter((s) => s.projectId === project.id)
        .sort((a, b) => a.order - b.order),
    [store.states, project.id]
  );
  const projectLabels = useMemo(
    () => store.labels.filter((l) => l.projectId === project.id),
    [store.labels, project.id]
  );
  const projectCycles = useMemo(
    () => store.cycles.filter((c) => c.projectId === project.id),
    [store.cycles, project.id]
  );
  const projectModules = useMemo(
    () => store.modules.filter((m) => m.projectId === project.id),
    [store.modules, project.id]
  );
  const projectItems = useMemo(
    () => store.workItems.filter((w) => w.projectId === project.id),
    [store.workItems, project.id]
  );

  const stateMap = useMemo(
    () => new Map(projectStates.map((s) => [s.id, s])),
    [projectStates]
  );
  const labelMap = useMemo(
    () => new Map(projectLabels.map((l) => [l.id, l])),
    [projectLabels]
  );
  const memberMap = useMemo(
    () => new Map(store.members.map((m) => [m.id, m])),
    [store.members]
  );

  const filteredAndSorted = useMemo(() => {
    const filtered = filterIssues(projectItems, filters, project.identifier);
    return sortIssues(filtered, display.orderBy);
  }, [projectItems, filters, project.identifier, display.orderBy]);

  const groups = useMemo(
    () =>
      groupIssues(
        filteredAndSorted,
        display.groupBy,
        projectStates,
        projectCycles,
        projectModules,
        store.members,
        display.showEmptyGroups
      ),
    [
      filteredAndSorted,
      display.groupBy,
      display.showEmptyGroups,
      projectStates,
      projectCycles,
      projectModules,
      store.members,
    ]
  );

  const activeFilterCount = countActiveFilters(filters);

  const toggleFilterId = (
    key: 'stateIds' | 'assigneeIds' | 'labelIds',
    value: string
  ) => {
    setFilters((prev) => {
      const exists = prev[key].includes(value);
      return {
        ...prev,
        [key]: exists ? prev[key].filter((v) => v !== value) : [...prev[key], value],
      };
    });
  };

  const togglePriorityFilter = (p: Priority) => {
    setFilters((prev) => {
      const exists = prev.priorities.includes(p);
      return {
        ...prev,
        priorities: exists ? prev.priorities.filter((v) => v !== p) : [...prev.priorities, p],
      };
    });
  };

  const submitQuickAdd = (groupKey: string, stateGroupHint?: string) => {
    const title = quickAddTitle.trim();
    if (!title) return;
    const payload: {
      projectId: string;
      title: string;
      stateId?: string;
      priority?: Priority;
      cycleId?: string | null;
      moduleIds?: string[];
    } = {
      projectId: project.id,
      title,
      cycleId: filters.cycleId,
      moduleIds: filters.moduleId ? [filters.moduleId] : [],
    };
    if (display.groupBy === 'state' && stateGroupHint) {
      payload.stateId = groupKey;
    } else if (display.groupBy === 'priority') {
      payload.priority = groupKey as Priority;
    } else if (display.groupBy === 'cycle' && groupKey !== 'no-cycle') {
      payload.cycleId = groupKey;
    } else if (display.groupBy === 'module' && groupKey !== 'no-module') {
      payload.moduleIds = [groupKey];
    }
    onCreateWorkItemQuick(payload);
    setQuickAddTitle('');
    setQuickAddGroup(null);
  };

  const handleDropOnGroup = (groupKey: string) => {
    if (!draggedId) return;
    if (display.groupBy === 'state') {
      onUpdateWorkItem(draggedId, { stateId: groupKey });
    } else if (display.groupBy === 'priority') {
      onUpdateWorkItem(draggedId, { priority: groupKey as Priority });
    } else if (display.groupBy === 'cycle') {
      onUpdateWorkItem(draggedId, { cycleId: groupKey === 'no-cycle' ? null : groupKey });
    } else if (display.groupBy === 'module') {
      onUpdateWorkItem(draggedId, {
        moduleIds: groupKey === 'no-module' ? [] : [groupKey],
      });
    } else if (display.groupBy === 'assignee') {
      onUpdateWorkItem(draggedId, {
        assigneeIds: groupKey === 'unassigned' ? [] : [groupKey],
      });
    }
    setDraggedId(null);
    setDragOverGroup(null);
  };

  const calendarCells = useMemo(
    () =>
      getMonthCalendarCells(
        calendarMonth.year,
        calendarMonth.month,
        filteredAndSorted,
        TODAY_ISO
      ),
    [calendarMonth, filteredAndSorted]
  );

  const monthLabel = new Date(
    Date.UTC(calendarMonth.year, calendarMonth.month, 1)
  ).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

  const ganttBounds = useMemo(
    () => computeGanttBounds(filteredAndSorted, TODAY_ISO),
    [filteredAndSorted]
  );

  const ganttDays = useMemo(() => {
    const arr: string[] = [];
    const base = new Date(`${ganttBounds.startIso}T00:00:00Z`);
    for (let i = 0; i <= ganttBounds.totalDays; i++) {
      const d = new Date(base.getTime());
      d.setUTCDate(base.getUTCDate() + i);
      arr.push(d.toISOString().slice(0, 10));
    }
    return arr;
  }, [ganttBounds]);

  const ganttDayWidth = 34;

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Toolbar */}
      <div className="flex flex-col gap-2.5 border-b border-[var(--border)] bg-[var(--bg-surface)] px-4 py-2.5 sm:px-6 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            {headerBadge && (
              <span className="truncate text-[12px] font-medium text-[var(--fg-secondary)]">
                {headerBadge}
              </span>
            )}

            <SegmentedControl<LayoutType>
              ariaLabel="Work item layout"
              value={layout}
              onChange={setLayout}
              items={[
                { key: 'list', label: 'List', icon: List, hideLabelOnMobile: true },
                { key: 'kanban', label: 'Board', icon: Kanban, hideLabelOnMobile: true },
                { key: 'spreadsheet', label: 'Table', icon: Table2, hideLabelOnMobile: true },
                { key: 'calendar', label: 'Calendar', icon: CalendarIcon, hideLabelOnMobile: true },
                { key: 'gantt', label: 'Timeline', icon: GanttChartSquare, hideLabelOnMobile: true },
              ]}
            />

            <span className="hidden font-mono text-[12px] text-[var(--fg-muted)] tabular-nums md:inline">
              {filteredAndSorted.length} {filteredAndSorted.length === 1 ? 'item' : 'items'}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1 xl:flex-none">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--fg-muted)]" />
            <input
              type="text"
              value={filters.search}
              onChange={(e) => setFilters((prev) => ({ ...prev, search: e.target.value }))}
              placeholder="Filter items..."
              aria-label="Filter work items"
              className="h-8 w-full rounded-md border border-[var(--border)] bg-[var(--bg-surface)] pl-8 pr-2.5 text-[12px] text-[var(--fg-primary)] placeholder:text-[var(--fg-placeholder)] transition-colors hover:border-[var(--border-strong)] focus:border-[var(--border-focus)] focus:outline-none xl:w-44 xl:focus:w-52"
            />
          </div>

          {/* Filter popover */}
          <Popover
            open={filterOpen}
            onClose={() => setFilterOpen(false)}
            align="right"
            widthClass="w-72"
            anchor={
              <Button
                variant="secondary"
                size="sm"
                aria-expanded={filterOpen}
                onClick={() => {
                  setFilterOpen((v) => !v);
                  setDisplayOpen(false);
                }}
                className={
                  activeFilterCount > 0
                    ? 'border-[var(--fg-primary)] bg-[var(--bg-subtle)]'
                    : ''
                }
              >
                <Filter className="h-3.5 w-3.5" />
                <span>Filters</span>
                {activeFilterCount > 0 && (
                  <span className="font-mono text-[11px] tabular-nums text-[var(--fg-primary)]">
                    {activeFilterCount}
                  </span>
                )}
              </Button>
            }
          >
            <div className="flex items-center justify-between border-b border-[var(--border)] px-3.5 py-2.5">
              <span className="text-[12px] font-semibold text-[var(--fg-primary)]">Filters</span>
              <div className="flex items-center gap-2">
                {activeFilterCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setFilters(EMPTY_FILTERS)}
                    className="text-[11px] font-medium text-[var(--fg-secondary)] hover:text-[var(--fg-primary)] hover:underline"
                  >
                    Clear all
                  </button>
                )}
                <IconButton label="Close filters" size="sm" onClick={() => setFilterOpen(false)}>
                  <X className="h-3.5 w-3.5" />
                </IconButton>
              </div>
            </div>

            <div className="max-h-[60vh] space-y-3.5 overflow-y-auto p-3.5">
              <div>
                <div className="mb-1.5 text-[11px] font-medium text-[var(--fg-muted)]">State</div>
                <div className="flex flex-wrap gap-1.5">
                  {projectStates.map((st) => {
                    const active = filters.stateIds.includes(st.id);
                    return (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => toggleFilterId('stateIds', st.id)}
                        className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[12px] transition-colors ${
                          active
                            ? 'border-[var(--fg-primary)] bg-[var(--bg-subtle)] text-[var(--fg-primary)] font-medium'
                            : 'border-[var(--border)] text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        <StateIcon group={st.group} color={st.color} size={12} />
                        {st.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="mb-1.5 text-[11px] font-medium text-[var(--fg-muted)]">
                  Priority
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(['urgent', 'high', 'medium', 'low', 'none'] as Priority[]).map((p) => {
                    const active = filters.priorities.includes(p);
                    return (
                      <button
                        key={p}
                        type="button"
                        onClick={() => togglePriorityFilter(p)}
                        className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[12px] transition-colors ${
                          active
                            ? 'border-[var(--fg-primary)] bg-[var(--bg-subtle)] text-[var(--fg-primary)] font-medium'
                            : 'border-[var(--border)] text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        <PriorityIcon priority={p} size={12} />
                        {PRIORITY_META[p].label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="mb-1.5 text-[11px] font-medium text-[var(--fg-muted)]">
                  Assignee
                </div>
                <div className="space-y-0.5">
                  {store.members.map((m) => {
                    const active = filters.assigneeIds.includes(m.id);
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => toggleFilterId('assigneeIds', m.id)}
                        className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-[12px] transition-colors ${
                          active
                            ? 'bg-[var(--bg-subtle)] text-[var(--fg-primary)] font-medium'
                            : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        <MemberAvatar member={m} size="xs" />
                        <span className="flex-1 truncate text-left">{m.name}</span>
                        {active && <Check className="h-3.5 w-3.5 text-[var(--fg-primary)]" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              {projectLabels.length > 0 && (
                <div>
                  <div className="mb-1.5 text-[11px] font-medium text-[var(--fg-muted)]">
                    Labels
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {projectLabels.map((lbl) => {
                      const active = filters.labelIds.includes(lbl.id);
                      return (
                        <button
                          key={lbl.id}
                          type="button"
                          onClick={() => toggleFilterId('labelIds', lbl.id)}
                          className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[12px] transition-colors ${
                            active
                              ? 'border-[var(--fg-primary)] bg-[var(--bg-subtle)] text-[var(--fg-primary)] font-medium'
                              : 'border-[var(--border)] text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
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

              {projectCycles.length > 0 && (
                <div>
                  <label
                    htmlFor="filter-cycle-select"
                    className="mb-1.5 block text-[11px] font-medium text-[var(--fg-muted)]"
                  >
                    Cycle
                  </label>
                  <Select
                    id="filter-cycle-select"
                    selectSize="sm"
                    value={filters.cycleId ?? ''}
                    onChange={(e) =>
                      setFilters((prev) => ({ ...prev, cycleId: e.target.value || null }))
                    }
                  >
                    <option value="">All cycles</option>
                    {projectCycles.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </Select>
                </div>
              )}
            </div>
          </Popover>

          {/* Display popover */}
          <Popover
            open={displayOpen}
            onClose={() => setDisplayOpen(false)}
            align="right"
            widthClass="w-64"
            anchor={
              <Button
                variant="secondary"
                size="sm"
                aria-expanded={displayOpen}
                onClick={() => {
                  setDisplayOpen((v) => !v);
                  setFilterOpen(false);
                }}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Display</span>
              </Button>
            }
          >
            <div className="flex items-center justify-between border-b border-[var(--border)] px-3.5 py-2.5">
              <span className="text-[12px] font-semibold text-[var(--fg-primary)]">
                Display options
              </span>
              <IconButton
                label="Close display options"
                size="sm"
                onClick={() => setDisplayOpen(false)}
              >
                <X className="h-3.5 w-3.5" />
              </IconButton>
            </div>

            <div className="space-y-3 p-3.5">
              <div>
                <label
                  htmlFor="display-group-by"
                  className="mb-1 block text-[11px] font-medium text-[var(--fg-muted)]"
                >
                  Group by
                </label>
                <Select
                  id="display-group-by"
                  selectSize="sm"
                  value={display.groupBy}
                  onChange={(e) =>
                    setDisplay((prev) => ({
                      ...prev,
                      groupBy: e.target.value as GroupByOption,
                    }))
                  }
                >
                  <option value="state">State</option>
                  <option value="priority">Priority</option>
                  <option value="cycle">Cycle</option>
                  <option value="module">Module</option>
                  <option value="assignee">Assignee</option>
                  <option value="none">None</option>
                </Select>
              </div>

              <div>
                <label
                  htmlFor="display-order-by"
                  className="mb-1 block text-[11px] font-medium text-[var(--fg-muted)]"
                >
                  Order by
                </label>
                <Select
                  id="display-order-by"
                  selectSize="sm"
                  value={display.orderBy}
                  onChange={(e) =>
                    setDisplay((prev) => ({
                      ...prev,
                      orderBy: e.target.value as OrderByOption,
                    }))
                  }
                >
                  <option value="sequence_id">ID (Sequence)</option>
                  <option value="priority">Priority</option>
                  <option value="target_date">Target date</option>
                  <option value="updated_at">Last updated</option>
                  <option value="estimate_point">Estimate points</option>
                  <option value="name">Title (A–Z)</option>
                </Select>
              </div>

              <label className="flex cursor-pointer items-center justify-between pt-0.5 text-[12px] text-[var(--fg-secondary)]">
                <span>Show empty groups</span>
                <input
                  type="checkbox"
                  checked={display.showEmptyGroups}
                  onChange={(e) =>
                    setDisplay((prev) => ({
                      ...prev,
                      showEmptyGroups: e.target.checked,
                    }))
                  }
                  className="h-3.5 w-3.5 rounded border-[var(--border-strong)] accent-[var(--fg-primary)]"
                />
              </label>
            </div>
          </Popover>

          <Button
            variant="secondary"
            size="sm"
            onClick={() => onSaveAsView(filters, layout, display.groupBy)}
            title="Save current filters as View"
            className="hidden md:inline-flex"
          >
            <BookmarkPlus className="h-3.5 w-3.5" />
            Save View
          </Button>

          <Button
            variant="primary"
            size="sm"
            onClick={() => onOpenNewWorkItemModal()}
          >
            <Plus className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Add item</span>
            <span className="sm:hidden">Add</span>
          </Button>
        </div>
      </div>

      {/* Main content area */}
      <div className="flex-1 overflow-auto bg-[var(--bg-canvas)]">
        {filteredAndSorted.length === 0 && activeFilterCount > 0 ? (
          <div className="p-6">
            <EmptyState
              icon={Filter}
              title="No work items match the current filters"
              description="Try clearing a filter or create a new work item."
              action={
                <Button variant="secondary" size="sm" onClick={() => setFilters(EMPTY_FILTERS)}>
                  Reset filters
                </Button>
              }
            />
          </div>
        ) : layout === 'list' ? (
          <div className="divide-y divide-[var(--border)]">
            {groups.map((group) => {
              const isCollapsed = !!collapsedGroups[group.key];
              return (
                <section key={group.key} data-testid={`list-group-${group.key}`}>
                  <div className="sticky top-0 z-10 flex items-center justify-between border-b border-[var(--border)] bg-[var(--bg-subtle)] px-4 py-2 sm:px-6">
                    <button
                      type="button"
                      onClick={() =>
                        setCollapsedGroups((prev) => ({
                          ...prev,
                          [group.key]: !prev[group.key],
                        }))
                      }
                      aria-expanded={!isCollapsed}
                      className="flex items-center gap-2 text-left"
                    >
                      {isCollapsed ? (
                        <ChevronRight className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                      )}
                      {group.stateGroup ? (
                        <StateIcon group={group.stateGroup} color={group.color} size={14} />
                      ) : group.priority ? (
                        <PriorityIcon priority={group.priority} size={13} />
                      ) : (
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: group.color }}
                          aria-hidden="true"
                        />
                      )}
                      <span className="text-[12px] font-semibold text-[var(--fg-primary)]">
                        {group.label}
                      </span>
                      <span className="font-mono text-[11px] text-[var(--fg-muted)] tabular-nums">
                        {group.items.length}
                      </span>
                    </button>

                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => {
                        setQuickAddGroup(group.key);
                        setQuickAddTitle('');
                      }}
                      aria-label={`Quick add item to ${group.label}`}
                    >
                      <Plus className="h-3 w-3" />
                      Add
                    </Button>
                  </div>

                  {!isCollapsed && (
                    <div className="divide-y divide-[var(--border)] bg-[var(--bg-surface)]">
                      {group.items.map((item) => {
                        const st = stateMap.get(item.stateId);
                        const assignees = item.assigneeIds
                          .map((id) => memberMap.get(id))
                          .filter(Boolean) as typeof store.members;
                        const itemLabels = item.labelIds
                          .map((id) => labelMap.get(id))
                          .filter(Boolean);
                        const doneSubs = item.subItems.filter((s) => s.completed).length;
                        const commentCount = item.comments.filter((c) => c.kind === 'comment').length;

                        return (
                          <div
                            key={item.id}
                            className="group flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-[var(--bg-hover)] sm:px-6"
                          >
                            <span className="w-16 shrink-0 font-mono text-[11px] text-[var(--fg-muted)] tabular-nums">
                              {project.identifier}-{item.sequenceId}
                            </span>

                            <button
                              type="button"
                              onClick={() => onSelectWorkItem(item.id)}
                              className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                            >
                              {st && <StateIcon group={st.group} color={st.color} size={14} />}
                              <span className="truncate text-[13px] font-medium text-[var(--fg-primary)]">
                                {item.title}
                              </span>
                            </button>

                            <div className="hidden shrink-0 items-center gap-3 lg:flex">
                              {itemLabels.slice(0, 2).map(
                                (lbl) =>
                                  lbl && (
                                    <span
                                      key={lbl.id}
                                      className="inline-flex items-center gap-1.5 text-[11px] text-[var(--fg-muted)]"
                                    >
                                      <span
                                        className="h-2 w-2 rounded-full"
                                        style={{ backgroundColor: lbl.color }}
                                        aria-hidden="true"
                                      />
                                      {lbl.name}
                                    </span>
                                  )
                              )}
                            </div>

                            <div className="flex shrink-0 items-center gap-3">
                              {item.subItems.length > 0 && (
                                <span
                                  className="hidden items-center gap-1 font-mono text-[11px] text-[var(--fg-muted)] tabular-nums sm:inline-flex"
                                  title="Sub-items"
                                >
                                  <CheckSquare className="h-3 w-3" />
                                  {doneSubs}/{item.subItems.length}
                                </span>
                              )}
                              {commentCount > 0 && (
                                <span
                                  className="hidden items-center gap-1 font-mono text-[11px] text-[var(--fg-muted)] tabular-nums sm:inline-flex"
                                  title="Comments"
                                >
                                  <MessageSquare className="h-3 w-3" />
                                  {commentCount}
                                </span>
                              )}
                              <span className="flex w-4 justify-center">
                                <PriorityIcon priority={item.priority} />
                              </span>
                              <span className="hidden w-14 text-right font-mono text-[11px] text-[var(--fg-muted)] tabular-nums md:inline">
                                {formatShortDate(item.targetDate)}
                              </span>
                              <div className="hidden w-16 justify-end sm:flex">
                                <AvatarStack members={assignees} max={2} size="xs" />
                              </div>
                            </div>
                          </div>
                        );
                      })}

                      {quickAddGroup === group.key && (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            submitQuickAdd(group.key, group.stateGroup);
                          }}
                          className="flex items-center gap-2 bg-[var(--bg-subtle)] px-4 py-2 sm:px-6"
                        >
                          <input
                            autoFocus
                            type="text"
                            value={quickAddTitle}
                            onChange={(e) => setQuickAddTitle(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Escape') setQuickAddGroup(null);
                            }}
                            placeholder="Work item title..."
                            className="h-8 flex-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-[13px] text-[var(--fg-primary)] focus:border-[var(--border-focus)] focus:outline-none"
                          />
                          <Button type="submit" variant="primary" size="sm">
                            Add
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setQuickAddGroup(null)}
                          >
                            Cancel
                          </Button>
                        </form>
                      )}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        ) : layout === 'kanban' ? (
          <div className="flex h-full gap-3 overflow-x-auto p-4 sm:p-5">
            {groups.map((group) => {
              const isDropActive = dragOverGroup === group.key;
              return (
                <div
                  key={group.key}
                  data-testid={`kanban-col-${group.key}`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOverGroup(group.key);
                  }}
                  onDragLeave={() => setDragOverGroup((cur) => (cur === group.key ? null : cur))}
                  onDrop={(e) => {
                    e.preventDefault();
                    handleDropOnGroup(group.key);
                  }}
                  className={`flex w-[274px] shrink-0 flex-col rounded-lg border transition-colors ${
                    isDropActive
                      ? 'border-[var(--fg-primary)] bg-[var(--bg-hover)]'
                      : 'border-[var(--border)] bg-[var(--bg-subtle)]'
                  }`}
                >
                  <div className="flex items-center justify-between px-3 py-2.5">
                    <div className="flex min-w-0 items-center gap-2">
                      {group.stateGroup ? (
                        <StateIcon group={group.stateGroup} color={group.color} size={14} />
                      ) : group.priority ? (
                        <PriorityIcon priority={group.priority} size={13} />
                      ) : (
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: group.color }}
                          aria-hidden="true"
                        />
                      )}
                      <span className="truncate text-[12px] font-semibold text-[var(--fg-primary)]">
                        {group.label}
                      </span>
                      <span className="font-mono text-[11px] text-[var(--fg-muted)] tabular-nums">
                        {group.items.length}
                      </span>
                    </div>
                    <IconButton
                      label={`Add work item to ${group.label}`}
                      size="sm"
                      onClick={() => {
                        setQuickAddGroup(group.key);
                        setQuickAddTitle('');
                      }}
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </IconButton>
                  </div>

                  <div className="flex-1 space-y-2 overflow-y-auto px-2.5 pb-3">
                    {group.items.map((item) => {
                      const assignees = item.assigneeIds
                        .map((id) => memberMap.get(id))
                        .filter(Boolean) as typeof store.members;
                      const st = stateMap.get(item.stateId);
                      const doneSubs = item.subItems.filter((s) => s.completed).length;

                      return (
                        <article
                          key={item.id}
                          draggable
                          onDragStart={() => setDraggedId(item.id)}
                          onDragEnd={() => {
                            setDraggedId(null);
                            setDragOverGroup(null);
                          }}
                          className={`rounded-md border border-[var(--border)] bg-[var(--bg-surface)] p-3 transition-colors hover:border-[var(--border-strong)] ${
                            draggedId === item.id ? 'opacity-50' : ''
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--fg-muted)]">
                            <span className="font-mono tabular-nums">
                              {project.identifier}-{item.sequenceId}
                            </span>
                            {display.groupBy !== 'state' && st && (
                              <StateIcon group={st.group} color={st.color} size={13} />
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => onSelectWorkItem(item.id)}
                            className="mt-1.5 block w-full text-left text-[13px] font-medium leading-snug text-[var(--fg-primary)] hover:underline"
                          >
                            {item.title}
                          </button>

                          <div className="mt-3 flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 text-[11px] text-[var(--fg-muted)]">
                              <PriorityIcon priority={item.priority} size={13} />
                              {item.targetDate && (
                                <span className="font-mono tabular-nums">
                                  {formatShortDate(item.targetDate)}
                                </span>
                              )}
                              {item.subItems.length > 0 && (
                                <span className="font-mono tabular-nums">
                                  {doneSubs}/{item.subItems.length}
                                </span>
                              )}
                              {item.estimatePoint !== null && (
                                <span className="font-mono tabular-nums">
                                  {item.estimatePoint}pt
                                </span>
                              )}
                            </div>
                            <AvatarStack members={assignees} max={2} size="xs" />
                          </div>
                        </article>
                      );
                    })}

                    {quickAddGroup === group.key && (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          submitQuickAdd(group.key, group.stateGroup);
                        }}
                        className="rounded-md border border-[var(--fg-primary)] bg-[var(--bg-surface)] p-2.5"
                      >
                        <input
                          autoFocus
                          type="text"
                          value={quickAddTitle}
                          onChange={(e) => setQuickAddTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') setQuickAddGroup(null);
                          }}
                          placeholder="Work item title..."
                          className="w-full bg-transparent text-[12px] text-[var(--fg-primary)] placeholder:text-[var(--fg-placeholder)] focus:outline-none"
                        />
                        <div className="mt-2 flex items-center justify-end gap-1.5">
                          <Button
                            type="button"
                            variant="ghost"
                            size="xs"
                            onClick={() => setQuickAddGroup(null)}
                          >
                            Cancel
                          </Button>
                          <Button type="submit" variant="primary" size="xs">
                            Add
                          </Button>
                        </div>
                      </form>
                    )}

                    {group.items.length === 0 && quickAddGroup !== group.key && (
                      <div className="rounded-md border border-dashed border-[var(--border)] py-5 text-center text-[12px] text-[var(--fg-muted)]">
                        No items
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : layout === 'spreadsheet' ? (
          <div className="overflow-x-auto bg-[var(--bg-surface)]">
            <table className="w-full min-w-[780px] border-collapse text-left text-[12px]">
              <thead className="sticky top-0 z-10 border-b border-[var(--border)] bg-[var(--bg-subtle)] text-[11px] font-medium text-[var(--fg-muted)]">
                <tr>
                  <th className="w-24 px-4 py-2.5">ID</th>
                  <th className="px-4 py-2.5">Title</th>
                  <th className="w-36 px-3 py-2.5">State</th>
                  <th className="w-28 px-3 py-2.5">Priority</th>
                  <th className="w-32 px-3 py-2.5">Assignee</th>
                  <th className="w-32 px-3 py-2.5">Target Date</th>
                  <th className="w-24 px-3 py-2.5 text-right">Estimate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {filteredAndSorted.map((item) => {
                  const st = stateMap.get(item.stateId);
                  const assignees = item.assigneeIds
                    .map((id) => memberMap.get(id))
                    .filter(Boolean) as typeof store.members;
                  return (
                    <tr key={item.id} className="transition-colors hover:bg-[var(--bg-hover)]">
                      <td className="px-4 py-2 font-mono text-[var(--fg-muted)] tabular-nums">
                        {project.identifier}-{item.sequenceId}
                      </td>
                      <td className="px-4 py-2">
                        <button
                          type="button"
                          onClick={() => onSelectWorkItem(item.id)}
                          className="text-left text-[13px] font-medium text-[var(--fg-primary)] hover:underline"
                        >
                          {item.title}
                        </button>
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-1.5">
                          {st && <StateIcon group={st.group} color={st.color} size={13} />}
                          <select
                            aria-label={`State for ${item.title}`}
                            value={item.stateId}
                            onChange={(e) =>
                              onUpdateWorkItem(item.id, { stateId: e.target.value })
                            }
                            className="w-full rounded border border-transparent bg-transparent py-0.5 text-[12px] text-[var(--fg-secondary)] hover:border-[var(--border)] focus:border-[var(--border-focus)] focus:outline-none"
                          >
                            {projectStates.map((s) => (
                              <option
                                key={s.id}
                                value={s.id}
                                className="bg-[var(--bg-surface)] text-[var(--fg-primary)]"
                              >
                                {s.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-1.5">
                          <PriorityIcon priority={item.priority} size={12} />
                          <select
                            aria-label={`Priority for ${item.title}`}
                            value={item.priority}
                            onChange={(e) =>
                              onUpdateWorkItem(item.id, {
                                priority: e.target.value as Priority,
                              })
                            }
                            className="w-full rounded border border-transparent bg-transparent py-0.5 text-[12px] text-[var(--fg-secondary)] hover:border-[var(--border)] focus:border-[var(--border-focus)] focus:outline-none"
                          >
                            {(['urgent', 'high', 'medium', 'low', 'none'] as Priority[]).map(
                              (p) => (
                                <option
                                  key={p}
                                  value={p}
                                  className="bg-[var(--bg-surface)] text-[var(--fg-primary)]"
                                >
                                  {PRIORITY_META[p].label}
                                </option>
                              )
                            )}
                          </select>
                        </div>
                      </td>
                      <td className="px-3 py-2">
                        <AvatarStack members={assignees} max={3} size="xs" />
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="date"
                          aria-label={`Target date for ${item.title}`}
                          value={item.targetDate ?? ''}
                          onChange={(e) =>
                            onUpdateWorkItem(item.id, {
                              targetDate: e.target.value || null,
                            })
                          }
                          className="rounded border border-transparent bg-transparent font-mono text-[11px] text-[var(--fg-secondary)] tabular-nums hover:border-[var(--border)] focus:border-[var(--border-focus)] focus:outline-none"
                        />
                      </td>
                      <td className="px-3 py-2 text-right">
                        <select
                          aria-label={`Estimate for ${item.title}`}
                          value={item.estimatePoint ?? ''}
                          onChange={(e) =>
                            onUpdateWorkItem(item.id, {
                              estimatePoint: e.target.value ? Number(e.target.value) : null,
                            })
                          }
                          className="rounded border border-transparent bg-transparent text-right font-mono text-[12px] text-[var(--fg-secondary)] tabular-nums hover:border-[var(--border)] focus:border-[var(--border-focus)] focus:outline-none"
                        >
                          <option value="">—</option>
                          {[1, 2, 3, 5, 8, 13].map((pt) => (
                            <option
                              key={pt}
                              value={pt}
                              className="bg-[var(--bg-surface)] text-[var(--fg-primary)]"
                            >
                              {pt} pt
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : layout === 'calendar' ? (
          <div className="flex h-full flex-col p-4 sm:p-6">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-display text-[16px] font-semibold text-[var(--fg-primary)]">
                {monthLabel}
              </h2>
              <div className="flex items-center gap-1">
                <IconButton
                  label="Previous month"
                  size="sm"
                  onClick={() =>
                    setCalendarMonth((prev) =>
                      prev.month === 0
                        ? { year: prev.year - 1, month: 11 }
                        : { year: prev.year, month: prev.month - 1 }
                    )
                  }
                  className="border border-[var(--border)] bg-[var(--bg-surface)]"
                >
                  <ChevronLeft className="h-4 w-4" />
                </IconButton>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setCalendarMonth(todayMonth)}
                >
                  Today
                </Button>
                <IconButton
                  label="Next month"
                  size="sm"
                  onClick={() =>
                    setCalendarMonth((prev) =>
                      prev.month === 11
                        ? { year: prev.year + 1, month: 0 }
                        : { year: prev.year, month: prev.month + 1 }
                    )
                  }
                  className="border border-[var(--border)] bg-[var(--bg-surface)]"
                >
                  <ChevronRight className="h-4 w-4" />
                </IconButton>
              </div>
            </div>

            <div className="grid grid-cols-7 overflow-hidden rounded-lg border-l border-t border-[var(--border)]">
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => (
                <div
                  key={day}
                  className="border-b border-r border-[var(--border)] bg-[var(--bg-subtle)] px-2 py-1.5 text-center text-[11px] font-medium text-[var(--fg-muted)]"
                >
                  {day}
                </div>
              ))}
              {calendarCells.map((cell) => (
                <div
                  key={cell.iso}
                  className={`min-h-[104px] border-b border-r border-[var(--border)] p-1.5 ${
                    cell.inCurrentMonth ? 'bg-[var(--bg-surface)]' : 'bg-[var(--bg-subtle)]/60'
                  }`}
                >
                  <div className="mb-1 flex justify-end">
                    <span
                      className={`inline-flex h-6 w-6 items-center justify-center rounded-full font-mono text-[11px] tabular-nums ${
                        cell.isToday
                          ? 'bg-[var(--fg-primary)] font-semibold text-[var(--fg-inverse)]'
                          : cell.inCurrentMonth
                          ? 'text-[var(--fg-primary)]'
                          : 'text-[var(--fg-muted)]'
                      }`}
                    >
                      {cell.day}
                    </span>
                  </div>
                  <div className="space-y-1">
                    {cell.items.slice(0, 3).map((item) => {
                      const st = stateMap.get(item.stateId);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => onSelectWorkItem(item.id)}
                          className="flex w-full items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg-subtle)] px-1.5 py-0.5 text-left text-[11px] text-[var(--fg-primary)] transition-colors hover:border-[var(--border-strong)]"
                        >
                          {st && <StateIcon group={st.group} color={st.color} size={11} />}
                          <span className="truncate">{item.title}</span>
                        </button>
                      );
                    })}
                    {cell.items.length > 3 && (
                      <div className="px-1 font-mono text-[10px] text-[var(--fg-muted)] tabular-nums">
                        +{cell.items.length - 3} more
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex h-full flex-col overflow-auto bg-[var(--bg-surface)]">
            <div className="flex min-w-max">
              <div className="sticky left-0 z-20 w-[260px] shrink-0 border-r border-[var(--border)] bg-[var(--bg-surface)]">
                <div className="flex h-10 items-center border-b border-[var(--border)] bg-[var(--bg-subtle)] px-4 text-[11px] font-medium text-[var(--fg-muted)]">
                  Work Item
                </div>
                {filteredAndSorted.map((item) => {
                  const st = stateMap.get(item.stateId);
                  return (
                    <div
                      key={item.id}
                      className="flex h-11 items-center gap-2 border-b border-[var(--border)] px-4"
                    >
                      {st && <StateIcon group={st.group} color={st.color} size={13} />}
                      <button
                        type="button"
                        onClick={() => onSelectWorkItem(item.id)}
                        className="truncate text-left text-[12px] font-medium text-[var(--fg-primary)] hover:underline"
                      >
                        <span className="mr-1.5 font-mono text-[11px] text-[var(--fg-muted)] tabular-nums">
                          {project.identifier}-{item.sequenceId}
                        </span>
                        {item.title}
                      </button>
                    </div>
                  );
                })}
              </div>

              <div className="relative" style={{ width: ganttDays.length * ganttDayWidth }}>
                <div className="flex h-10 border-b border-[var(--border)] bg-[var(--bg-subtle)]">
                  {ganttDays.map((iso) => {
                    const d = new Date(`${iso}T00:00:00Z`);
                    const isToday = iso === TODAY_ISO;
                    const dayNum = d.getUTCDate();
                    const monthShort = d.toLocaleDateString('en-US', {
                      month: 'short',
                      timeZone: 'UTC',
                    });
                    return (
                      <div
                        key={iso}
                        style={{ width: ganttDayWidth }}
                        className={`flex shrink-0 flex-col items-center justify-center border-r border-[var(--border)] font-mono text-[10px] tabular-nums ${
                          isToday
                            ? 'bg-[var(--fg-primary)] font-semibold text-[var(--fg-inverse)]'
                            : 'text-[var(--fg-muted)]'
                        }`}
                      >
                        {dayNum === 1 || iso === ganttBounds.startIso ? (
                          <span className="text-[9px] leading-none">{monthShort}</span>
                        ) : null}
                        <span>{dayNum}</span>
                      </div>
                    );
                  })}
                </div>

                {(() => {
                  const todayOffset = diffDaysIso(ganttBounds.startIso, TODAY_ISO);
                  if (todayOffset < 0 || todayOffset > ganttBounds.totalDays) return null;
                  return (
                    <div
                      className="pointer-events-none absolute bottom-0 top-10 z-10 w-px bg-[var(--fg-primary)]"
                      style={{ left: todayOffset * ganttDayWidth + ganttDayWidth / 2 }}
                      aria-hidden="true"
                    />
                  );
                })()}

                {filteredAndSorted.map((item) => {
                  const hasDates = item.startDate || item.targetDate;
                  const sIso = item.startDate ?? item.targetDate ?? TODAY_ISO;
                  const eIso = item.targetDate ?? item.startDate ?? TODAY_ISO;
                  const startIdx = Math.max(0, diffDaysIso(ganttBounds.startIso, sIso));
                  const span = Math.max(1, diffDaysIso(sIso, eIso) + 1);

                  return (
                    <div
                      key={item.id}
                      className="relative flex h-11 items-center border-b border-[var(--border)]"
                    >
                      {hasDates ? (
                        <button
                          type="button"
                          onClick={() => onSelectWorkItem(item.id)}
                          title={`${item.title} (${formatShortDate(sIso)} – ${formatShortDate(eIso)})`}
                          style={{
                            left: startIdx * ganttDayWidth + 2,
                            width: Math.max(ganttDayWidth - 4, span * ganttDayWidth - 4),
                          }}
                          className="absolute h-6 truncate rounded border border-[var(--border-strong)] bg-[var(--fg-primary)] px-2 text-left text-[11px] font-medium text-[var(--fg-inverse)] transition-opacity hover:opacity-85"
                        >
                          {item.title}
                        </button>
                      ) : (
                        <span className="px-3 text-[11px] text-[var(--fg-muted)]">
                          No schedule set
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
