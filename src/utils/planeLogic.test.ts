import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCycleBurndown,
  computeGanttBounds,
  computeProgressStats,
  countActiveFilters,
  filterIssues,
  getCycleStatus,
  getMonthCalendarCells,
  getNextSequenceId,
  groupIssues,
  sortIssues,
} from './planeLogic';
import {
  Cycle,
  EMPTY_FILTERS,
  Member,
  Module,
  ProjectState,
  WorkItem,
} from '../types/plane';

const states: ProjectState[] = [
  { id: 's-back', projectId: 'p1', name: 'Backlog', group: 'backlog', color: '#94a3b8', order: 0 },
  { id: 's-todo', projectId: 'p1', name: 'Todo', group: 'unstarted', color: '#3f76ff', order: 1 },
  { id: 's-prog', projectId: 'p1', name: 'In Progress', group: 'started', color: '#f59e0b', order: 2 },
  { id: 's-done', projectId: 'p1', name: 'Done', group: 'completed', color: '#16a34a', order: 3 },
  { id: 's-canc', projectId: 'p1', name: 'Cancelled', group: 'cancelled', color: '#dc2626', order: 4 },
];

const members: Member[] = [
  {
    id: 'm1',
    name: 'Arjun Patel',
    email: 'arjun@plane.local',
    role: 'Admin',
    title: 'Lead',
    avatarUrl: '',
    initials: 'AP',
    color: '#3f76ff',
  },
];

const cycles: Cycle[] = [
  {
    id: 'c1',
    projectId: 'p1',
    name: 'Cycle 1',
    description: 'Core build',
    startDate: '2026-12-15',
    endDate: '2026-12-29',
    ownerId: 'm1',
    isFavorite: true,
  },
];

const modules: Module[] = [
  {
    id: 'mod1',
    projectId: 'p1',
    name: 'Authentication',
    description: 'Auth flows',
    status: 'in-progress',
    startDate: '2026-12-10',
    targetDate: '2026-12-30',
    leadId: 'm1',
    memberIds: ['m1'],
    isFavorite: false,
  },
];

const items: WorkItem[] = [
  {
    id: 'w1',
    projectId: 'p1',
    sequenceId: 1,
    title: 'Implement OAuth callback',
    description: 'Support workspace login',
    stateId: 's-done',
    priority: 'high',
    assigneeIds: ['m1'],
    labelIds: ['l1'],
    cycleId: 'c1',
    moduleIds: ['mod1'],
    estimatePoint: 5,
    startDate: '2026-12-15',
    targetDate: '2026-12-18',
    completedAt: '2026-12-18T10:00:00Z',
    createdById: 'm1',
    createdAt: '2026-12-14T10:00:00Z',
    updatedAt: '2026-12-18T10:00:00Z',
    subscribedIds: ['m1'],
    subItems: [],
    comments: [],
  },
  {
    id: 'w2',
    projectId: 'p1',
    sequenceId: 2,
    title: 'Fix cycle burndown chart',
    description: 'Handle empty cycle dates cleanly',
    stateId: 's-prog',
    priority: 'urgent',
    assigneeIds: [],
    labelIds: ['l2'],
    cycleId: 'c1',
    moduleIds: [],
    estimatePoint: 3,
    startDate: '2026-12-19',
    targetDate: '2026-12-24',
    completedAt: null,
    createdById: 'm1',
    createdAt: '2026-12-16T10:00:00Z',
    updatedAt: '2026-12-21T10:00:00Z',
    subscribedIds: [],
    subItems: [],
    comments: [],
  },
  {
    id: 'w3',
    projectId: 'p1',
    sequenceId: 5,
    title: 'Archive legacy webhook',
    description: 'Deprecated endpoint cleanup',
    stateId: 's-canc',
    priority: 'low',
    assigneeIds: ['m1'],
    labelIds: [],
    cycleId: null,
    moduleIds: [],
    estimatePoint: 2,
    startDate: null,
    targetDate: null,
    completedAt: null,
    createdById: 'm1',
    createdAt: '2026-12-10T10:00:00Z',
    updatedAt: '2026-12-11T10:00:00Z',
    subscribedIds: [],
    subItems: [],
    comments: [],
  },
];

test('getNextSequenceId increments from highest sequence in project', () => {
  assert.equal(getNextSequenceId(items, 'p1'), 6);
  assert.equal(getNextSequenceId(items, 'other'), 1);
});

test('filterIssues filters by search code, priority, and cycle', () => {
  const byCode = filterIssues(items, { ...EMPTY_FILTERS, search: 'pln-2' }, 'PLN');
  assert.deepEqual(byCode.map((i) => i.id), ['w2']);

  const byPriority = filterIssues(items, { ...EMPTY_FILTERS, priorities: ['urgent'] });
  assert.deepEqual(byPriority.map((i) => i.id), ['w2']);

  const byCycle = filterIssues(items, { ...EMPTY_FILTERS, cycleId: 'c1' });
  assert.equal(byCycle.length, 2);

  assert.equal(countActiveFilters({ ...EMPTY_FILTERS, search: 'auth', priorities: ['high'] }), 2);
});

test('sortIssues orders by priority rank and estimate points', () => {
  const byPriority = sortIssues(items, 'priority');
  assert.deepEqual(byPriority.map((i) => i.id), ['w2', 'w1', 'w3']);

  const byPoints = sortIssues(items, 'estimate_point');
  assert.deepEqual(byPoints.map((i) => i.id), ['w1', 'w2', 'w3']);
});

test('groupIssues groups by state and respects showEmptyGroups', () => {
  const allGroups = groupIssues(items, 'state', states, cycles, modules, members, true);
  assert.equal(allGroups.length, 5);

  const nonEmpty = groupIssues(items, 'state', states, cycles, modules, members, false);
  assert.equal(nonEmpty.length, 3);
  assert.deepEqual(nonEmpty.map((g) => g.label), ['In Progress', 'Done', 'Cancelled']);
});

test('computeProgressStats excludes cancelled items from completion percentage', () => {
  const stats = computeProgressStats(items, states);
  assert.equal(stats.total, 3);
  assert.equal(stats.completed, 1);
  assert.equal(stats.cancelled, 1);
  assert.equal(stats.percentage, 50);
  assert.equal(stats.totalPoints, 10);
  assert.equal(stats.completedPoints, 5);
});

test('getCycleStatus classifies active, upcoming, and completed cycles', () => {
  assert.equal(getCycleStatus(cycles[0], '2026-12-22'), 'active');
  assert.equal(getCycleStatus(cycles[0], '2026-12-01'), 'upcoming');
  assert.equal(getCycleStatus(cycles[0], '2027-01-05'), 'completed');
});

test('computeCycleBurndown computes ideal decay and actual remaining', () => {
  const cycleItems = items.filter((i) => i.cycleId === 'c1');
  const series = computeCycleBurndown(cycles[0], cycleItems, states, '2026-12-22');
  assert.ok(series.length >= 2);
  assert.equal(series[0].ideal, 2);
  assert.equal(series[0].actual, 2);
  const mid = series.find((p) => p.date === '2026-12-20');
  assert.equal(mid?.actual, 1);
  const future = series[series.length - 1];
  assert.equal(future.ideal, 0);
  assert.equal(future.actual, null);
});

test('getMonthCalendarCells builds 42-cell grid with mapped items', () => {
  const cells = getMonthCalendarCells(2026, 11, items, '2026-12-22');
  assert.equal(cells.length, 42);
  const dec24 = cells.find((c) => c.iso === '2026-12-24');
  assert.equal(dec24?.items.length, 1);
  assert.equal(dec24?.items[0].id, 'w2');
  const today = cells.find((c) => c.isToday);
  assert.equal(today?.iso, '2026-12-22');
});

test('computeGanttBounds spans item dates with breathing room', () => {
  const bounds = computeGanttBounds(items, '2026-12-22');
  assert.ok(bounds.startIso < '2026-12-15');
  assert.ok(bounds.endIso > '2026-12-24');
  assert.ok(bounds.totalDays >= 14);
});

test('computeCycleBurndown safely bounds extreme and invalid date ranges', () => {
  const invalidCycle: Cycle = {
    ...cycles[0],
    startDate: 'not-a-date',
    endDate: '2026-12-29',
  };
  assert.deepEqual(computeCycleBurndown(invalidCycle, items, states, '2026-12-22'), []);

  const extremeCycle: Cycle = {
    ...cycles[0],
    startDate: '1900-01-01',
    endDate: '2999-12-31',
  };
  const series = computeCycleBurndown(extremeCycle, items, states, '2026-12-22');
  assert.ok(series.length >= 2 && series.length <= 20);
});
