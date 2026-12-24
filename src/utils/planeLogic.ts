import {
  Cycle,
  FilterState,
  GroupByOption,
  Member,
  Module,
  OrderByOption,
  PRIORITY_META,
  Priority,
  ProjectState,
  STATE_GROUP_META,
  StateGroup,
  WorkItem,
} from '../types/plane';

export interface GroupedWorkItems {
  key: string;
  label: string;
  color: string;
  items: WorkItem[];
  stateGroup?: StateGroup;
  priority?: Priority;
}

export interface ProgressStats {
  total: number;
  backlog: number;
  unstarted: number;
  started: number;
  completed: number;
  cancelled: number;
  percentage: number;
  totalPoints: number;
  completedPoints: number;
}

export interface BurndownPoint {
  date: string;
  label: string;
  ideal: number;
  actual: number | null;
}

export interface CalendarCell {
  iso: string;
  day: number;
  inCurrentMonth: boolean;
  isToday: boolean;
  items: WorkItem[];
}

export function getNextSequenceId(workItems: WorkItem[], projectId: string): number {
  let max = 0;
  for (const item of workItems) {
    if (item.projectId === projectId && item.sequenceId > max) {
      max = item.sequenceId;
    }
  }
  return max + 1;
}

export function countActiveFilters(filters: FilterState): number {
  let count = 0;
  if (filters.search.trim().length > 0) count += 1;
  count += filters.stateIds.length;
  count += filters.priorities.length;
  count += filters.assigneeIds.length;
  count += filters.labelIds.length;
  if (filters.cycleId) count += 1;
  if (filters.moduleId) count += 1;
  return count;
}

export function filterIssues(
  items: WorkItem[],
  filters: FilterState,
  projectIdentifier?: string
): WorkItem[] {
  const query = filters.search.trim().toLowerCase();

  return items.filter((item) => {
    if (filters.stateIds.length > 0 && !filters.stateIds.includes(item.stateId)) {
      return false;
    }
    if (filters.priorities.length > 0 && !filters.priorities.includes(item.priority)) {
      return false;
    }
    if (
      filters.assigneeIds.length > 0 &&
      !filters.assigneeIds.some((id) => item.assigneeIds.includes(id))
    ) {
      return false;
    }
    if (
      filters.labelIds.length > 0 &&
      !filters.labelIds.some((id) => item.labelIds.includes(id))
    ) {
      return false;
    }
    if (filters.cycleId && item.cycleId !== filters.cycleId) {
      return false;
    }
    if (filters.moduleId && !item.moduleIds.includes(filters.moduleId)) {
      return false;
    }
    if (query) {
      const code = projectIdentifier
        ? `${projectIdentifier}-${item.sequenceId}`.toLowerCase()
        : `${item.sequenceId}`;
      const matchTitle = item.title.toLowerCase().includes(query);
      const matchDesc = item.description.toLowerCase().includes(query);
      const matchCode = code.includes(query);
      if (!matchTitle && !matchDesc && !matchCode) {
        return false;
      }
    }
    return true;
  });
}

export function sortIssues(items: WorkItem[], orderBy: OrderByOption): WorkItem[] {
  const copy = [...items];
  copy.sort((a, b) => {
    switch (orderBy) {
      case 'priority': {
        const diff = PRIORITY_META[a.priority].rank - PRIORITY_META[b.priority].rank;
        return diff !== 0 ? diff : a.sequenceId - b.sequenceId;
      }
      case 'updated_at':
        return b.updatedAt.localeCompare(a.updatedAt);
      case 'target_date': {
        if (!a.targetDate && !b.targetDate) return a.sequenceId - b.sequenceId;
        if (!a.targetDate) return 1;
        if (!b.targetDate) return -1;
        return a.targetDate.localeCompare(b.targetDate);
      }
      case 'name':
        return a.title.localeCompare(b.title);
      case 'estimate_point':
        return (b.estimatePoint ?? -1) - (a.estimatePoint ?? -1);
      case 'sequence_id':
      default:
        return a.sequenceId - b.sequenceId;
    }
  });
  return copy;
}

export function groupIssues(
  items: WorkItem[],
  groupBy: GroupByOption,
  states: ProjectState[],
  cycles: Cycle[],
  modules: Module[],
  members: Member[],
  showEmptyGroups = true
): GroupedWorkItems[] {
  if (groupBy === 'none') {
    return [
      {
        key: 'all',
        label: 'All Work Items',
        color: '#3f76ff',
        items,
      },
    ];
  }

  if (groupBy === 'state') {
    const sortedStates = [...states].sort((a, b) => a.order - b.order);
    const groups: GroupedWorkItems[] = sortedStates.map((st) => ({
      key: st.id,
      label: st.name,
      color: st.color,
      stateGroup: st.group,
      items: items.filter((i) => i.stateId === st.id),
    }));
    return showEmptyGroups ? groups : groups.filter((g) => g.items.length > 0);
  }

  if (groupBy === 'priority') {
    const order: Priority[] = ['urgent', 'high', 'medium', 'low', 'none'];
    const groups: GroupedWorkItems[] = order.map((p) => ({
      key: p,
      label: PRIORITY_META[p].label,
      color: PRIORITY_META[p].color,
      priority: p,
      items: items.filter((i) => i.priority === p),
    }));
    return showEmptyGroups ? groups : groups.filter((g) => g.items.length > 0);
  }

  if (groupBy === 'cycle') {
    const groups: GroupedWorkItems[] = cycles.map((c) => ({
      key: c.id,
      label: c.name,
      color: '#3f76ff',
      items: items.filter((i) => i.cycleId === c.id),
    }));
    const uncycled = items.filter((i) => !i.cycleId);
    if (uncycled.length > 0 || showEmptyGroups) {
      groups.push({
        key: 'no-cycle',
        label: 'No Cycle',
        color: '#94a3b8',
        items: uncycled,
      });
    }
    return showEmptyGroups ? groups : groups.filter((g) => g.items.length > 0);
  }

  if (groupBy === 'module') {
    const groups: GroupedWorkItems[] = modules.map((m) => ({
      key: m.id,
      label: m.name,
      color: '#0d9488',
      items: items.filter((i) => i.moduleIds.includes(m.id)),
    }));
    const noModule = items.filter((i) => i.moduleIds.length === 0);
    if (noModule.length > 0 || showEmptyGroups) {
      groups.push({
        key: 'no-module',
        label: 'No Module',
        color: '#94a3b8',
        items: noModule,
      });
    }
    return showEmptyGroups ? groups : groups.filter((g) => g.items.length > 0);
  }

  // groupBy === 'assignee'
  const groups: GroupedWorkItems[] = members.map((m) => ({
    key: m.id,
    label: m.name,
    color: m.color,
    items: items.filter((i) => i.assigneeIds.includes(m.id)),
  }));
  const unassigned = items.filter((i) => i.assigneeIds.length === 0);
  if (unassigned.length > 0 || showEmptyGroups) {
    groups.push({
      key: 'unassigned',
      label: 'Unassigned',
      color: '#94a3b8',
      items: unassigned,
    });
  }
  return showEmptyGroups ? groups : groups.filter((g) => g.items.length > 0);
}

export function computeProgressStats(
  items: WorkItem[],
  states: ProjectState[]
): ProgressStats {
  const stateMap = new Map(states.map((s) => [s.id, s.group]));
  let backlog = 0;
  let unstarted = 0;
  let started = 0;
  let completed = 0;
  let cancelled = 0;
  let totalPoints = 0;
  let completedPoints = 0;

  for (const item of items) {
    const group = stateMap.get(item.stateId) ?? 'backlog';
    const pts = item.estimatePoint ?? 0;
    totalPoints += pts;

    if (group === 'backlog') backlog += 1;
    else if (group === 'unstarted') unstarted += 1;
    else if (group === 'started') started += 1;
    else if (group === 'completed') {
      completed += 1;
      completedPoints += pts;
    } else if (group === 'cancelled') cancelled += 1;
  }

  const activeTotal = items.length - cancelled;
  const percentage = activeTotal > 0 ? Math.round((completed / activeTotal) * 100) : 0;

  return {
    total: items.length,
    backlog,
    unstarted,
    started,
    completed,
    cancelled,
    percentage,
    totalPoints,
    completedPoints,
  };
}

export function getCycleStatus(
  cycle: Cycle,
  todayIso: string
): 'active' | 'upcoming' | 'completed' {
  if (todayIso < cycle.startDate) return 'upcoming';
  if (todayIso > cycle.endDate) return 'completed';
  return 'active';
}

export function parseIsoDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1));
}

export function toIsoDate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysIso(iso: string, days: number): string {
  const d = parseIsoDate(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return toIsoDate(d);
}

export function diffDaysIso(startIso: string, endIso: string): number {
  const ms = parseIsoDate(endIso).getTime() - parseIsoDate(startIso).getTime();
  return Math.round(ms / (1000 * 60 * 60 * 24));
}

export function formatShortDate(iso: string | null): string {
  if (!iso) return '—';
  const d = parseIsoDate(iso);
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

export function formatRelativeTime(isoTimestamp: string, nowMs = Date.now()): string {
  const diffSec = Math.max(0, Math.floor((nowMs - new Date(isoTimestamp).getTime()) / 1000));
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  return new Date(isoTimestamp).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
}

export function computeCycleBurndown(
  cycle: Cycle,
  items: WorkItem[],
  states: ProjectState[],
  todayIso: string
): BurndownPoint[] {
  const startMs = parseIsoDate(cycle.startDate).getTime();
  const endMs = parseIsoDate(cycle.endDate).getTime();
  const rawDays = diffDaysIso(cycle.startDate, cycle.endDate);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || !Number.isFinite(rawDays)) {
    return [];
  }
  const totalDays = Math.max(1, rawDays);
  const totalItems = items.length;
  const completedStateIds = new Set(
    states.filter((s) => s.group === 'completed').map((s) => s.id)
  );

  // Sample up to 15 evenly spaced ticks so the chart stays crisp
  const step = totalDays > 14 ? Math.ceil(totalDays / 14) : 1;
  const points: BurndownPoint[] = [];

  for (let offset = 0; offset <= totalDays; offset += step) {
    const dateIso = addDaysIso(cycle.startDate, Math.min(offset, totalDays));
    const ratio = Math.min(offset, totalDays) / totalDays;
    const ideal = Number((totalItems * (1 - ratio)).toFixed(1));

    let actual: number | null = null;
    if (dateIso <= todayIso) {
      const doneByDate = items.filter((item) => {
        if (!completedStateIds.has(item.stateId)) return false;
        const completedDay = item.completedAt ? item.completedAt.slice(0, 10) : item.updatedAt.slice(0, 10);
        return completedDay <= dateIso;
      }).length;
      actual = Math.max(0, totalItems - doneByDate);
    }

    points.push({
      date: dateIso,
      label: formatShortDate(dateIso),
      ideal,
      actual,
    });
  }

  if (points[points.length - 1]?.date !== cycle.endDate) {
    const doneByEnd = items.filter((i) => completedStateIds.has(i.stateId)).length;
    points.push({
      date: cycle.endDate,
      label: formatShortDate(cycle.endDate),
      ideal: 0,
      actual: cycle.endDate <= todayIso ? Math.max(0, totalItems - doneByEnd) : null,
    });
  }

  return points;
}

export function getMonthCalendarCells(
  year: number,
  monthZeroIndexed: number,
  items: WorkItem[],
  todayIso: string
): CalendarCell[] {
  const firstOfMonth = new Date(Date.UTC(year, monthZeroIndexed, 1));
  const startDayOfWeek = firstOfMonth.getUTCDay(); // 0=Sun
  const gridStart = new Date(Date.UTC(year, monthZeroIndexed, 1 - startDayOfWeek));

  const cells: CalendarCell[] = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(gridStart.getTime());
    d.setUTCDate(gridStart.getUTCDate() + i);
    const iso = toIsoDate(d);
    const cellItems = items.filter(
      (item) => item.targetDate === iso || (!item.targetDate && item.startDate === iso)
    );
    cells.push({
      iso,
      day: d.getUTCDate(),
      inCurrentMonth: d.getUTCMonth() === monthZeroIndexed,
      isToday: iso === todayIso,
      items: cellItems,
    });
  }
  return cells;
}

export function computeGanttBounds(
  items: WorkItem[],
  todayIso: string
): { startIso: string; endIso: string; totalDays: number } {
  const dates: string[] = [];
  for (const item of items) {
    if (item.startDate) dates.push(item.startDate);
    if (item.targetDate) dates.push(item.targetDate);
  }
  if (dates.length === 0) {
    const startIso = addDaysIso(todayIso, -7);
    const endIso = addDaysIso(todayIso, 28);
    return { startIso, endIso, totalDays: diffDaysIso(startIso, endIso) };
  }
  dates.sort();
  const minDate = addDaysIso(dates[0], -3);
  const maxDate = addDaysIso(dates[dates.length - 1], 7);
  return {
    startIso: minDate,
    endIso: maxDate,
    totalDays: Math.max(14, diffDaysIso(minDate, maxDate)),
  };
}

export function computeAnalytics(
  items: WorkItem[],
  states: ProjectState[],
  members: Member[]
) {
  const stateMap = new Map(states.map((s) => [s.id, s]));

  const byStateGroup = (Object.keys(STATE_GROUP_META) as StateGroup[]).map((group) => {
    const count = items.filter((i) => stateMap.get(i.id ? i.stateId : '')?.group === group).length;
    return {
      key: group,
      label: STATE_GROUP_META[group].label,
      color: STATE_GROUP_META[group].color,
      count,
    };
  });

  const byPriority = (['urgent', 'high', 'medium', 'low', 'none'] as Priority[]).map((p) => ({
    key: p,
    label: PRIORITY_META[p].label,
    color: PRIORITY_META[p].color,
    count: items.filter((i) => i.priority === p).length,
  }));

  const byAssignee = members.map((m) => {
    const assigned = items.filter((i) => i.assigneeIds.includes(m.id));
    const completed = assigned.filter((i) => stateMap.get(i.stateId)?.group === 'completed').length;
    return {
      memberId: m.id,
      name: m.name,
      initials: m.initials,
      avatarUrl: m.avatarUrl,
      total: assigned.length,
      completed,
      open: assigned.length - completed,
    };
  });

  return {
    progress: computeProgressStats(items, states),
    byStateGroup,
    byPriority,
    byAssignee,
  };
}
