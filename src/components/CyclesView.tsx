import React, { useMemo, useState } from 'react';
import { ArrowUpRight, CalendarDays, Pencil, Plus, Star, Trash2 } from 'lucide-react';
import { TODAY_ISO } from '../data/seedData';
import { Cycle, PlaneStoreState, Project } from '../types/plane';
import {
  computeCycleBurndown,
  computeProgressStats,
  formatShortDate,
  getCycleStatus,
} from '../utils/planeLogic';
import { MemberAvatar } from './Icons';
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
  Tabs,
  Textarea,
} from './ui';

interface CyclesViewProps {
  store: PlaneStoreState;
  project: Project;
  onCreateCycle: (input: {
    projectId: string;
    name: string;
    description: string;
    startDate: string;
    endDate: string;
  }) => void;
  onUpdateCycle: (cycleId: string, patch: Partial<Cycle>) => void;
  onToggleFavorite: (cycleId: string) => void;
  onDeleteCycle: (cycleId: string) => void;
  onOpenCycleWorkItems: (cycleId: string) => void;
  onAddWorkItemToCycle?: (cycleId: string) => void;
}

function BurndownChart({
  cycle,
  store,
  project,
}: {
  cycle: Cycle;
  store: PlaneStoreState;
  project: Project;
}) {
  const cycleItems = store.workItems.filter(
    (w) => w.projectId === project.id && w.cycleId === cycle.id
  );
  const projectStates = store.states.filter((s) => s.projectId === project.id);
  const points = useMemo(
    () => computeCycleBurndown(cycle, cycleItems, projectStates, TODAY_ISO),
    [cycle, cycleItems, projectStates]
  );

  const width = 920;
  const height = 200;
  const pad = { top: 18, right: 20, bottom: 28, left: 34 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const maxVal = Math.max(1, cycleItems.length);

  const xPos = (i: number) =>
    pad.left + (points.length <= 1 ? 0 : (i / (points.length - 1)) * plotW);
  const yPos = (val: number) => pad.top + plotH - (val / maxVal) * plotH;

  const idealPath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xPos(i).toFixed(1)} ${yPos(p.ideal).toFixed(1)}`)
    .join(' ');

  const actualPoints = points
    .map((p, i) => (p.actual === null ? null : { x: xPos(i), y: yPos(p.actual) }))
    .filter(Boolean) as Array<{ x: number; y: number }>;

  const actualPath = actualPoints
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');

  const yTicks = [0, Math.round(maxVal / 2), maxVal];

  return (
    <div className="w-full overflow-x-auto">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-[200px] w-full min-w-[420px]"
        role="img"
        aria-label={`Burndown chart for ${cycle.name}`}
      >
        {yTicks.map((t) => (
          <g key={t}>
            <line
              x1={pad.left}
              x2={width - pad.right}
              y1={yPos(t)}
              y2={yPos(t)}
              stroke="var(--border)"
              strokeWidth="1"
            />
            <text
              x={pad.left - 8}
              y={yPos(t) + 4}
              textAnchor="end"
              className="fill-[var(--fg-muted)] font-mono text-[10px]"
            >
              {t}
            </text>
          </g>
        ))}
        <path
          d={idealPath}
          fill="none"
          stroke="var(--fg-muted)"
          strokeWidth="1.25"
          strokeDasharray="4 4"
        />
        {actualPath && (
          <path
            d={actualPath}
            fill="none"
            stroke="var(--fg-primary)"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
        {actualPoints.map((pt, idx) => (
          <circle
            key={idx}
            cx={pt.x}
            cy={pt.y}
            r="3"
            fill="var(--bg-surface)"
            stroke="var(--fg-primary)"
            strokeWidth="1.75"
          />
        ))}
        {[0, Math.floor((points.length - 1) / 2), points.length - 1]
          .filter((v, i, a) => a.indexOf(v) === i && points[v])
          .map((idx) => (
            <text
              key={idx}
              x={xPos(idx)}
              y={height - 8}
              textAnchor={idx === 0 ? 'start' : idx === points.length - 1 ? 'end' : 'middle'}
              className="fill-[var(--fg-muted)] font-mono text-[10px]"
            >
              {points[idx].label}
            </text>
          ))}
      </svg>
    </div>
  );
}

export function CyclesView({
  store,
  project,
  onCreateCycle,
  onUpdateCycle,
  onToggleFavorite,
  onDeleteCycle,
  onOpenCycleWorkItems,
  onAddWorkItemToCycle,
}: CyclesViewProps) {
  const [tab, setTab] = useState<'all' | 'active' | 'upcoming' | 'completed'>('all');
  const [showCreate, setShowCreate] = useState(false);
  const [editingCycle, setEditingCycle] = useState<Cycle | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Cycle | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [startDate, setStartDate] = useState(TODAY_ISO);
  const [endDate, setEndDate] = useState(() => {
    const d = new Date(`${TODAY_ISO}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 14);
    return d.toISOString().slice(0, 10);
  });
  const [error, setError] = useState('');

  const projectCycles = store.cycles.filter((c) => c.projectId === project.id);
  const projectStates = store.states.filter((s) => s.projectId === project.id);
  const memberMap = new Map(store.members.map((m) => [m.id, m]));

  const filtered = projectCycles.filter((c) =>
    tab === 'all' ? true : getCycleStatus(c, TODAY_ISO) === tab
  );

  const activeCycle = projectCycles.find((c) => getCycleStatus(c, TODAY_ISO) === 'active');

  const openCreateDialog = () => {
    setEditingCycle(null);
    setName('');
    setDescription('');
    setStartDate(TODAY_ISO);
    const d = new Date(`${TODAY_ISO}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 14);
    setEndDate(d.toISOString().slice(0, 10));
    setError('');
    setShowCreate(true);
  };

  const openEditDialog = (cycle: Cycle) => {
    setEditingCycle(cycle);
    setName(cycle.name);
    setDescription(cycle.description);
    setStartDate(cycle.startDate);
    setEndDate(cycle.endDate);
    setError('');
    setShowCreate(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Cycle name is required.');
      return;
    }
    if (endDate <= startDate) {
      setError('End date must be after start date.');
      return;
    }
    if (editingCycle) {
      onUpdateCycle(editingCycle.id, {
        name: name.trim(),
        description: description.trim(),
        startDate,
        endDate,
      });
    } else {
      onCreateCycle({ projectId: project.id, name: name.trim(), description, startDate, endDate });
    }
    setEditingCycle(null);
    setName('');
    setDescription('');
    setError('');
    setShowCreate(false);
  };

  return (
    <div className="mx-auto w-full max-w-[1160px] space-y-6 px-5 py-7 sm:px-8 animate-fade-in">
      <PageHeader
        title="Cycles"
        description={`Time-boxed iterations for ${project.name}.`}
        actions={
          <Button variant="primary" size="sm" onClick={openCreateDialog}>
            <Plus className="h-3.5 w-3.5" />
            Add cycle
          </Button>
        }
      />

      {activeCycle && (
        <Card className="p-5">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border)] pb-4">
            <div>
              <div className="text-[11px] font-medium text-[var(--fg-muted)]">Current cycle</div>
              <h2 className="mt-0.5 font-display text-[17px] font-semibold text-[var(--fg-primary)]">
                {activeCycle.name}
              </h2>
              <p className="mt-1 font-mono text-[12px] text-[var(--fg-secondary)] tabular-nums">
                {formatShortDate(activeCycle.startDate)} – {formatShortDate(activeCycle.endDate)}
              </p>
            </div>
            <div className="flex items-center gap-4">
              <div className="flex items-center gap-3 text-[11px] text-[var(--fg-muted)]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-0.5 w-3.5 bg-[var(--fg-primary)]" aria-hidden="true" />
                  Actual
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="h-0.5 w-3.5 border-t border-dashed border-[var(--fg-muted)]"
                    aria-hidden="true"
                  />
                  Ideal
                </span>
              </div>
              <Button variant="secondary" size="sm" onClick={() => onOpenCycleWorkItems(activeCycle.id)}>
                View items
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>

          <div className="mt-4">
            <BurndownChart cycle={activeCycle} store={store} project={project} />
          </div>
        </Card>
      )}

      <Tabs
        ariaLabel="Filter cycles"
        value={tab}
        onChange={setTab}
        items={[
          { key: 'all', label: 'All', count: projectCycles.length },
          {
            key: 'active',
            label: 'Active',
            count: projectCycles.filter((c) => getCycleStatus(c, TODAY_ISO) === 'active').length,
          },
          {
            key: 'upcoming',
            label: 'Upcoming',
            count: projectCycles.filter((c) => getCycleStatus(c, TODAY_ISO) === 'upcoming').length,
          },
          {
            key: 'completed',
            label: 'Completed',
            count: projectCycles.filter((c) => getCycleStatus(c, TODAY_ISO) === 'completed').length,
          },
        ]}
      />

      {filtered.length === 0 ? (
        <EmptyState
          title="No cycles in this view"
          description="Use Add cycle above to plan time-boxed work and track burndown."
        />
      ) : (
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
          {filtered.map((cycle) => {
            const status = getCycleStatus(cycle, TODAY_ISO);
            const cItems = store.workItems.filter(
              (w) => w.projectId === project.id && w.cycleId === cycle.id
            );
            const stats = computeProgressStats(cItems, projectStates);
            const owner = memberMap.get(cycle.ownerId) ?? store.members[0];

            return (
              <div
                key={cycle.id}
                className="flex flex-col justify-between rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] p-4 transition-colors hover:border-[var(--border-strong)]"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5 text-[11px] text-[var(--fg-muted)]">
                        <span className="capitalize font-medium text-[var(--fg-secondary)]">
                          {status}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                          <CalendarDays className="h-3 w-3" />
                          {formatShortDate(cycle.startDate)} – {formatShortDate(cycle.endDate)}
                        </span>
                      </div>
                      <h3 className="mt-1 font-display text-[15px] font-semibold text-[var(--fg-primary)]">
                        {cycle.name}
                      </h3>
                    </div>
                    <div className="flex items-center gap-0.5">
                      <IconButton
                        size="xs"
                        label={`Favorite ${cycle.name}`}
                        onClick={() => onToggleFavorite(cycle.id)}
                      >
                        <Star
                          className={`h-3.5 w-3.5 ${
                            cycle.isFavorite ? 'fill-[var(--fg-primary)] text-[var(--fg-primary)]' : ''
                          }`}
                        />
                      </IconButton>
                      <IconButton
                        size="xs"
                        label={`Edit ${cycle.name}`}
                        onClick={() => openEditDialog(cycle)}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </IconButton>
                      <IconButton
                        size="xs"
                        variant="danger"
                        label={`Delete ${cycle.name}`}
                        onClick={() => setDeleteTarget(cycle)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </IconButton>
                    </div>
                  </div>
                  <p className="mt-2 text-[12px] leading-relaxed text-[var(--fg-secondary)]">
                    {cycle.description || 'No description provided.'}
                  </p>
                </div>

                <div className="mt-4 space-y-3 border-t border-[var(--border)] pt-3">
                  <div className="flex items-center justify-between text-[12px] text-[var(--fg-muted)]">
                    <span className="tabular-nums">
                      {stats.completed} / {stats.total} completed · {stats.totalPoints} pts
                    </span>
                    <span className="font-mono font-medium text-[var(--fg-primary)] tabular-nums">
                      {stats.percentage}%
                    </span>
                  </div>
                  <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                    <div
                      className="h-full rounded-full bg-[var(--fg-primary)] transition-all"
                      style={{ width: `${stats.percentage}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-[12px] text-[var(--fg-secondary)]">
                      {owner && <MemberAvatar member={owner} size="xs" />}
                      <span>{owner?.name ?? 'Unassigned'}</span>
                    </div>
                    <div className="flex items-center gap-3">
                      {onAddWorkItemToCycle && (
                        <button
                          type="button"
                          onClick={() => onAddWorkItemToCycle(cycle.id)}
                          className="inline-flex items-center gap-1 text-[12px] text-[var(--fg-secondary)] hover:text-[var(--fg-primary)] whitespace-nowrap"
                        >
                          <Plus className="h-3 w-3" />
                          Add item
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onOpenCycleWorkItems(cycle.id)}
                        className="text-[12px] font-medium text-[var(--fg-primary)] hover:underline whitespace-nowrap"
                      >
                        Open cycle
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Dialog
        open={showCreate}
        onClose={() => {
          setShowCreate(false);
          setEditingCycle(null);
        }}
        title={editingCycle ? 'Edit cycle' : 'Create cycle'}
        description={
          editingCycle
            ? 'Update the name, description, or schedule for this cycle.'
            : `Schedule a new iteration for ${project.name}.`
        }
        size="md"
        onSubmit={handleSubmit}
        footer={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setShowCreate(false);
                setEditingCycle(null);
              }}
            >
              Cancel
            </Button>
            <Button variant="primary" size="sm" type="submit">
              {editingCycle ? 'Save changes' : 'Create cycle'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="Cycle name" htmlFor="cyc-name" error={error}>
            <Input
              id="cyc-name"
              autoFocus
              type="text"
              hasError={!!error && !name.trim()}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError('');
              }}
              placeholder="e.g. Cycle 1"
            />
          </Field>
          <Field label="Description" htmlFor="cyc-desc" hint="Optional">
            <Textarea
              id="cyc-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Focus and goals for this cycle"
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Start date" htmlFor="cyc-start">
              <Input
                id="cyc-start"
                type="date"
                value={startDate}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  if (error) setError('');
                }}
                className="font-mono text-[12px] tabular-nums"
              />
            </Field>
            <Field label="End date" htmlFor="cyc-end">
              <Input
                id="cyc-end"
                type="date"
                value={endDate}
                onChange={(e) => {
                  setEndDate(e.target.value);
                  if (error) setError('');
                }}
                className="font-mono text-[12px] tabular-nums"
              />
            </Field>
          </div>
        </div>
      </Dialog>

      <ConfirmDialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && onDeleteCycle(deleteTarget.id)}
        title="Delete cycle"
        description={`Delete "${deleteTarget?.name ?? ''}"? Work items in this cycle will remain in the project unassigned to a cycle.`}
        confirmLabel="Delete cycle"
      />
    </div>
  );
}
