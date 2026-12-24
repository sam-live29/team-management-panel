import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  Boxes,
  Check,
  CheckSquare,
  ChevronDown,
  FileText,
  FolderKanban,
  Home,
  Inbox,
  Layers,
  LogOut,
  Mail,
  Moon,
  PanelLeftClose,
  Plus,
  Repeat,
  Settings,
  SlidersHorizontal,
  Star,
  Sun,
  Users,
} from 'lucide-react';
import {
  ActiveRoute,
  GlobalSection,
  PlaneStoreState,
  ProjectSection,
} from '../types/plane';
import { MemberAvatar, PlaneLogo } from './Icons';
import { IconButton } from './ui';

interface SidebarProps {
  store: PlaneStoreState;
  route: ActiveRoute;
  onNavigate: (route: ActiveRoute) => void;
  onOpenNewProject: () => void;
  onOpenNewWorkItem: (projectId?: string) => void;
  onToggleTheme: () => void;
  onSignOut?: () => void;
  collapsed: boolean;
  onCollapse: () => void;
}

const WORKSPACE_NAV_ITEMS: Array<{
  section: GlobalSection;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}> = [
  { section: 'home', label: 'Overview', icon: Home },
  { section: 'your-work', label: 'Your Work', icon: CheckSquare },
  { section: 'projects', label: 'Projects', icon: FolderKanban },
];

const ADMIN_NAV_ITEMS: Array<{
  section: GlobalSection;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}> = [
  { section: 'team', label: 'Team', icon: Users },
  { section: 'email', label: 'Email', icon: Mail },
  { section: 'settings', label: 'Settings', icon: Settings },
];

const PROJECT_NAV_ITEMS: Array<{
  section: ProjectSection;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}> = [
  { section: 'work-items', label: 'Work Items', icon: Layers },
  { section: 'cycles', label: 'Cycles', icon: Repeat },
  { section: 'modules', label: 'Modules', icon: Boxes },
  { section: 'views', label: 'Views', icon: SlidersHorizontal },
  { section: 'pages', label: 'Pages', icon: FileText },
  { section: 'intake', label: 'Intake', icon: Inbox },
  { section: 'analytics', label: 'Analytics', icon: BarChart3 },
  { section: 'settings', label: 'Settings', icon: Settings },
];

export function Sidebar({
  store,
  route,
  onNavigate,
  onOpenNewProject,
  onOpenNewWorkItem,
  onToggleTheme,
  onSignOut,
  collapsed,
  onCollapse,
}: SidebarProps) {
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const switcherRef = useRef<HTMLDivElement>(null);

  const currentUser =
    store.members.find((m) => m.id === store.workspace.currentUserId) ?? store.members[0];

  const activeProject =
    route.kind === 'project'
      ? store.projects.find((p) => p.id === route.projectId) ?? null
      : null;

  const pendingInvites = (store.invitations ?? []).filter((i) => i.status === 'pending').length;

  useEffect(() => {
    if (collapsed && switcherOpen) {
      setSwitcherOpen(false);
    }
  }, [collapsed, switcherOpen]);

  useEffect(() => {
    if (!switcherOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (switcherRef.current && !switcherRef.current.contains(e.target as Node)) {
        setSwitcherOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSwitcherOpen(false);
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [switcherOpen]);

  const handleNav = (next: ActiveRoute) => {
    setSwitcherOpen(false);
    onNavigate(next);
  };

  const navItemClass = (active: boolean) =>
    `flex w-full items-center gap-2.5 rounded-md px-2.5 py-[7px] text-[13px] leading-none transition-colors whitespace-nowrap ${
      active
        ? 'bg-[var(--bg-active)] font-medium text-[var(--fg-primary)]'
        : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
    }`;

  const projectIntakePending = activeProject
    ? store.intakeItems.filter((i) => i.projectId === activeProject.id && i.status === 'pending')
        .length
    : 0;

  const favoriteViews = activeProject
    ? store.views.filter((v) => v.projectId === activeProject.id && v.isFavorite).slice(0, 4)
    : store.views.filter((v) => v.isFavorite).slice(0, 4);

  const isDark =
    store.workspace.theme === 'dark' ||
    (store.workspace.theme === 'system' &&
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-color-scheme: dark)').matches);

  return (
    <aside
      aria-label="Workspace navigation"
      aria-hidden={collapsed}
      className={`h-full shrink-0 overflow-hidden bg-[var(--bg-surface)] text-[var(--fg-primary)] select-none transition-[width,border-color] duration-200 ease-out border-[var(--border)] ${
        collapsed ? 'w-0 border-r-0 pointer-events-none' : 'w-[240px] border-r'
      }`}
    >
      <div className="flex h-full w-[240px] flex-col">
        {/* Top Workspace / Project Context Switcher */}
        <div className="flex h-12 shrink-0 items-center justify-between gap-1 border-b border-[var(--border)] px-2.5">
          <div ref={switcherRef} className="relative min-w-0 flex-1">
            <button
              type="button"
              tabIndex={collapsed ? -1 : 0}
              onClick={() => setSwitcherOpen((prev) => !prev)}
              aria-haspopup="listbox"
              aria-expanded={switcherOpen}
              className="flex h-8 w-full min-w-0 items-center gap-2 rounded-md px-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
            >
              {activeProject ? (
                <span
                  className="h-4 w-4 shrink-0 rounded-[4px] border border-black/10 dark:border-white/15"
                  style={{ backgroundColor: activeProject.color || '#171717' }}
                  aria-hidden="true"
                />
              ) : (
                <PlaneLogo className="h-4 w-4 shrink-0" />
              )}
              <span className="min-w-0 flex-1 truncate text-[13px] font-medium tracking-[-0.01em] text-[var(--fg-primary)]">
                {activeProject ? activeProject.name : store.workspace.name}
              </span>
              <ChevronDown
                className={`h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)] transition-transform ${
                  switcherOpen ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>

            {switcherOpen && (
              <div
                role="listbox"
                aria-label="Switch workspace or project"
                className="fixed left-2.5 top-[50px] z-50 w-[220px] rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] p-1 shadow-popover"
              >
                <button
                  type="button"
                  role="option"
                  aria-selected={route.kind === 'global'}
                  onClick={() => handleNav({ kind: 'global', section: 'home' })}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12.5px] transition-colors hover:bg-[var(--bg-hover)]"
                >
                  <PlaneLogo className="h-3.5 w-3.5 shrink-0" />
                  <span className="min-w-0 flex-1 truncate font-medium text-[var(--fg-primary)]">
                    {store.workspace.name}
                  </span>
                  {route.kind === 'global' && (
                    <Check className="h-3.5 w-3.5 shrink-0 text-[var(--fg-primary)]" />
                  )}
                </button>

                {store.projects.length > 0 && (
                  <>
                    <div className="my-1 border-t border-[var(--border)]" />
                    <div className="px-2 py-1 text-[10.5px] font-medium text-[var(--fg-muted)]">
                      Projects
                    </div>
                    <div className="max-h-56 space-y-0.5 overflow-y-auto">
                      {store.projects.map((project) => {
                        const isSelected = activeProject?.id === project.id;
                        return (
                          <button
                            key={project.id}
                            type="button"
                            role="option"
                            aria-selected={isSelected}
                            onClick={() =>
                              handleNav({
                                kind: 'project',
                                projectId: project.id,
                                section: route.kind === 'project' ? route.section : 'work-items',
                              })
                            }
                            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12.5px] transition-colors hover:bg-[var(--bg-hover)]"
                          >
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-[3px]"
                              style={{ backgroundColor: project.color || '#171717' }}
                              aria-hidden="true"
                            />
                            <span className="min-w-0 flex-1 truncate text-[var(--fg-primary)]">
                              {project.name}
                            </span>
                            {isSelected && (
                              <Check className="h-3.5 w-3.5 shrink-0 text-[var(--fg-primary)]" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}

                <div className="my-1 border-t border-[var(--border)]" />
                <button
                  type="button"
                  onClick={() => {
                    setSwitcherOpen(false);
                    onOpenNewProject();
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12.5px] text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
                >
                  <Plus className="h-3.5 w-3.5 shrink-0" />
                  <span>Create Project</span>
                </button>
              </div>
            )}
          </div>

          <IconButton
            label="Collapse sidebar"
            tabIndex={collapsed ? -1 : 0}
            onClick={onCollapse}
            size="sm"
          >
            <PanelLeftClose className="h-3.5 w-3.5" />
          </IconButton>
        </div>

        {/* Primary Action */}
        <div className="px-2.5 pt-2.5 pb-1">
          <button
            type="button"
            data-tour="sidebar-new-item"
            tabIndex={collapsed ? -1 : 0}
            onClick={() => {
              if (store.projects.length === 0) {
                onOpenNewProject();
              } else {
                onOpenNewWorkItem(activeProject?.id ?? store.projects[0]?.id);
              }
            }}
            className="flex h-8 w-full items-center justify-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--bg-surface)] px-2.5 text-[12.5px] font-medium text-[var(--fg-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" aria-hidden="true" />
            <span>{store.projects.length === 0 ? 'New project' : 'New work item'}</span>
          </button>
        </div>

        {/* Contextual Navigation */}
        <div className="flex-1 overflow-y-auto px-2 py-2">
          {activeProject ? (
            <>
              <button
                type="button"
                tabIndex={collapsed ? -1 : 0}
                onClick={() => handleNav({ kind: 'global', section: 'projects' })}
                className="mb-2 flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-[12px] text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
              >
                <ArrowLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>All Projects</span>
              </button>

              <div className="mb-1.5 flex items-center justify-between gap-2 px-2.5">
                <span className="truncate font-mono text-[10.5px] font-medium uppercase tracking-[0.04em] text-[var(--fg-muted)]">
                  {activeProject.identifier}
                </span>
                {activeProject.isFavorite && (
                  <Star
                    className="h-3 w-3 shrink-0 fill-[var(--fg-muted)] text-[var(--fg-muted)]"
                    aria-label="Favorite project"
                  />
                )}
              </div>

              <nav className="space-y-0.5" aria-label={`${activeProject.name} navigation`}>
                {PROJECT_NAV_ITEMS.map(({ section, label, icon: Icon }) => {
                  const active = route.kind === 'project' && route.section === section;
                  const count = section === 'intake' ? projectIntakePending : 0;
                  return (
                    <button
                      key={section}
                      type="button"
                      tabIndex={collapsed ? -1 : 0}
                      onClick={() =>
                        handleNav({
                          kind: 'project',
                          projectId: activeProject.id,
                          section,
                        })
                      }
                      className={navItemClass(active)}
                    >
                      <Icon
                        className={`h-[15px] w-[15px] shrink-0 ${
                          active ? 'text-[var(--fg-primary)]' : 'text-[var(--fg-muted)]'
                        }`}
                        strokeWidth={1.75}
                      />
                      <span className="flex-1 text-left">{label}</span>
                      {count > 0 && (
                        <span className="font-mono text-[11px] text-[var(--fg-muted)] tabular-nums">
                          {count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>
            </>
          ) : (
            <>
              <nav className="space-y-0.5" aria-label="Workspace">
                {WORKSPACE_NAV_ITEMS.map(({ section, label, icon: Icon }) => {
                  const active = route.kind === 'global' && route.section === section;
                  const badgeCount = section === 'projects' ? store.projects.length : 0;
                  return (
                    <button
                      key={section}
                      type="button"
                      data-tour={`sidebar-${section}`}
                      tabIndex={collapsed ? -1 : 0}
                      onClick={() => handleNav({ kind: 'global', section })}
                      className={navItemClass(active)}
                    >
                      <Icon
                        className={`h-[15px] w-[15px] shrink-0 ${
                          active ? 'text-[var(--fg-primary)]' : 'text-[var(--fg-muted)]'
                        }`}
                        strokeWidth={1.75}
                      />
                      <span className="flex-1 text-left">{label}</span>
                      {badgeCount > 0 && (
                        <span className="font-mono text-[11px] text-[var(--fg-muted)] tabular-nums">
                          {badgeCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>

              <div className="mt-4 border-t border-[var(--border)] pt-3">
                <div className="px-2.5 pb-1.5 text-[11px] font-medium text-[var(--fg-muted)]">
                  Administration
                </div>
                <nav className="space-y-0.5" aria-label="Administration">
                  {ADMIN_NAV_ITEMS.map(({ section, label, icon: Icon }) => {
                    const active = route.kind === 'global' && route.section === section;
                    const badgeCount = section === 'team' ? pendingInvites : 0;
                    return (
                      <button
                        key={section}
                        type="button"
                        data-tour={`sidebar-${section}`}
                        tabIndex={collapsed ? -1 : 0}
                        onClick={() => handleNav({ kind: 'global', section })}
                        className={navItemClass(active)}
                      >
                        <Icon
                          className={`h-[15px] w-[15px] shrink-0 ${
                            active ? 'text-[var(--fg-primary)]' : 'text-[var(--fg-muted)]'
                          }`}
                          strokeWidth={1.75}
                        />
                        <span className="flex-1 text-left">{label}</span>
                        {badgeCount > 0 && (
                          <span className="font-mono text-[11px] text-[var(--fg-muted)] tabular-nums">
                            {badgeCount}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </nav>
              </div>

              <div className="mt-4 border-t border-[var(--border)] pt-3">
                <div className="flex items-center justify-between px-2.5 pb-1.5">
                  <span className="text-[11px] font-medium text-[var(--fg-muted)]">Projects</span>
                  <IconButton
                    label="Create new project"
                    tabIndex={collapsed ? -1 : 0}
                    size="xs"
                    onClick={onOpenNewProject}
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </IconButton>
                </div>

                <div className="space-y-0.5">
                  {store.projects.length === 0 ? (
                    <div className="px-2.5 py-2 text-[12px] text-[var(--fg-muted)]">
                      No projects yet.
                    </div>
                  ) : (
                    store.projects.map((project) => (
                      <button
                        key={project.id}
                        type="button"
                        tabIndex={collapsed ? -1 : 0}
                        onClick={() =>
                          handleNav({
                            kind: 'project',
                            projectId: project.id,
                            section: 'work-items',
                          })
                        }
                        className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-[6px] text-left text-[13px] text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
                      >
                        <span
                          className="h-2 w-2 shrink-0 rounded-[2px]"
                          style={{ backgroundColor: project.color || '#171717' }}
                          aria-hidden="true"
                        />
                        <span className="min-w-0 flex-1 truncate">{project.name}</span>
                        {project.isFavorite && (
                          <Star
                            className="h-3 w-3 shrink-0 fill-[var(--fg-muted)] text-[var(--fg-muted)]"
                            aria-label="Favorite project"
                          />
                        )}
                      </button>
                    ))
                  )}
                </div>
              </div>
            </>
          )}

          {favoriteViews.length > 0 && (
            <div className="mt-4 border-t border-[var(--border)] pt-3">
              <div className="px-2.5 pb-1.5 text-[11px] font-medium text-[var(--fg-muted)]">
                Saved Views
              </div>
              <div className="space-y-0.5">
                {favoriteViews.map((view) => (
                  <button
                    key={view.id}
                    type="button"
                    tabIndex={collapsed ? -1 : 0}
                    onClick={() =>
                      handleNav({
                        kind: 'project',
                        projectId: view.projectId,
                        section: 'views',
                        entityId: view.id,
                      })
                    }
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-[12.5px] text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
                  >
                    <Star className="h-3 w-3 shrink-0 fill-[var(--fg-muted)] text-[var(--fg-muted)]" />
                    <span className="truncate">{view.name}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Account Footer */}
        <div className="shrink-0 border-t border-[var(--border)] p-2">
          <div className="flex items-center justify-between gap-1">
            <button
              type="button"
              tabIndex={collapsed ? -1 : 0}
              onClick={() => handleNav({ kind: 'global', section: 'settings' })}
              className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
            >
              {currentUser && <MemberAvatar member={currentUser} size="sm" decorative />}
              <div className="min-w-0 flex-1">
                <div className="truncate text-[12px] font-medium text-[var(--fg-primary)]">
                  {currentUser?.name}
                </div>
                <div className="truncate text-[11px] text-[var(--fg-muted)]">
                  {currentUser?.role}
                </div>
              </div>
            </button>
            <div className="flex shrink-0 items-center gap-0.5">
              <IconButton
                label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
                tabIndex={collapsed ? -1 : 0}
                onClick={onToggleTheme}
                size="sm"
              >
                {isDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
              </IconButton>
              {onSignOut && (
                <IconButton
                  label="Sign out"
                  tabIndex={collapsed ? -1 : 0}
                  onClick={onSignOut}
                  size="sm"
                  variant="danger"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </IconButton>
              )}
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}
