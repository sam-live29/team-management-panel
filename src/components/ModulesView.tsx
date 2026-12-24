import React, { useMemo, useState } from 'react';
import { CalendarDays, Pencil, Plus, Search, Star, Trash2 } from 'lucide-react';
import { TODAY_ISO } from '../data/seedData';
import {
  MODULE_STATUS_META,
  Module,
  ModuleStatus,
  PlaneStoreState,
  Project,
} from '../types/plane';
import { computeProgressStats, formatShortDate } from '../utils/planeLogic';
import { MemberAvatar } from './Icons';
import {
  Button,
  ConfirmDialog,
  Dialog,
  EmptyState,
  Field,
  IconButton,
  Input,
  PageHeader,
  Select,
  Tabs,
  Textarea,
} from './ui';

interface ModulesViewProps {
  store: PlaneStoreState;
  project: Project;
  onCreateModule: (input: {
    projectId: string;
    name: string;
    description: string;
    status: ModuleStatus;
    startDate: string | null;
    targetDate: string | null;
  }) => void;
  onUpdateModule: (moduleId: string, patch: Partial<Module>) => void;
  onDeleteModule: (moduleId: string) => void;
  onOpenModuleWorkItems: (moduleId: string) => void;
  onAddWorkItemToModule?: (moduleId: string) => void;
}

export function ModulesView({
  store,
  project,
  onCreateModule,
  onUpdateModule,
  onDeleteModule,
  onOpenModuleWorkItems,
  onAddWorkItemToModule,
}: ModulesViewProps) {
  const [showDialog, setShowDialog] = useState(false);
  const [editingModule, setEditingModule] = useState<Module | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Module | null>(null);
  const [statusTab, setStatusTab] = useState<'all' | 'active' | 'favorites' | 'completed'>('all');
  const [search, setSearch] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<ModuleStatus>('planned');
  const [startDate, setStartDate] = useState(TODAY_ISO);
  const [targetDate, setTargetDate] = useState(() => {
    const d = new Date(`${TODAY_ISO}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 21);
    return d.toISOString().slice(0, 10);
  });
  const [error, setError] = useState('');

  const projectModules = store.modules.filter((m) => m.projectId === project.id);
  const projectStates = store.states.filter((s) => s.projectId === project.id);
  const memberMap = new Map(store.members.map((m) => [m.id, m]));

  const filteredModules = useMemo(() => {
    const q = search.trim().toLowerCase();
    return projectModules.filter((m) => {
      if (statusTab === 'active' && !['planned', 'in-progress', 'paused'].includes(m.status)) {
        return false;
      }
      if (statusTab === 'favorites' && !m.isFavorite) return false;
      if (statusTab === 'completed' && m.status !== 'completed') return false;
      if (q && !m.name.toLowerCase().includes(q) && !m.description.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [projectModules, statusTab, search]);

  const openCreate = () => {
    setEditingModule(null);
    setName('');
    setDescription('');
    setStatus('planned');
    setStartDate(TODAY_ISO);
    const d = new Date(`${TODAY_ISO}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 21);
    setTargetDate(d.toISOString().slice(0, 10));
    setError('');
    setShowDialog(true);
  };

  const openEdit = (mod: Module) => {
    setEditingModule(mod);
    setName(mod.name);
    setDescription(mod.description);
    setStatus(mod.status);
    setStartDate(mod.startDate ?? TODAY_ISO);
    setTargetDate(mod.targetDate ?? '');
    setError('');
    setShowDialog(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Module name is required.');
      return;
    }
    if (editingModule) {
      onUpdateModule(editingModule.id, {
        name: name.trim(),
        description: description.trim(),
        status,
        startDate: startDate || null,
        targetDate: targetDate || null,
      });
    } else {
      onCreateModule({
        projectId: project.id,
        name: name.trim(),
        description,
        status,
        startDate: startDate || null,
        targetDate: targetDate || null,
      });
    }
    setEditingModule(null);
    setName('');
    setDescription('');
    setStatus('planned');
    setError('');
    setShowDialog(false);
  };

  return (
    <div className="mx-auto w-full max-w-[1160px] space-y-5 px-5 py-7 sm:px-8 animate-fade-in">
      <PageHeader
        title="Modules"
        description={`Focused cross-cycle workstreams for ${project.name}.`}
        actions={
          <Button variant="primary" size="sm" onClick={openCreate}>
            <Plus className="h-3.5 w-3.5" />
            Add module
          </Button>
        }
      />

      {projectModules.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Tabs
            ariaLabel="Filter modules"
            value={statusTab}
            onChange={setStatusTab}
            items={[
              { key: 'all', label: 'All', count: projectModules.length },
              {
                key: 'active',
                label: 'Active',
                count: projectModules.filter((m) =>
                  ['planned', 'in-progress', 'paused'].includes(m.status)
                ).length,
              },
              {
                key: 'favorites',
                label: 'Favorites',
                count: projectModules.filter((m) => m.isFavorite).length,
              },
              {
                key: 'completed',
                label: 'Completed',
                count: projectModules.filter((m) => m.status === 'completed').length,
              },
            ]}
          />
          <div className="relative w-full sm:w-56">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--fg-muted)]" />
            <Input
              inputSize="sm"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search modules..."
              aria-label="Search modules"
              className="pl-8"
            />
          </div>
        </div>
      )}

      {filteredModules.length === 0 ? (
        <EmptyState
          title={projectModules.length === 0 ? 'No modules yet' : 'No matching modules'}
          description={
            projectModules.length === 0
              ? 'Use Add module above to group related work items into larger deliverables.'
              : 'Try adjusting your search query or status filter.'
          }
          action={
            projectModules.length === 0 ? (
              <Button variant="primary" size="sm" onClick={openCreate}>
                <Plus className="h-3.5 w-3.5" />
                Add module
              </Button>
            ) : (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setSearch('');
                  setStatusTab('all');
                }}
              >
                Reset filters
              </Button>
            )
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 lg:grid-cols-3">
          {filteredModules.map((mod) => {
            const mItems = store.workItems.filter(
              (w) => w.projectId === project.id && w.moduleIds.includes(mod.id)
            );
            const stats = computeProgressStats(mItems, projectStates);
            const lead = memberMap.get(mod.leadId) ?? store.members[0];

            return (
              <div
                key={mod.id}
                className="flex flex-col justify-between rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] p-4 transition-colors hover:border-[var(--border-strong)]"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <select
                      aria-label={`Status for ${mod.name}`}
                      value={mod.status}
                      onChange={(e) =>
                        onUpdateModule(mod.id, { status: e.target.value as ModuleStatus })
                      }
                      className="rounded border border-transparent bg-transparent text-[11px] font-medium text-[var(--fg-secondary)] hover:border-[var(--border)] focus:border-[var(--border-focus)] focus:outline-none"
                    >
                      {(Object.keys(MODULE_STATUS_META) as ModuleStatus[]).map((s) => (
                        <option key={s} value={s}>
                          {MODULE_STATUS_META[s].label}
                        </option>
                      ))}
                    </select>
                    <div className="flex items-center gap-0.5">
                      <IconButton
                        size="xs"
                        label={`Favorite ${mod.name}`}
                        onClick={() => onUpdateModule(mod.id, { isFavorite: !mod.isFavorite })}
                      >
                        <Star
                          className={`h-3.5 w-3.5 ${
                            mod.isFavorite ? 'fill-[var(--fg-primary)] text-[var(--fg-primary)]' : ''
                          }`}
                        />
                      </IconButton>
                      <IconButton
                        size="xs"
                        label={`Edit ${mod.name}`}
                        onClick={() => openEdit(mod)}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </IconButton>
                      <IconButton
                        size="xs"
                        variant="danger"
                        label={`Delete ${mod.name}`}
                        onClick={() => setDeleteTarget(mod)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </IconButton>
                    </div>
                  </div>

                  <h2 className="mt-2 font-display text-[15px] font-semibold text-[var(--fg-primary)]">
                    {mod.name}
                  </h2>
                  <p className="mt-1.5 text-[12px] leading-relaxed text-[var(--fg-secondary)]">
                    {mod.description || 'No description provided.'}
                  </p>
                  <div className="mt-3 flex items-center gap-1.5 font-mono text-[11px] text-[var(--fg-muted)] tabular-nums">
                    <CalendarDays className="h-3 w-3" />
                    {formatShortDate(mod.startDate)} – {formatShortDate(mod.targetDate)}
                  </div>
                </div>

                <div className="mt-4 space-y-3 border-t border-[var(--border)] pt-3">
                  <div className="flex items-center justify-between text-[12px] text-[var(--fg-muted)]">
                    <span className="tabular-nums">
                      {stats.completed} / {stats.total} completed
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
                    <div className="flex items-center gap-2 text-[12px] text-[var(--fg-secondary)] min-w-0">
                      {lead && <MemberAvatar member={lead} size="xs" />}
                      <span className="truncate">{lead?.name ?? 'Unassigned'}</span>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      {onAddWorkItemToModule && (
                        <button
                          type="button"
                          onClick={() => onAddWorkItemToModule(mod.id)}
                          className="inline-flex items-center gap-1 text-[12px] text-[var(--fg-secondary)] hover:text-[var(--fg-primary)] whitespace-nowrap"
                        >
                          <Plus className="h-3 w-3" />
                          Add item
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onOpenModuleWorkItems(mod.id)}
                        className="text-[12px] font-medium text-[var(--fg-primary)] hover:underline whitespace-nowrap"
                      >
                        View items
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
        open={showDialog}
        onClose={() => {
          setShowDialog(false);
          setEditingModule(null);
        }}
        title={editingModule ? 'Edit module' : 'Create module'}
        description={
          editingModule
            ? 'Update module details, status, and schedule.'
            : `Organize deliverables within ${project.name}.`
        }
        size="md"
        onSubmit={handleSubmit}
        footer={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setShowDialog(false);
                setEditingModule(null);
              }}
            >
              Cancel
            </Button>
            <Button variant="primary" size="sm" type="submit">
              {editingModule ? 'Save changes' : 'Create module'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="Module name" htmlFor="mod-name" error={error}>
            <Input
              id="mod-name"
              autoFocus
              type="text"
              hasError={!!error}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError('');
              }}
              placeholder="e.g. Realtime Sync"
            />
          </Field>
          <Field label="Description" htmlFor="mod-desc" hint="Optional">
            <Textarea
              id="mod-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </Field>
          <Field label="Status" htmlFor="mod-status">
            <Select
              id="mod-status"
              value={status}
              onChange={(e) => setStatus(e.target.value as ModuleStatus)}
            >
              {(Object.keys(MODULE_STATUS_META) as ModuleStatus[]).map((s) => (
                <option key={s} value={s}>
                  {MODULE_STATUS_META[s].label}
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Start date" htmlFor="mod-start">
              <Input
                id="mod-start"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="font-mono text-[12px] tabular-nums"
              />
            </Field>
            <Field label="Target date" htmlFor="mod-target">
              <Input
                id="mod-target"
                type="date"
                value={targetDate}
                onChange={(e) => setTargetDate(e.target.value)}
                className="font-mono text-[12px] tabular-nums"
              />
            </Field>
          </div>
        </div>
      </Dialog>

      <ConfirmDialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && onDeleteModule(deleteTarget.id)}
        title="Delete module"
        description={`Delete "${deleteTarget?.name ?? ''}"? Work items linked to this module will not be deleted.`}
        confirmLabel="Delete module"
      />
    </div>
  );
}
