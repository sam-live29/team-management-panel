import React, { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { PlaneStoreState, Project } from '../types/plane';
import { computeAnalytics } from '../utils/planeLogic';
import { MemberAvatar } from './Icons';
import { Button, Card, PageHeader, SegmentedControl, Select } from './ui';

interface AnalyticsViewProps {
  store: PlaneStoreState;
  project: Project;
  onOpenAssigneeWorkItems?: (memberId: string) => void;
}

export function AnalyticsView({ store, project, onOpenAssigneeWorkItems }: AnalyticsViewProps) {
  const [scope, setScope] = useState<'all' | 'cycle'>('all');
  const projectCycles = store.cycles.filter((c) => c.projectId === project.id);
  const [selectedCycleId, setSelectedCycleId] = useState<string>(projectCycles[0]?.id ?? '');

  const scopedItems = useMemo(() => {
    const base = store.workItems.filter((w) => w.projectId === project.id);
    if (scope === 'cycle' && selectedCycleId) {
      return base.filter((w) => w.cycleId === selectedCycleId);
    }
    return base;
  }, [store.workItems, project.id, scope, selectedCycleId]);

  const projectStates = useMemo(
    () => store.states.filter((s) => s.projectId === project.id),
    [store.states, project.id]
  );

  const analytics = useMemo(
    () => computeAnalytics(scopedItems, projectStates, store.members),
    [scopedItems, projectStates, store.members]
  );

  const maxStateCount = Math.max(1, ...analytics.byStateGroup.map((s) => s.count));
  const maxPriorityCount = Math.max(1, ...analytics.byPriority.map((p) => p.count));

  const handleExportCsv = () => {
    const stateMap = new Map(projectStates.map((s) => [s.id, s.name]));
    const memberMap = new Map(store.members.map((m) => [m.id, m.name]));
    const esc = (val: string | number | null | undefined) =>
      `"${String(val ?? '').replace(/"/g, '""')}"`;
    const rows = [
      ['ID', 'Title', 'State', 'Priority', 'Assignees', 'Estimate', 'Start Date', 'Target Date'],
      ...scopedItems.map((item) => [
        `${project.identifier}-${item.sequenceId}`,
        item.title,
        stateMap.get(item.stateId) ?? '',
        item.priority,
        item.assigneeIds.map((id) => memberMap.get(id) ?? id).join('; '),
        item.estimatePoint ?? '',
        item.startDate ?? '',
        item.targetDate ?? '',
      ]),
    ];
    const csv = rows.map((r) => r.map(esc).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.identifier.toLowerCase()}-analytics.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="mx-auto w-full max-w-[1160px] space-y-6 px-5 py-7 sm:px-8 animate-fade-in">
      <PageHeader
        title="Analytics"
        description={`Breakdown of work items in ${project.name}.`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedControl
              ariaLabel="Analytics scope"
              value={scope}
              onChange={setScope}
              items={[
                { key: 'all', label: 'All items' },
                { key: 'cycle', label: 'By cycle', disabled: projectCycles.length === 0 },
              ]}
            />
            {scope === 'cycle' && projectCycles.length > 0 && (
              <div className="w-[170px]">
                <Select
                  aria-label="Select cycle scope"
                  selectSize="sm"
                  value={selectedCycleId}
                  onChange={(e) => setSelectedCycleId(e.target.value)}
                >
                  {projectCycles.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </div>
            )}
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Download className="h-3.5 w-3.5" />}
              onClick={handleExportCsv}
            >
              Export CSV
            </Button>
          </div>
        }
      />

      {/* KPI Strip */}
      <div className="grid grid-cols-2 divide-y divide-[var(--border)] overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        {[
          { label: 'Total work items', value: analytics.progress.total },
          { label: 'Completed', value: analytics.progress.completed },
          { label: 'Completion rate', value: `${analytics.progress.percentage}%` },
          {
            label: 'Estimate points',
            value: `${analytics.progress.completedPoints}/${analytics.progress.totalPoints}`,
          },
        ].map((kpi) => (
          <div key={kpi.label} className="px-5 py-4">
            <div className="text-[12px] text-[var(--fg-muted)]">{kpi.label}</div>
            <div className="mt-1 font-display text-[24px] font-semibold tracking-tight text-[var(--fg-primary)] tabular-nums">
              {kpi.value}
            </div>
          </div>
        ))}
      </div>

      {/* Distribution charts (monochrome precision) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <h2 className="font-display text-[14px] font-semibold text-[var(--fg-primary)]">
            Distribution by state
          </h2>
          <div className="mt-5 space-y-3.5">
            {analytics.byStateGroup.map((row) => (
              <div key={row.key} className="space-y-1.5">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="text-[var(--fg-secondary)]">{row.label}</span>
                  <span className="font-mono text-[var(--fg-primary)] tabular-nums">
                    {row.count}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-sm bg-[var(--bg-subtle)]">
                  <div
                    className="h-full rounded-sm bg-[var(--fg-primary)] transition-all duration-300"
                    style={{ width: `${(row.count / maxStateCount) * 100}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </Card>

        <Card className="p-5">
          <h2 className="font-display text-[14px] font-semibold text-[var(--fg-primary)]">
            Distribution by priority
          </h2>
          <div className="mt-5 space-y-3.5">
            {analytics.byPriority.map((row) => (
              <div key={row.key} className="space-y-1.5">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="text-[var(--fg-secondary)]">{row.label}</span>
                  <span className="font-mono text-[var(--fg-primary)] tabular-nums">
                    {row.count}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-sm bg-[var(--bg-subtle)]">
                  <div
                    className="h-full rounded-sm bg-[var(--fg-primary)] transition-all duration-300"
                    style={{ width: `${(row.count / maxPriorityCount) * 100}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {/* Workload table */}
      <Card className="overflow-hidden">
        <div className="border-b border-[var(--border)] px-5 py-3.5">
          <h2 className="font-display text-[14px] font-semibold text-[var(--fg-primary)]">
            Workload by assignee
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[12px]">
            <thead className="border-b border-[var(--border)] bg-[var(--bg-subtle)] text-[11px] font-medium text-[var(--fg-muted)]">
              <tr>
                <th className="px-5 py-2.5">Member</th>
                <th className="px-4 py-2.5 text-right">Open</th>
                <th className="px-4 py-2.5 text-right">Completed</th>
                <th className="px-4 py-2.5 text-right">Total</th>
                <th className="w-48 px-5 py-2.5">Completion</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {analytics.byAssignee.map((row) => {
                const member = store.members.find((m) => m.id === row.memberId)!;
                const pct = row.total > 0 ? Math.round((row.completed / row.total) * 100) : 0;
                return (
                  <tr
                    key={row.memberId}
                    onClick={
                      onOpenAssigneeWorkItems
                        ? () => onOpenAssigneeWorkItems(row.memberId)
                        : undefined
                    }
                    className={`hover:bg-[var(--bg-hover)] ${
                      onOpenAssigneeWorkItems ? 'cursor-pointer' : ''
                    }`}
                  >
                    <td className="px-5 py-2.5">
                      <div className="flex items-center gap-2.5">
                        {member && <MemberAvatar member={member} size="sm" />}
                        <span className="font-medium text-[var(--fg-primary)]">{row.name}</span>
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-[var(--fg-secondary)] tabular-nums">
                      {row.open}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-[var(--fg-secondary)] tabular-nums">
                      {row.completed}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-medium text-[var(--fg-primary)] tabular-nums">
                      {row.total}
                    </td>
                    <td className="px-5 py-2.5">
                      <div className="flex items-center gap-2.5">
                        <div className="h-1 flex-1 overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                          <div
                            className="h-full rounded-full bg-[var(--fg-primary)]"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <span className="w-8 text-right font-mono text-[11px] text-[var(--fg-muted)] tabular-nums">
                          {pct}%
                        </span>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
