import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  CircleDot,
  Compass,
  FolderKanban,
  Home,
  Inbox,
  Layers,
  Mail,
  Moon,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  Sun,
  UserCheck,
  Users,
} from 'lucide-react';
import { ActiveRoute, PlaneStoreState } from '../types/plane';
import { StateIcon } from './Icons';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  store: PlaneStoreState;
  onNavigate: (route: ActiveRoute) => void;
  onSelectWorkItem: (workItemId: string) => void;
  onOpenNewWorkItem: () => void;
  onOpenNewProject: () => void;
  onToggleTheme: () => void;
  onStartTour?: () => void;
  onShowChecklist?: () => void;
}

interface CommandItem {
  id: string;
  group: string;
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  run: () => void;
}

export function CommandPalette({
  open,
  onClose,
  store,
  onNavigate,
  onSelectWorkItem,
  onOpenNewWorkItem,
  onOpenNewProject,
  onToggleTheme,
  onStartTour,
  onShowChecklist,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      const t = setTimeout(() => inputRef.current?.focus(), 10);
      return () => clearTimeout(t);
    }
  }, [open]);

  const commands = useMemo<CommandItem[]>(() => {
    const q = query.trim().toLowerCase();
    const list: CommandItem[] = [];

    list.push(
      {
        id: 'act-new-item',
        group: 'Actions',
        title: 'Create work item',
        subtitle: 'Add a task to any project',
        icon: <Plus className="h-4 w-4 text-[var(--fg-secondary)]" />,
        run: () => {
          onClose();
          onOpenNewWorkItem();
        },
      },
      {
        id: 'act-new-project',
        group: 'Actions',
        title: 'Create project',
        subtitle: 'Start a new workspace project',
        icon: <Plus className="h-4 w-4 text-[var(--fg-secondary)]" />,
        run: () => {
          onClose();
          onOpenNewProject();
        },
      },
      {
        id: 'act-toggle-theme',
        group: 'Actions',
        title: store.workspace.theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode',
        subtitle: 'Toggle appearance',
        icon:
          store.workspace.theme === 'dark' ? (
            <Sun className="h-4 w-4 text-[var(--fg-secondary)]" />
          ) : (
            <Moon className="h-4 w-4 text-[var(--fg-secondary)]" />
          ),
        run: () => {
          onToggleTheme();
          onClose();
        },
      },
      ...(onStartTour
        ? [
            {
              id: 'act-start-tour',
              group: 'Actions',
              title: 'Start product tour',
              subtitle: 'Interactive walkthrough of key features',
              icon: <Compass className="h-4 w-4 text-[var(--fg-secondary)]" />,
              run: () => {
                onClose();
                onStartTour();
              },
            },
          ]
        : []),
      ...(onShowChecklist
        ? [
            {
              id: 'act-show-checklist',
              group: 'Actions',
              title: 'Show onboarding checklist',
              subtitle: 'View getting started progress',
              icon: <Sparkles className="h-4 w-4 text-[var(--fg-secondary)]" />,
              run: () => {
                onClose();
                onShowChecklist();
              },
            },
          ]
        : [])
    );

    list.push(
      {
        id: 'nav-home',
        group: 'Navigation',
        title: 'Overview',
        icon: <Home className="h-4 w-4 text-[var(--fg-muted)]" />,
        run: () => {
          onNavigate({ kind: 'global', section: 'home' });
          onClose();
        },
      },
      {
        id: 'nav-your-work',
        group: 'Navigation',
        title: 'Your Work',
        icon: <UserCheck className="h-4 w-4 text-[var(--fg-muted)]" />,
        run: () => {
          onNavigate({ kind: 'global', section: 'your-work' });
          onClose();
        },
      },
      {
        id: 'nav-projects',
        group: 'Navigation',
        title: 'Projects',
        subtitle: 'Browse and manage projects',
        icon: <FolderKanban className="h-4 w-4 text-[var(--fg-muted)]" />,
        run: () => {
          onNavigate({ kind: 'global', section: 'projects' });
          onClose();
        },
      },
      {
        id: 'nav-team',
        group: 'Navigation',
        title: 'Team',
        subtitle: 'Members, invitations, roles',
        icon: <Users className="h-4 w-4 text-[var(--fg-muted)]" />,
        run: () => {
          onNavigate({ kind: 'global', section: 'team' });
          onClose();
        },
      },
      {
        id: 'nav-email',
        group: 'Navigation',
        title: 'Email',
        subtitle: 'Compose, templates, logs',
        icon: <Mail className="h-4 w-4 text-[var(--fg-muted)]" />,
        run: () => {
          onNavigate({ kind: 'global', section: 'email' });
          onClose();
        },
      },
      {
        id: 'nav-settings',
        group: 'Navigation',
        title: 'Settings',
        subtitle: 'General, density, backups',
        icon: <Settings className="h-4 w-4 text-[var(--fg-muted)]" />,
        run: () => {
          onNavigate({ kind: 'global', section: 'settings' });
          onClose();
        },
      }
    );

    for (const project of store.projects) {
      list.push({
        id: `proj-${project.id}`,
        group: 'Projects',
        title: project.name,
        subtitle: `${project.identifier} · Work Items`,
        run: () => {
          onNavigate({ kind: 'project', projectId: project.id, section: 'work-items' });
          onClose();
        },
      });
      if (q) {
        list.push(
          {
            id: `proj-cyc-${project.id}`,
            group: 'Projects',
            title: `${project.name} / Cycles`,
            icon: <RefreshCw className="h-4 w-4 text-[var(--fg-muted)]" />,
            run: () => {
              onNavigate({ kind: 'project', projectId: project.id, section: 'cycles' });
              onClose();
            },
          },
          {
            id: `proj-mod-${project.id}`,
            group: 'Projects',
            title: `${project.name} / Modules`,
            icon: <Layers className="h-4 w-4 text-[var(--fg-muted)]" />,
            run: () => {
              onNavigate({ kind: 'project', projectId: project.id, section: 'modules' });
              onClose();
            },
          },
          {
            id: `proj-in-${project.id}`,
            group: 'Projects',
            title: `${project.name} / Intake`,
            icon: <Inbox className="h-4 w-4 text-[var(--fg-muted)]" />,
            run: () => {
              onNavigate({ kind: 'project', projectId: project.id, section: 'intake' });
              onClose();
            },
          },
          {
            id: `proj-ana-${project.id}`,
            group: 'Projects',
            title: `${project.name} / Analytics`,
            icon: <BarChart3 className="h-4 w-4 text-[var(--fg-muted)]" />,
            run: () => {
              onNavigate({ kind: 'project', projectId: project.id, section: 'analytics' });
              onClose();
            },
          },
          {
            id: `proj-set-${project.id}`,
            group: 'Projects',
            title: `${project.name} / Settings`,
            icon: <Settings className="h-4 w-4 text-[var(--fg-muted)]" />,
            run: () => {
              onNavigate({ kind: 'project', projectId: project.id, section: 'settings' });
              onClose();
            },
          }
        );
      }
    }

    const projectMap = new Map(store.projects.map((p) => [p.id, p]));
    const stateMap = new Map(store.states.map((s) => [s.id, s]));
    const matchedItems = store.workItems.slice(0, q ? 50 : 6);
    for (const item of matchedItems) {
      const proj = projectMap.get(item.projectId);
      const st = stateMap.get(item.stateId);
      const code = proj ? `${proj.identifier}-${item.sequenceId}` : `#${item.sequenceId}`;
      list.push({
        id: `wi-${item.id}`,
        group: 'Work Items',
        title: item.title,
        subtitle: `${code} · ${st?.name ?? 'State'}`,
        icon: st ? (
          <StateIcon group={st.group} color={st.color} size={14} />
        ) : (
          <CircleDot className="h-4 w-4 text-[var(--fg-muted)]" />
        ),
        run: () => {
          onNavigate({ kind: 'project', projectId: item.projectId, section: 'work-items' });
          onSelectWorkItem(item.id);
          onClose();
        },
      });
    }

    for (const page of store.pages.filter((p) => !p.isArchived)) {
      const proj = projectMap.get(page.projectId);
      list.push({
        id: `pg-${page.id}`,
        group: 'Pages',
        title: page.title,
        subtitle: proj?.name ?? 'Page',
        icon: <BookOpen className="h-4 w-4 text-[var(--fg-muted)]" />,
        run: () => {
          onNavigate({
            kind: 'project',
            projectId: page.projectId,
            section: 'pages',
            entityId: page.id,
          });
          onClose();
        },
      });
    }

    if (!q) return list;
    return list.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        (c.subtitle && c.subtitle.toLowerCase().includes(q)) ||
        c.group.toLowerCase().includes(q)
    );
  }, [
    query,
    store,
    onClose,
    onNavigate,
    onOpenNewProject,
    onOpenNewWorkItem,
    onSelectWorkItem,
    onToggleTheme,
  ]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((i) => (commands.length ? (i + 1) % commands.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((i) => (commands.length ? (i - 1 + commands.length) % commands.length : 0));
      } else if (e.key === 'Enter' && commands[activeIndex]) {
        e.preventDefault();
        commands[activeIndex].run();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, commands, activeIndex, onClose]);

  if (!open) return null;

  const groups: Array<{ name: string; entries: Array<{ item: CommandItem; index: number }> }> = [];
  const groupIdx = new Map<string, number>();
  commands.forEach((item, index) => {
    let gi = groupIdx.get(item.group);
    if (gi === undefined) {
      gi = groups.length;
      groupIdx.set(item.group, gi);
      groups.push({ name: item.group, entries: [] });
    }
    groups[gi].entries.push({ item, index });
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 px-4 pt-[12vh] backdrop-blur-[2px] animate-overlay-in dark:bg-black/70"
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[580px] overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] shadow-dialog animate-fade-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 border-b border-[var(--border)] px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-[var(--fg-muted)]" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search work items, projects, pages, or commands..."
            className="w-full bg-transparent text-[13px] text-[var(--fg-primary)] placeholder:text-[var(--fg-placeholder)] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-[var(--border)] bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--fg-muted)] hover:border-[var(--border-strong)] hover:text-[var(--fg-primary)]"
          >
            Esc
          </button>
        </div>

        <div className="max-h-[54vh] overflow-y-auto p-1.5">
          {groups.length === 0 ? (
            <div className="py-10 text-center text-[13px] text-[var(--fg-muted)]">
              No results found for &ldquo;{query}&rdquo;.
            </div>
          ) : (
            groups.map((group) => (
              <div key={group.name} className="mb-1.5 last:mb-0">
                <div className="px-2.5 py-1.5 text-[11px] font-medium text-[var(--fg-muted)]">
                  {group.name}
                </div>
                {group.entries.map(({ item, index }) => {
                  const selected = index === activeIndex;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onMouseEnter={() => setActiveIndex(index)}
                      onClick={item.run}
                      className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left transition-colors ${
                        selected ? 'bg-[var(--bg-hover)] text-[var(--fg-primary)]' : 'text-[var(--fg-secondary)]'
                      }`}
                    >
                      {item.icon && <span className="shrink-0">{item.icon}</span>}
                      <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-[var(--fg-primary)]">
                        {item.title}
                      </span>
                      {item.subtitle && (
                        <span className="shrink-0 font-mono text-[11px] text-[var(--fg-muted)]">
                          {item.subtitle}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[var(--border)] bg-[var(--bg-subtle)] px-4 py-2 text-[11px] text-[var(--fg-muted)]">
          <span>Navigate with arrow keys</span>
          <span className="font-mono">↵ Select · Esc Close</span>
        </div>
      </div>
    </div>
  );
}
