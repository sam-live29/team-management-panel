import React, { useMemo, useState } from 'react';
import { Copy, Globe, Lock, Plus, Search, Settings, Star, Trash2 } from 'lucide-react';
import { ActiveRoute, PlaneStoreState, Project } from '../types/plane';
import { computeProgressStats } from '../utils/planeLogic';
import { AvatarStack } from './Icons';
import { Button, ConfirmDialog, EmptyState, IconButton, Input, PageHeader, Select } from './ui';

type ProjectTypeFilter = 'all' | 'favorites' | 'active' | 'empty';

interface ProjectsDirectoryViewProps {
  store: PlaneStoreState;
  onNavigate: (route: ActiveRoute) => void;
  onToggleFavorite: (projectId: string) => void;
  onOpenNewProject: () => void;
  onOpenNewWorkItem?: (projectId: string) => void;
  onDuplicateProject?: (projectId: string) => void;
  onDeleteProject?: (projectId: string) => void;
}

export function ProjectsDirectoryView({
  store,
  onNavigate,
  onToggleFavorite,
  onOpenNewProject,
  onOpenNewWorkItem,
  onDuplicateProject,
  onDeleteProject,
}: ProjectsDirectoryViewProps) {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<ProjectTypeFilter>('all');
  const [networkFilter, setNetworkFilter] = useState<'all' | 'public' | 'private'>('all');
  const [sortBy, setSortBy] = useState<'name' | 'items' | 'recent'>('name');
  const [deleteTarget, setDeleteTarget] = useState<Project | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = store.projects.filter((p) => {
      if (networkFilter !== 'all' && p.network !== networkFilter) return false;
      if (typeFilter === 'favorites' && !p.isFavorite) return false;
      if (typeFilter === 'active' || typeFilter === 'empty') {
        const count = store.workItems.filter((w) => w.projectId === p.id).length;
        if (typeFilter === 'active' && count === 0) return false;
        if (typeFilter === 'empty' && count > 0) return false;
      }
      if (q && !p.name.toLowerCase().includes(q) && !p.identifier.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'recent') return b.createdAt.localeCompare(a.createdAt);
      if (sortBy === 'items') {
        const ca = store.workItems.filter((w) => w.projectId === a.id).length;
        const cb = store.workItems.filter((w) => w.projectId === b.id).length;
        return cb - ca;
      }
      return a.name.localeCompare(b.name);
    });
  }, [store.projects, store.workItems, search, typeFilter, networkFilter, sortBy]);

  const hasActiveFilters = Boolean(search.trim()) || typeFilter !== 'all' || networkFilter !== 'all';

  return (
    <div className="mx-auto w-full max-w-[1160px] space-y-5 px-5 py-7 sm:px-8 animate-fade-in">
      <PageHeader
        title="Projects"
        description={`${store.projects.length} ${store.projects.length === 1 ? 'project' : 'projects'} in ${store.workspace.name}`}
        actions={
          <Button variant="primary" size="sm" onClick={onOpenNewProject}>
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Add project</span>
          </Button>
        }
      />

      {/* Search, filter, and sort toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="relative min-w-[220px] flex-1 max-w-sm">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--fg-muted)]" />
          <Input
            type="text"
            inputSize="sm"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search projects..."
            aria-label="Search projects"
            className="pl-8"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-[152px]">
            <Select
              aria-label="Filter by project type"
              selectSize="sm"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as ProjectTypeFilter)}
            >
              <option value="all">Type: All</option>
              <option value="favorites">Type: Favorites</option>
              <option value="active">Type: With items</option>
              <option value="empty">Type: Empty</option>
            </Select>
          </div>
          <div className="w-[152px]">
            <Select
              aria-label="Filter by visibility"
              selectSize="sm"
              value={networkFilter}
              onChange={(e) => setNetworkFilter(e.target.value as 'all' | 'public' | 'private')}
            >
              <option value="all">Visibility: All</option>
              <option value="public">Visibility: Public</option>
              <option value="private">Visibility: Private</option>
            </Select>
          </div>
          <div className="w-[140px]">
            <Select
              aria-label="Sort projects"
              selectSize="sm"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'name' | 'items' | 'recent')}
            >
              <option value="name">Sort: Name</option>
              <option value="items">Sort: Items</option>
              <option value="recent">Sort: Recent</option>
            </Select>
          </div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="No matching projects"
          description="Adjust your search query, project type, or visibility filter, or create a new project."
          action={
            hasActiveFilters ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setSearch('');
                  setTypeFilter('all');
                  setNetworkFilter('all');
                }}
              >
                Reset filters
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 lg:grid-cols-3">
          {filtered.map((project) => {
            const items = store.workItems.filter((w) => w.projectId === project.id);
            const states = store.states.filter((s) => s.projectId === project.id);
            const stats = computeProgressStats(items, states);
            const members = store.members.filter((m) => project.memberIds.includes(m.id));
            return (
              <div
                key={project.id}
                className="flex flex-col justify-between rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] p-4 transition-colors hover:border-[var(--border-strong)]"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        onNavigate({
                          kind: 'project',
                          projectId: project.id,
                          section: 'work-items',
                        })
                      }
                      className="flex min-w-0 items-center text-left"
                    >
                      <div className="min-w-0">
                        <h2 className="truncate font-display text-[14px] font-semibold text-[var(--fg-primary)] hover:underline">
                          {project.name}
                        </h2>
                        <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[var(--fg-muted)]">
                          <span className="font-mono">{project.identifier}</span>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1">
                            {project.network === 'public' ? (
                              <Globe className="h-3 w-3" aria-hidden="true" />
                            ) : (
                              <Lock className="h-3 w-3" aria-hidden="true" />
                            )}
                            {project.network === 'public' ? 'Public' : 'Private'}
                          </span>
                        </div>
                      </div>
                    </button>
                    <div className="flex shrink-0 items-center gap-0.5">
                      <IconButton
                        size="xs"
                        label={
                          project.isFavorite
                            ? `Remove ${project.name} from favorites`
                            : `Add ${project.name} to favorites`
                        }
                        onClick={() => onToggleFavorite(project.id)}
                      >
                        <Star
                          className={`h-3.5 w-3.5 ${
                            project.isFavorite
                              ? 'fill-[var(--fg-primary)] text-[var(--fg-primary)]'
                              : 'text-[var(--fg-muted)]'
                          }`}
                        />
                      </IconButton>
                      {onOpenNewWorkItem && (
                        <IconButton
                          size="xs"
                          label={`New work item in ${project.name}`}
                          onClick={() => onOpenNewWorkItem(project.id)}
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </IconButton>
                      )}
                      {onDuplicateProject && (
                        <IconButton
                          size="xs"
                          label={`Duplicate ${project.name}`}
                          onClick={() => onDuplicateProject(project.id)}
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </IconButton>
                      )}
                      <IconButton
                        size="xs"
                        label={`${project.name} settings`}
                        onClick={() =>
                          onNavigate({
                            kind: 'project',
                            projectId: project.id,
                            section: 'settings',
                          })
                        }
                      >
                        <Settings className="h-3.5 w-3.5" />
                      </IconButton>
                      {onDeleteProject && store.projects.length > 1 && (
                        <IconButton
                          size="xs"
                          variant="danger"
                          label={`Delete ${project.name}`}
                          onClick={() => setDeleteTarget(project)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </IconButton>
                      )}
                    </div>
                  </div>

                  <p className="mt-3 line-clamp-2 text-[12px] leading-relaxed text-[var(--fg-secondary)]">
                    {project.description || 'No project description provided.'}
                  </p>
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
                  <div className="flex items-center justify-between">
                    <AvatarStack members={members} max={4} size="xs" />
                    <button
                      type="button"
                      onClick={() =>
                        onNavigate({
                          kind: 'project',
                          projectId: project.id,
                          section: 'work-items',
                        })
                      }
                      className="text-[12px] font-medium text-[var(--fg-primary)] hover:underline whitespace-nowrap"
                    >
                      Open
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget && onDeleteProject) onDeleteProject(deleteTarget.id);
        }}
        title="Delete project"
        description={`Delete "${deleteTarget?.name ?? ''}" and all of its work items, cycles, modules, views, and pages?`}
        confirmLabel="Delete project"
      />
    </div>
  );
}
