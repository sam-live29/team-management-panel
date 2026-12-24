import React from 'react';
import { ArrowRight, Mail, Plus, Settings, Users } from 'lucide-react';
import { ActiveRoute, PlaneStoreState } from '../types/plane';
import { computeProgressStats, formatShortDate } from '../utils/planeLogic';
import { AvatarStack, PriorityIcon, StateIcon } from './Icons';
import { Button, Card, EmptyState, IconButton, PageHeader } from './ui';

interface HomeViewProps {
  store: PlaneStoreState;
  onNavigate: (route: ActiveRoute) => void;
  onSelectWorkItem: (id: string) => void;
  onOpenNewWorkItem: (projectId?: string) => void;
  onOpenNewProject: () => void;
}

export function HomeView({
  store,
  onNavigate,
  onSelectWorkItem,
  onOpenNewWorkItem,
  onOpenNewProject,
}: HomeViewProps) {
  const currentUser =
    store.members.find((m) => m.id === store.workspace.currentUserId) ?? store.members[0];
  const stateMap = new Map(store.states.map((s) => [s.id, s]));
  const projectMap = new Map(store.projects.map((p) => [p.id, p]));

  const myItems = currentUser
    ? store.workItems.filter((w) => w.assigneeIds.includes(currentUser.id))
    : [];
  const myInProgress = myItems.filter((w) => stateMap.get(w.stateId)?.group === 'started').length;
  const myCompleted = myItems.filter((w) => stateMap.get(w.stateId)?.group === 'completed').length;
  const pendingInvites = (store.invitations ?? []).filter((i) => i.status === 'pending').length;

  const recentOpen = myItems
    .filter((w) => {
      const grp = stateMap.get(w.stateId)?.group;
      return grp !== 'completed' && grp !== 'cancelled';
    })
    .slice(0, 6);

  const formattedDate = new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });

  return (
    <div className="mx-auto w-full max-w-[1160px] space-y-6 px-5 py-7 sm:px-8 animate-fade-in">
      <PageHeader
        title={
          currentUser?.name
            ? `Welcome back, ${currentUser.name.split(' ')[0]}`
            : `Welcome to ${store.workspace.name}`
        }
        description={`${formattedDate} · ${store.workspace.name}`}
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={onOpenNewProject}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>New project</span>
            </Button>
            {store.projects.length > 0 && (
              <Button
                variant="primary"
                size="sm"
                onClick={() => onOpenNewWorkItem(store.projects[0]?.id)}
              >
                New work item
              </Button>
            )}
          </>
        }
      />

      {/* Compact 4-column metric bar */}
      <div className="grid grid-cols-2 divide-y divide-[var(--border)] overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        {[
          {
            label: 'Assigned to you',
            value: myItems.length,
            action: () => onNavigate({ kind: 'global', section: 'your-work' }),
          },
          {
            label: 'In progress',
            value: myInProgress,
            action: () => onNavigate({ kind: 'global', section: 'your-work' }),
          },
          {
            label: 'Completed',
            value: myCompleted,
            action: () => onNavigate({ kind: 'global', section: 'your-work' }),
          },
          {
            label: pendingInvites > 0 ? 'Pending invites' : 'Team members',
            value: pendingInvites > 0 ? pendingInvites : store.members.length,
            action: () =>
              onNavigate({
                kind: 'global',
                section: 'team',
                tab: pendingInvites > 0 ? 'invitations' : 'members',
              }),
          },
        ].map((stat) => (
          <button
            key={stat.label}
            type="button"
            onClick={stat.action}
            className="flex flex-col items-start px-5 py-4 text-left transition-colors hover:bg-[var(--bg-hover)]"
          >
            <span className="text-[12px] text-[var(--fg-muted)]">{stat.label}</span>
            <span className="mt-1 font-display text-[24px] font-semibold tracking-tight text-[var(--fg-primary)] tabular-nums">
              {stat.value}
            </span>
          </button>
        ))}
      </div>

      {/* Main split grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="lg:col-span-7">
          <div className="mb-2.5 flex items-center justify-between">
            <h2 className="font-display text-[13px] font-semibold text-[var(--fg-primary)]">
              Assigned work items
            </h2>
            <button
              type="button"
              onClick={() => onNavigate({ kind: 'global', section: 'your-work' })}
              className="text-[12px] text-[var(--fg-secondary)] hover:text-[var(--fg-primary)] whitespace-nowrap"
            >
              View all
            </button>
          </div>

          {recentOpen.length === 0 ? (
            <EmptyState
              title="No open work items assigned"
              description={
                store.projects.length === 0
                  ? 'Create your first project using the button above to start tracking tasks.'
                  : 'Create a work item or assign an existing task to track it here.'
              }
            />
          ) : (
            <Card className="divide-y divide-[var(--border)] overflow-hidden">
              {recentOpen.map((item) => {
                const st = stateMap.get(item.stateId);
                const proj = projectMap.get(item.projectId);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onNavigate({
                        kind: 'project',
                        projectId: item.projectId,
                        section: 'work-items',
                      });
                      onSelectWorkItem(item.id);
                    }}
                    className="flex h-11 w-full items-center gap-3 px-4 text-left transition-colors hover:bg-[var(--bg-hover)]"
                  >
                    {st && <StateIcon group={st.group} color={st.color} size={14} />}
                    <span className="w-14 shrink-0 font-mono text-[11px] text-[var(--fg-muted)] tabular-nums">
                      {proj?.identifier}-{item.sequenceId}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-[var(--fg-primary)]">
                      {item.title}
                    </span>
                    <PriorityIcon priority={item.priority} />
                    <span className="hidden w-16 shrink-0 text-right font-mono text-[11px] text-[var(--fg-muted)] tabular-nums sm:inline">
                      {formatShortDate(item.targetDate)}
                    </span>
                  </button>
                );
              })}
            </Card>
          )}
        </section>

        <section className="lg:col-span-5">
          <div className="mb-2.5 flex items-center justify-between">
            <h2 className="font-display text-[13px] font-semibold text-[var(--fg-primary)]">
              Projects
            </h2>
            <button
              type="button"
              onClick={() => onNavigate({ kind: 'global', section: 'projects' })}
              className="text-[12px] text-[var(--fg-secondary)] hover:text-[var(--fg-primary)] whitespace-nowrap"
            >
              Browse all
            </button>
          </div>

          {store.projects.length === 0 ? (
            <EmptyState
              title="No projects yet"
              description="Create your first project to organize tasks and docs."
            />
          ) : (
            <div className="space-y-2.5">
              {store.projects.map((project) => {
                const pItems = store.workItems.filter((w) => w.projectId === project.id);
                const pStates = store.states.filter((s) => s.projectId === project.id);
                const stats = computeProgressStats(pItems, pStates);
                const pMembers = store.members.filter((m) => project.memberIds.includes(m.id));
                return (
                  <div
                    key={project.id}
                    className="rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] p-4 transition-colors hover:border-[var(--border-strong)]"
                  >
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
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="truncate text-[13px] font-medium text-[var(--fg-primary)] hover:underline">
                          {project.name}
                        </div>
                        <div className="text-[11px] text-[var(--fg-muted)]">
                          <span className="font-mono">{project.identifier}</span>
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          <span className="tabular-nums">{stats.total} items</span>
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          <span>{project.network === 'public' ? 'Public' : 'Private'}</span>
                        </div>
                      </button>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <AvatarStack members={pMembers} max={3} size="xs" />
                        <IconButton
                          size="xs"
                          label={`New work item in ${project.name}`}
                          onClick={() => onOpenNewWorkItem(project.id)}
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </IconButton>
                      </div>
                    </div>

                    <div className="mt-3.5 flex items-center gap-2.5">
                      <div className="h-1 flex-1 overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                        <div
                          className="h-full rounded-full bg-[var(--fg-primary)] transition-all duration-300"
                          style={{ width: `${stats.percentage}%` }}
                        />
                      </div>
                      <span className="font-mono text-[11px] text-[var(--fg-secondary)] tabular-nums">
                        {stats.percentage}%
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Dedicated workspace section links */}
          <div className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3">
            {[
              {
                label: 'Team',
                hint: `${store.members.length} members`,
                icon: <Users className="h-3.5 w-3.5 text-[var(--fg-muted)]" />,
                section: 'team' as const,
              },
              {
                label: 'Email',
                hint: 'Templates & logs',
                icon: <Mail className="h-3.5 w-3.5 text-[var(--fg-muted)]" />,
                section: 'email' as const,
              },
              {
                label: 'Settings',
                hint: 'Appearance & data',
                icon: <Settings className="h-3.5 w-3.5 text-[var(--fg-muted)]" />,
                section: 'settings' as const,
              },
            ].map((item) => (
              <button
                key={item.section}
                type="button"
                onClick={() => onNavigate({ kind: 'global', section: item.section })}
                className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-left transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]"
              >
                <div className="flex min-w-0 items-center gap-2">
                  {item.icon}
                  <div className="min-w-0">
                    <div className="truncate text-[12px] font-medium text-[var(--fg-primary)]">
                      {item.label}
                    </div>
                    <div className="truncate text-[11px] text-[var(--fg-muted)]">{item.hint}</div>
                  </div>
                </div>
                <ArrowRight className="h-3 w-3 shrink-0 text-[var(--fg-muted)]" />
              </button>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
