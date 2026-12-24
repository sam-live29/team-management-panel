import { useCallback, useEffect, useRef, useState } from 'react';
import { createSeedState } from '../data/seedData';
import {
  Cycle,
  EmailLogEntry,
  EmailPreference,
  IntakeItem,
  IntakeStatus,
  Invitation,
  Label,
  Member,
  MemberRole,
  Module,
  ModuleStatus,
  PageDoc,
  PlaneStoreState,
  Priority,
  Project,
  ProjectNetwork,
  ProjectState,
  SavedView,
  StateGroup,
  ThemeMode,
  WorkItem,
} from '../types/plane';
import { getNextSequenceId } from '../utils/planeLogic';

const STORAGE_KEY = 'plane_workspace_state_v1';
const API_BASE = ((import.meta.env.VITE_API_URL as string | undefined) || '')
  .trim()
  .replace(/\/+$/, '');
const SYNC_TIMEOUT_MS = 15_000;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function apiUrl(endpoint: string): string {
  return API_BASE ? `${API_BASE}${endpoint}` : endpoint;
}

function safeAvatarUrl(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) return '';
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : '';
  } catch {
    return '';
  }
}

function sanitizeClientStore(parsed: PlaneStoreState): PlaneStoreState {
  const base = createSeedState();
  const ws = parsed.workspace;
  const accent =
    typeof ws?.accentColor === 'string' && HEX_COLOR_RE.test(ws.accentColor)
      ? ws.accentColor
      : base.workspace.accentColor;
  const theme: ThemeMode =
    ws?.theme === 'light' || ws?.theme === 'dark' || ws?.theme === 'system'
      ? ws.theme
      : base.workspace.theme;
  const customRoles = Array.isArray(ws?.customRoles)
    ? ws.customRoles
        .filter((r) => r && typeof r.id === 'string' && typeof r.name === 'string' && r.name.trim())
        .slice(0, 25)
    : undefined;
  const emailTemplates = Array.isArray(ws?.emailTemplates)
    ? ws.emailTemplates
        .filter(
          (t) =>
            t &&
            typeof t.id === 'string' &&
            typeof t.name === 'string' &&
            typeof t.subject === 'string' &&
            typeof t.body === 'string'
        )
        .slice(0, 30)
    : undefined;

  return {
    ...base,
    ...parsed,
    workspace: {
      ...base.workspace,
      ...ws,
      theme,
      accentColor: accent,
      compactMode: Boolean(ws?.compactMode),
      customRoles,
      emailTemplates,
      defaultInviteTemplateId:
        typeof ws?.defaultInviteTemplateId === 'string' ? ws.defaultInviteTemplateId : undefined,
    },
    members: Array.isArray(parsed.members)
      ? parsed.members.slice(0, 500).map((m) => ({
          ...m,
          avatarUrl: safeAvatarUrl(m.avatarUrl),
          color: typeof m.color === 'string' && HEX_COLOR_RE.test(m.color) ? m.color : '#27272a',
        }))
      : [],
    projects: Array.isArray(parsed.projects) ? parsed.projects.slice(0, 100) : [],
    states: Array.isArray(parsed.states) ? parsed.states.slice(0, 1000) : [],
    labels: Array.isArray(parsed.labels) ? parsed.labels.slice(0, 1000) : [],
    workItems: Array.isArray(parsed.workItems) ? parsed.workItems.slice(0, 5000) : [],
    cycles: Array.isArray(parsed.cycles) ? parsed.cycles.slice(0, 500) : [],
    modules: Array.isArray(parsed.modules) ? parsed.modules.slice(0, 500) : [],
    views: Array.isArray(parsed.views) ? parsed.views.slice(0, 500) : [],
    pages: Array.isArray(parsed.pages) ? parsed.pages.slice(0, 1000) : [],
    intakeItems: Array.isArray(parsed.intakeItems) ? parsed.intakeItems.slice(0, 1000) : [],
    invitations: Array.isArray(parsed.invitations) ? parsed.invitations.slice(0, 500) : [],
    emailLogs: Array.isArray(parsed.emailLogs) ? parsed.emailLogs.slice(0, 100) : [],
    emailPreferences: Array.isArray(parsed.emailPreferences)
      ? parsed.emailPreferences.slice(0, 500)
      : [],
    ...(parsed.mailState && typeof parsed.mailState === 'object'
      ? { mailState: parsed.mailState }
      : {}),
  };
}

function loadInitialState(): PlaneStoreState {
  if (typeof window === 'undefined') return createSeedState();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createSeedState();
    const parsed = JSON.parse(raw, (key, value) => {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') return undefined;
      return value;
    }) as PlaneStoreState;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || !parsed.workspace || !Array.isArray(parsed.projects)) {
      return createSeedState();
    }
    return sanitizeClientStore(parsed);
  } catch {
    return createSeedState();
  }
}

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 12)}`;
  }
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}-${Date.now().toString(36).slice(-4)}`;
}

async function fetchWithTimeout(input: string, init: RequestInit = {}): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), SYNC_TIMEOUT_MS);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

export function usePlaneStore(authOptions?: {
  isAuthenticated?: boolean;
  persistLocal?: boolean;
  onAuthExpired?: () => void;
}) {
  const isAuthenticated = Boolean(authOptions?.isAuthenticated);
  const persistLocal = authOptions?.persistLocal ?? isAuthenticated;
  const onAuthExpiredRef = useRef(authOptions?.onAuthExpired);
  onAuthExpiredRef.current = authOptions?.onAuthExpired;

  const [state, setState] = useState<PlaneStoreState>(loadInitialState);
  const backendAvailableRef = useRef<boolean>(false);
  const hydratedRef = useRef<boolean>(false);
  const syncTimerRef = useRef<number | null>(null);

  // Hydrate from backend API once authenticated (Vercel serverless /api/store or Express)
  useEffect(() => {
    if (!isAuthenticated) {
      backendAvailableRef.current = false;
      hydratedRef.current = false;
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetchWithTimeout(apiUrl('/api/store'), {
          credentials: 'include',
          headers: { Accept: 'application/json' },
        });
        if (res.status === 401) {
          if (!cancelled) onAuthExpiredRef.current?.();
          return;
        }
        if (!res.ok) {
          return;
        }
        const remote = (await res.json()) as PlaneStoreState;
        if (!cancelled && remote?.workspace && Array.isArray(remote?.projects)) {
          backendAvailableRef.current = true;
          hydratedRef.current = true;
          setState(sanitizeClientStore(remote));
        }
      } catch {
        // Keep localStorage copy if offline without overwriting remote DB
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated]);

  // Persist to localStorage immediately for any authenticated session (Google Firebase or API session)
  // and debounce-sync to backend API only after a successful remote hydrate
  useEffect(() => {
    if (persistLocal) {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      } catch {
        // Ignore storage quota issues
      }
    }

    if (!isAuthenticated || !hydratedRef.current || !backendAvailableRef.current) return;
    if (syncTimerRef.current) {
      window.clearTimeout(syncTimerRef.current);
    }
    syncTimerRef.current = window.setTimeout(() => {
      void fetchWithTimeout(apiUrl('/api/store'), {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(state),
      })
        .then((res) => {
          if (res.status === 401) {
            backendAvailableRef.current = false;
            onAuthExpiredRef.current?.();
          }
        })
        .catch(() => {
          // Keep local state intact if network drops
        });
    }, 300);

    return () => {
      if (syncTimerRef.current) {
        window.clearTimeout(syncTimerRef.current);
      }
    };
  }, [state, isAuthenticated, persistLocal]);

  // Apply theme & display density to documentElement
  useEffect(() => {
    const root = document.documentElement;
    const applyTheme = () => {
      const mode: ThemeMode = state.workspace.theme;
      const prefersDark =
        typeof window !== 'undefined' &&
        window.matchMedia &&
        window.matchMedia('(prefers-color-scheme: dark)').matches;
      const isDark = mode === 'dark' || (mode === 'system' && prefersDark);
      root.classList.toggle('dark', isDark);
    };

    applyTheme();
    root.style.removeProperty('--plane-accent');
    root.style.removeProperty('--plane-accent-hover');
    root.style.removeProperty('--plane-accent-soft');
    root.dataset.density = state.workspace.compactMode ? 'compact' : 'comfortable';

    if (state.workspace.theme === 'system' && window.matchMedia) {
      const mql = window.matchMedia('(prefers-color-scheme: dark)');
      const handler = () => applyTheme();
      mql.addEventListener('change', handler);
      return () => mql.removeEventListener('change', handler);
    }
  }, [state.workspace.theme, state.workspace.compactMode]);

  // Workspace
  const updateWorkspace = useCallback(
    (patch: Partial<PlaneStoreState['workspace']>) => {
      setState((prev) => ({
        ...prev,
        workspace: { ...prev.workspace, ...patch },
      }));
    },
    []
  );

  const resetDemoData = useCallback(() => {
    setState((prev) => {
      const fresh = createSeedState();
      const activeUser = prev.members.find((m) => m.id === prev.workspace.currentUserId);
      return {
        ...fresh,
        workspace: {
          ...fresh.workspace,
          name: prev.workspace.name,
          slug: prev.workspace.slug,
          theme: prev.workspace.theme,
          accentColor: prev.workspace.accentColor,
          currentUserId: activeUser?.id ?? '',
        },
        members: activeUser ? [activeUser] : [],
      };
    });
  }, []);

  const clearLocalCache = useCallback(() => {
    backendAvailableRef.current = false;
    hydratedRef.current = false;
    if (syncTimerRef.current) {
      window.clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
    setState(createSeedState());
  }, []);

  const importStoreState = useCallback((next: PlaneStoreState) => {
    setState(sanitizeClientStore(next));
  }, []);

  const mergeCloudData = useCallback(
    (payload: {
      workspace?: Partial<PlaneStoreState['workspace']> | null;
      projects?: Project[];
      workItems?: WorkItem[];
      states?: ProjectState[];
      labels?: Label[];
      cycles?: Cycle[];
      modules?: Module[];
      views?: SavedView[];
      pages?: PageDoc[];
      intakeItems?: IntakeItem[];
      members?: Member[];
      invitations?: Invitation[];
      emailLogs?: EmailLogEntry[];
      emailPreferences?: EmailPreference[];
      replaceProjects?: boolean;
      replaceWorkItems?: boolean;
    }) => {
      setState((prev) => {
        const nextWorkspace = payload.workspace
          ? { ...prev.workspace, ...payload.workspace }
          : prev.workspace;

        const existingProjMap = new Map(prev.projects.map((p) => [p.id, p]));
        const hasProjectsPayload = payload.projects !== undefined;
        const shouldReplaceProjects =
          hasProjectsPayload && (payload.replaceProjects || (payload.projects?.length ?? 0) > 0);
        const nextProjects = shouldReplaceProjects
          ? (payload.projects ?? []).map((p) => {
              const local = existingProjMap.get(p.id);
              return local
                ? {
                    ...local,
                    ...p,
                    leadId: p.leadId || local.leadId,
                    memberIds: p.memberIds.length > 0 ? p.memberIds : local.memberIds,
                  }
                : {
                    ...p,
                    leadId: p.leadId || nextWorkspace.currentUserId,
                    memberIds:
                      p.memberIds.length > 0 ? p.memberIds : prev.members.map((m) => m.id),
                  };
            })
          : prev.projects;

        const nextStates =
          payload.states && payload.states.length > 0 ? [...payload.states] : [...prev.states];
        for (const p of nextProjects) {
          if (!nextStates.some((s) => s.projectId === p.id)) {
            nextStates.push(
              { id: `${p.id}-backlog`, projectId: p.id, name: 'Backlog', group: 'backlog', color: '#94a3b8', order: 0 },
              { id: `${p.id}-todo`, projectId: p.id, name: 'Todo', group: 'unstarted', color: '#3f76ff', order: 1 },
              { id: `${p.id}-in-progress`, projectId: p.id, name: 'In Progress', group: 'started', color: '#f59e0b', order: 2 },
              { id: `${p.id}-done`, projectId: p.id, name: 'Done', group: 'completed', color: '#16a34a', order: 3 },
              { id: `${p.id}-cancelled`, projectId: p.id, name: 'Cancelled', group: 'cancelled', color: '#dc2626', order: 4 }
            );
          }
        }

        const existingWiMap = new Map(prev.workItems.map((w) => [w.id, w]));
        const hasWorkItemsPayload = payload.workItems !== undefined;
        const shouldReplaceWorkItems =
          hasWorkItemsPayload && (payload.replaceWorkItems || (payload.workItems?.length ?? 0) > 0);
        const nextWorkItems = shouldReplaceWorkItems
          ? (payload.workItems ?? []).map((w) => {
              const local = existingWiMap.get(w.id);
              return local
                ? {
                    ...local,
                    ...w,
                    subItems: w.subItems.length > 0 ? w.subItems : local.subItems,
                    comments: w.comments.length > 0 ? w.comments : local.comments,
                    subscribedIds:
                      w.subscribedIds.length > 0 ? w.subscribedIds : local.subscribedIds,
                  }
                : {
                    ...w,
                    createdById: w.createdById || nextWorkspace.currentUserId,
                    subscribedIds:
                      w.subscribedIds.length > 0
                        ? w.subscribedIds
                        : nextWorkspace.currentUserId
                        ? [nextWorkspace.currentUserId]
                        : [],
                  };
            })
          : prev.workItems;

        return sanitizeClientStore({
          ...prev,
          workspace: nextWorkspace,
          projects: nextProjects,
          states: nextStates,
          labels:
            payload.labels && payload.labels.length > 0 ? payload.labels : prev.labels,
          workItems: nextWorkItems,
          cycles:
            payload.cycles && payload.cycles.length > 0 ? payload.cycles : prev.cycles,
          modules:
            payload.modules && payload.modules.length > 0 ? payload.modules : prev.modules,
          views: payload.views && payload.views.length > 0 ? payload.views : prev.views,
          pages: payload.pages && payload.pages.length > 0 ? payload.pages : prev.pages,
          intakeItems:
            payload.intakeItems && payload.intakeItems.length > 0
              ? payload.intakeItems
              : prev.intakeItems,
          members:
            payload.members && payload.members.length > 0 ? payload.members : prev.members,
          invitations:
            payload.invitations && payload.invitations.length > 0
              ? payload.invitations
              : prev.invitations,
          emailLogs:
            payload.emailLogs && payload.emailLogs.length > 0
              ? payload.emailLogs
              : prev.emailLogs,
          emailPreferences:
            payload.emailPreferences && payload.emailPreferences.length > 0
              ? payload.emailPreferences
              : prev.emailPreferences,
        });
      });
    },
    []
  );

  const setEmailPreference = useCallback(
    (input: {
      email: string;
      status: 'subscribed' | 'unsubscribed';
      source: EmailPreference['source'];
      consentConfirmed?: boolean;
      consentNote?: string;
    }) => {
      const normalized = input.email.trim().toLowerCase();
      if (!normalized) return;
      const now = new Date().toISOString();
      const id = `pref-${normalized.replace(/[^a-z0-9]/g, '_').slice(0, 96)}`;
      setState((prev) => {
        const list = prev.emailPreferences ?? [];
        const existing = list.find((p) => p.email.toLowerCase() === normalized);
        const nextRecord: EmailPreference = {
          id: existing?.id || id,
          email: normalized,
          status: input.status,
          updatedAt: now,
          subscribedAt: input.status === 'subscribed' ? now : existing?.subscribedAt,
          unsubscribedAt: input.status === 'unsubscribed' ? now : existing?.unsubscribedAt,
          source: input.source,
          consentConfirmed:
            input.status === 'subscribed'
              ? Boolean(input.consentConfirmed)
              : existing?.consentConfirmed,
          consentNote: input.consentNote ?? existing?.consentNote,
        };
        return {
          ...prev,
          emailPreferences: [
            nextRecord,
            ...list.filter((p) => p.email.toLowerCase() !== normalized),
          ].slice(0, 500),
        };
      });
    },
    []
  );

  const addEmailLog = useCallback((entry: Omit<EmailLogEntry, 'id'> & { id?: string }) => {
    const record: EmailLogEntry = {
      ...entry,
      id:
        entry.id?.trim() ||
        (entry.sentAt
          ? `mail-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
          : makeId('mail')),
    };
    setState((prev) => ({
      ...prev,
      emailLogs: [record, ...(prev.emailLogs ?? []).filter((e) => e.id !== record.id)].slice(0, 100),
    }));
  }, []);

  const deleteEmailLog = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      emailLogs: (prev.emailLogs ?? []).filter((entry) => entry.id !== id),
    }));
  }, []);

  const updateMailState = useCallback(
    (
      updater:
        | NonNullable<PlaneStoreState['mailState']>
        | ((prev: NonNullable<PlaneStoreState['mailState']>) => NonNullable<PlaneStoreState['mailState']>)
    ) => {
      const empty: NonNullable<PlaneStoreState['mailState']> = {
        readIds: [],
        starredIds: [],
        archivedIds: [],
        trashedIds: [],
        hiddenIds: [],
        labels: ['Important', 'Follow-up'],
        labelMap: {},
        drafts: [],
        signature: '',
        density: 'comfortable',
        defaultFolder: 'all',
      };
      setState((prev) => {
        const current = prev.mailState ?? empty;
        const next = typeof updater === 'function' ? updater(current) : updater;
        return {
          ...prev,
          mailState: next,
        };
      });
    },
    []
  );

  const syncAuthenticatedUser = useCallback(
    (profile: { name: string; email: string; avatarUrl: string }) => {
      const normalizedEmail = profile.email.trim().toLowerCase();
      if (!normalizedEmail) return;
      const nextName =
        profile.name.trim() || normalizedEmail.split('@')[0] || 'Member';
      const nextAvatar = profile.avatarUrl || '';
      const initials =
        nextName
          .split(/[\s._-]+/)
          .filter(Boolean)
          .map((part) => part[0] ?? '')
          .join('')
          .slice(0, 2)
          .toUpperCase() || 'AD';

      setState((prev) => {
        // 1. Match existing member by real email
        const byEmail = prev.members.find((m) => m.email.toLowerCase() === normalizedEmail);
        if (byEmail) {
          const needsUpdate =
            prev.workspace.currentUserId !== byEmail.id ||
            (nextAvatar && byEmail.avatarUrl !== nextAvatar);
          if (!needsUpdate) return prev;
          return {
            ...prev,
            workspace: { ...prev.workspace, currentUserId: byEmail.id },
            members: prev.members.map((m) =>
              m.id === byEmail.id
                ? { ...m, avatarUrl: nextAvatar || m.avatarUrl }
                : m
            ),
          };
        }

        // 2. Replace legacy placeholder mem-owner if present
        const legacyOwner = prev.members.find(
          (m) => m.id === 'mem-owner' && m.email.toLowerCase() === 'admin@cloaktail.com'
        );
        if (legacyOwner) {
          return {
            ...prev,
            workspace: { ...prev.workspace, currentUserId: legacyOwner.id },
            members: prev.members.map((m) =>
              m.id === legacyOwner.id
                ? {
                    ...m,
                    name: nextName,
                    email: normalizedEmail,
                    avatarUrl: nextAvatar,
                    initials,
                  }
                : m
            ),
          };
        }

        // 3. No matching member — create real member (Admin if first user in workspace)
        const pendingInvite = (prev.invitations ?? []).find(
          (i) => i.email.toLowerCase() === normalizedEmail && i.status === 'pending'
        );
        const role: MemberRole =
          prev.members.length === 0 ? 'Admin' : pendingInvite?.role ?? 'Member';
        const newMember: Member = {
          id: makeId('mem'),
          name: nextName,
          email: normalizedEmail,
          role,
          title: pendingInvite?.title || (role === 'Admin' ? 'Workspace Owner' : role),
          avatarUrl: nextAvatar,
          initials,
          color: '#27272a',
        };
        return {
          ...prev,
          workspace: { ...prev.workspace, currentUserId: newMember.id },
          members: [...prev.members, newMember],
          projects: prev.projects.map((p) => ({
            ...p,
            memberIds: p.memberIds.includes(newMember.id)
              ? p.memberIds
              : [...p.memberIds, newMember.id],
          })),
          invitations: pendingInvite
            ? (prev.invitations ?? []).map((i) =>
                i.id === pendingInvite.id ? { ...i, status: 'accepted' } : i
              )
            : prev.invitations ?? [],
        };
      });
    },
    []
  );

  // Projects
  const createProject = useCallback(
    (input: {
      name: string;
      identifier: string;
      description: string;
      color?: string;
      network: ProjectNetwork;
      leadId?: string;
    }): Project => {
      const id = makeId('proj');
      const project: Project = {
        id,
        name: input.name.trim(),
        identifier: input.identifier.trim().toUpperCase().slice(0, 5) || 'PRJ',
        description: input.description.trim(),
        icon: 'layers',
        color: input.color || '#171717',
        network: input.network,
        leadId: input.leadId || state.workspace.currentUserId,
        memberIds: state.members.map((m) => m.id),
        isFavorite: false,
        createdAt: new Date().toISOString(),
        coverGradient: '',
      };
      const defaultStates: ProjectState[] = [
        { id: `${id}-backlog`, projectId: id, name: 'Backlog', group: 'backlog', color: '#94a3b8', order: 0 },
        { id: `${id}-todo`, projectId: id, name: 'Todo', group: 'unstarted', color: '#3f76ff', order: 1 },
        { id: `${id}-in-progress`, projectId: id, name: 'In Progress', group: 'started', color: '#f59e0b', order: 2 },
        { id: `${id}-done`, projectId: id, name: 'Done', group: 'completed', color: '#16a34a', order: 3 },
        { id: `${id}-cancelled`, projectId: id, name: 'Cancelled', group: 'cancelled', color: '#dc2626', order: 4 },
      ];
      setState((prev) => ({
        ...prev,
        projects: [...prev.projects, project],
        states: [...prev.states, ...defaultStates],
      }));
      return project;
    },
    [state.members, state.workspace.currentUserId]
  );

  const updateProject = useCallback((projectId: string, patch: Partial<Project>) => {
    setState((prev) => ({
      ...prev,
      projects: prev.projects.map((p) => (p.id === projectId ? { ...p, ...patch } : p)),
    }));
  }, []);

  const toggleProjectFavorite = useCallback((projectId: string) => {
    setState((prev) => ({
      ...prev,
      projects: prev.projects.map((p) =>
        p.id === projectId ? { ...p, isFavorite: !p.isFavorite } : p
      ),
    }));
  }, []);

  const deleteProject = useCallback((projectId: string) => {
    setState((prev) => {
      if (prev.projects.length <= 1) return prev;
      return {
        ...prev,
        projects: prev.projects.filter((p) => p.id !== projectId),
        states: prev.states.filter((s) => s.projectId !== projectId),
        labels: prev.labels.filter((l) => l.projectId !== projectId),
        workItems: prev.workItems.filter((w) => w.projectId !== projectId),
        cycles: prev.cycles.filter((c) => c.projectId !== projectId),
        modules: prev.modules.filter((m) => m.projectId !== projectId),
        views: prev.views.filter((v) => v.projectId !== projectId),
        pages: prev.pages.filter((p) => p.projectId !== projectId),
        intakeItems: prev.intakeItems.filter((i) => i.projectId !== projectId),
      };
    });
  }, []);

  const duplicateProject = useCallback((projectId: string): Project | null => {
    const newId = makeId('proj');
    let created: Project | null = null;
    setState((prev) => {
      const source = prev.projects.find((p) => p.id === projectId);
      if (!source) return prev;
      const baseIdent = source.identifier.slice(0, 4);
      let candidate = `${baseIdent}2`.slice(0, 5);
      let suffix = 2;
      while (prev.projects.some((p) => p.identifier === candidate)) {
        suffix += 1;
        candidate = `${source.identifier.slice(0, 4)}${suffix}`.slice(0, 5);
      }
      const copy: Project = {
        ...source,
        id: newId,
        name: `${source.name} (Copy)`,
        identifier: candidate,
        isFavorite: false,
        createdAt: new Date().toISOString(),
      };
      created = copy;
      const sourceStates = prev.states.filter((s) => s.projectId === projectId);
      const copiedStates: ProjectState[] =
        sourceStates.length > 0
          ? sourceStates.map((s) => ({
              ...s,
              id: makeId('st'),
              projectId: newId,
            }))
          : [
              { id: `${newId}-backlog`, projectId: newId, name: 'Backlog', group: 'backlog', color: '#94a3b8', order: 0 },
              { id: `${newId}-todo`, projectId: newId, name: 'Todo', group: 'unstarted', color: '#3f76ff', order: 1 },
              { id: `${newId}-in-progress`, projectId: newId, name: 'In Progress', group: 'started', color: '#f59e0b', order: 2 },
              { id: `${newId}-done`, projectId: newId, name: 'Done', group: 'completed', color: '#16a34a', order: 3 },
              { id: `${newId}-cancelled`, projectId: newId, name: 'Cancelled', group: 'cancelled', color: '#dc2626', order: 4 },
            ];
      const copiedLabels: Label[] = prev.labels
        .filter((l) => l.projectId === projectId)
        .map((l) => ({
          ...l,
          id: makeId('lbl'),
          projectId: newId,
        }));
      return {
        ...prev,
        projects: [...prev.projects, copy],
        states: [...prev.states, ...copiedStates],
        labels: [...prev.labels, ...copiedLabels],
      };
    });
    return created;
  }, []);

  // Members & Invitations
  const updateMember = useCallback((memberId: string, patch: Partial<Member>) => {
    setState((prev) => ({
      ...prev,
      members: prev.members.map((m) => {
        if (m.id !== memberId) return m;
        const nextName = patch.name !== undefined ? patch.name.trim() || m.name : m.name;
        const initials = nextName
          .split(/\s+/)
          .map((part) => part[0] ?? '')
          .join('')
          .slice(0, 2)
          .toUpperCase() || m.initials;
        return { ...m, ...patch, name: nextName, initials };
      }),
    }));
  }, []);

  const removeMember = useCallback((memberId: string) => {
    setState((prev) => {
      if (prev.members.length <= 1) return prev;
      if (memberId === prev.workspace.currentUserId) return prev;
      const target = prev.members.find((m) => m.id === memberId);
      const adminCount = prev.members.filter((m) => m.role === 'Admin').length;
      if (target?.role === 'Admin' && adminCount <= 1) return prev;
      return {
        ...prev,
        members: prev.members.filter((m) => m.id !== memberId),
        projects: prev.projects.map((p) => ({
          ...p,
          memberIds: p.memberIds.filter((id) => id !== memberId),
          leadId: p.leadId === memberId ? prev.workspace.currentUserId : p.leadId,
        })),
        workItems: prev.workItems.map((w) => ({
          ...w,
          assigneeIds: w.assigneeIds.filter((id) => id !== memberId),
          subscribedIds: w.subscribedIds.filter((id) => id !== memberId),
        })),
      };
    });
  }, []);

  const inviteMember = useCallback(
    (input: { email: string; role: MemberRole; title?: string }): Invitation => {
      const inv: Invitation = {
        id: makeId('inv'),
        email: input.email.trim().toLowerCase(),
        role: input.role,
        title: (input.title ?? '').trim() || input.role,
        invitedById: state.workspace.currentUserId,
        createdAt: new Date().toISOString(),
        status: 'pending',
      };
      setState((prev) => ({
        ...prev,
        invitations: [inv, ...(prev.invitations ?? [])],
      }));
      return inv;
    },
    [state.workspace.currentUserId]
  );

  const acceptInvitation = useCallback((invitationId: string): Member | null => {
    let createdMember: Member | null = null;
    setState((prev) => {
      const invitations = prev.invitations ?? [];
      const inv = invitations.find((i) => i.id === invitationId && i.status === 'pending');
      if (!inv) return prev;
      const localPart = inv.email.split('@')[0] ?? 'member';
      const displayName = localPart
        .replace(/[._-]+/g, ' ')
        .replace(/\b\w/g, (c) => c.toUpperCase());
      const initials = displayName
        .split(/\s+/)
        .map((p) => p[0] ?? '')
        .join('')
        .slice(0, 2)
        .toUpperCase() || 'MB';
      const member: Member = {
        id: makeId('mem'),
        name: displayName,
        email: inv.email,
        role: inv.role,
        title: inv.title || inv.role,
        avatarUrl: '',
        initials,
        color: '#27272a',
      };
      createdMember = member;
      return {
        ...prev,
        members: [...prev.members, member],
        projects: prev.projects.map((p) => ({
          ...p,
          memberIds: p.memberIds.includes(member.id) ? p.memberIds : [...p.memberIds, member.id],
        })),
        invitations: invitations.map((i) =>
          i.id === invitationId ? { ...i, status: 'accepted' } : i
        ),
      };
    });
    return createdMember;
  }, []);

  const revokeInvitation = useCallback((invitationId: string) => {
    setState((prev) => ({
      ...prev,
      invitations: (prev.invitations ?? []).map((i) =>
        i.id === invitationId ? { ...i, status: 'revoked' } : i
      ),
    }));
  }, []);

  // Work Items
  const createWorkItem = useCallback(
    (input: {
      projectId: string;
      title: string;
      description?: string;
      stateId?: string;
      priority?: Priority;
      assigneeIds?: string[];
      labelIds?: string[];
      cycleId?: string | null;
      moduleIds?: string[];
      estimatePoint?: number | null;
      startDate?: string | null;
      targetDate?: string | null;
    }): WorkItem => {
      const now = new Date().toISOString();
      const newId = makeId('wi');
      let createdItem: WorkItem | null = null;

      setState((prev) => {
        const seq = getNextSequenceId(prev.workItems, input.projectId);
        const fallbackState =
          prev.states.find((s) => s.projectId === input.projectId && s.group === 'backlog') ??
          prev.states.find((s) => s.projectId === input.projectId);
        const chosenStateId = input.stateId || fallbackState?.id || `${input.projectId}-backlog`;
        const chosenState = prev.states.find((s) => s.id === chosenStateId);

        const item: WorkItem = {
          id: newId,
          projectId: input.projectId,
          sequenceId: seq,
          title: input.title.trim(),
          description: (input.description ?? '').trim(),
          stateId: chosenStateId,
          priority: input.priority ?? 'none',
          assigneeIds: input.assigneeIds ?? [],
          labelIds: input.labelIds ?? [],
          cycleId: input.cycleId ?? null,
          moduleIds: input.moduleIds ?? [],
          estimatePoint: input.estimatePoint ?? null,
          startDate: input.startDate ?? null,
          targetDate: input.targetDate ?? null,
          completedAt: chosenState?.group === 'completed' ? now : null,
          createdById: prev.workspace.currentUserId,
          createdAt: now,
          updatedAt: now,
          subscribedIds: [prev.workspace.currentUserId],
          subItems: [],
          comments: [
            {
              id: makeId('act'),
              authorId: prev.workspace.currentUserId,
              body: 'created this work item.',
              createdAt: now,
              kind: 'activity',
            },
          ],
        };
        createdItem = item;
        return {
          ...prev,
          workItems: [item, ...prev.workItems],
        };
      });

      return (
        createdItem ?? {
          id: newId,
          projectId: input.projectId,
          sequenceId: 1,
          title: input.title.trim(),
          description: input.description ?? '',
          stateId: input.stateId ?? '',
          priority: input.priority ?? 'none',
          assigneeIds: input.assigneeIds ?? [],
          labelIds: input.labelIds ?? [],
          cycleId: input.cycleId ?? null,
          moduleIds: input.moduleIds ?? [],
          estimatePoint: input.estimatePoint ?? null,
          startDate: input.startDate ?? null,
          targetDate: input.targetDate ?? null,
          completedAt: null,
          createdById: state.workspace.currentUserId,
          createdAt: now,
          updatedAt: now,
          subscribedIds: [],
          subItems: [],
          comments: [],
        }
      );
    },
    [state.workspace.currentUserId]
  );

  const updateWorkItem = useCallback((id: string, patch: Partial<WorkItem>) => {
    const now = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      workItems: prev.workItems.map((item) => {
        if (item.id !== id) return item;
        let completedAt = item.completedAt;
        if (patch.stateId && patch.stateId !== item.stateId) {
          const nextState = prev.states.find((s) => s.id === patch.stateId);
          if (nextState?.group === 'completed') {
            completedAt = now;
          } else {
            completedAt = null;
          }
        }
        return {
          ...item,
          ...patch,
          completedAt: patch.completedAt !== undefined ? patch.completedAt : completedAt,
          updatedAt: now,
        };
      }),
    }));
  }, []);

  const deleteWorkItem = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      workItems: prev.workItems.filter((item) => item.id !== id),
    }));
  }, []);

  const duplicateWorkItem = useCallback((id: string) => {
    const now = new Date().toISOString();
    setState((prev) => {
      const source = prev.workItems.find((i) => i.id === id);
      if (!source) return prev;
      const seq = getNextSequenceId(prev.workItems, source.projectId);
      const copy: WorkItem = {
        ...source,
        id: makeId('wi'),
        sequenceId: seq,
        title: `${source.title} (Copy)`,
        createdAt: now,
        updatedAt: now,
        comments: [
          {
            id: makeId('act'),
            authorId: prev.workspace.currentUserId,
            body: 'duplicated this work item.',
            createdAt: now,
            kind: 'activity',
          },
        ],
      };
      return { ...prev, workItems: [copy, ...prev.workItems] };
    });
  }, []);

  const addSubItem = useCallback((workItemId: string, title: string) => {
    const trimmed = title.trim();
    if (!trimmed) return;
    const now = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      workItems: prev.workItems.map((i) =>
        i.id === workItemId
          ? {
              ...i,
              updatedAt: now,
              subItems: [...i.subItems, { id: makeId('si'), title: trimmed, completed: false }],
            }
          : i
      ),
    }));
  }, []);

  const toggleSubItem = useCallback((workItemId: string, subItemId: string) => {
    const now = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      workItems: prev.workItems.map((i) =>
        i.id === workItemId
          ? {
              ...i,
              updatedAt: now,
              subItems: i.subItems.map((s) =>
                s.id === subItemId ? { ...s, completed: !s.completed } : s
              ),
            }
          : i
      ),
    }));
  }, []);

  const deleteSubItem = useCallback((workItemId: string, subItemId: string) => {
    setState((prev) => ({
      ...prev,
      workItems: prev.workItems.map((i) =>
        i.id === workItemId
          ? { ...i, subItems: i.subItems.filter((s) => s.id !== subItemId) }
          : i
      ),
    }));
  }, []);

  const addComment = useCallback((workItemId: string, body: string) => {
    const trimmed = body.trim();
    if (!trimmed) return;
    const now = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      workItems: prev.workItems.map((i) =>
        i.id === workItemId
          ? {
              ...i,
              updatedAt: now,
              comments: [
                ...i.comments,
                {
                  id: makeId('cm'),
                  authorId: prev.workspace.currentUserId,
                  body: trimmed,
                  createdAt: now,
                  kind: 'comment',
                },
              ],
            }
          : i
      ),
    }));
  }, []);

  // States & Labels
  const addState = useCallback(
    (projectId: string, name: string, group: StateGroup, color: string) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      setState((prev) => {
        const projectStates = prev.states.filter((s) => s.projectId === projectId);
        const nextOrder = projectStates.reduce((m, s) => Math.max(m, s.order), -1) + 1;
        return {
          ...prev,
          states: [
            ...prev.states,
            { id: makeId('st'), projectId, name: trimmed, group, color, order: nextOrder },
          ],
        };
      });
    },
    []
  );

  const deleteState = useCallback((stateId: string) => {
    setState((prev) => {
      const target = prev.states.find((s) => s.id === stateId);
      if (!target) return prev;
      const fallback = prev.states.find(
        (s) => s.projectId === target.projectId && s.id !== stateId
      );
      if (!fallback) return prev;
      return {
        ...prev,
        states: prev.states.filter((s) => s.id !== stateId),
        workItems: prev.workItems.map((w) =>
          w.stateId === stateId ? { ...w, stateId: fallback.id } : w
        ),
      };
    });
  }, []);

  const addLabel = useCallback((projectId: string, name: string, color: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const label: Label = { id: makeId('lbl'), projectId, name: trimmed, color };
    setState((prev) => ({ ...prev, labels: [...prev.labels, label] }));
  }, []);

  const deleteLabel = useCallback((labelId: string) => {
    setState((prev) => ({
      ...prev,
      labels: prev.labels.filter((l) => l.id !== labelId),
      workItems: prev.workItems.map((w) => ({
        ...w,
        labelIds: w.labelIds.filter((id) => id !== labelId),
      })),
    }));
  }, []);

  // Cycles
  const createCycle = useCallback(
    (input: {
      projectId: string;
      name: string;
      description: string;
      startDate: string;
      endDate: string;
    }): Cycle => {
      const cycle: Cycle = {
        id: makeId('cyc'),
        projectId: input.projectId,
        name: input.name.trim(),
        description: input.description.trim(),
        startDate: input.startDate,
        endDate: input.endDate,
        ownerId: state.workspace.currentUserId,
        isFavorite: false,
      };
      setState((prev) => ({ ...prev, cycles: [cycle, ...prev.cycles] }));
      return cycle;
    },
    [state.workspace.currentUserId]
  );

  const updateCycle = useCallback((cycleId: string, patch: Partial<Cycle>) => {
    setState((prev) => ({
      ...prev,
      cycles: prev.cycles.map((c) => (c.id === cycleId ? { ...c, ...patch } : c)),
    }));
  }, []);

  const toggleCycleFavorite = useCallback((cycleId: string) => {
    setState((prev) => ({
      ...prev,
      cycles: prev.cycles.map((c) => (c.id === cycleId ? { ...c, isFavorite: !c.isFavorite } : c)),
    }));
  }, []);

  const deleteCycle = useCallback((cycleId: string) => {
    setState((prev) => ({
      ...prev,
      cycles: prev.cycles.filter((c) => c.id !== cycleId),
      workItems: prev.workItems.map((w) => (w.cycleId === cycleId ? { ...w, cycleId: null } : w)),
    }));
  }, []);

  // Modules
  const createModule = useCallback(
    (input: {
      projectId: string;
      name: string;
      description: string;
      status: ModuleStatus;
      startDate: string | null;
      targetDate: string | null;
    }): Module => {
      const mod: Module = {
        id: makeId('mod'),
        projectId: input.projectId,
        name: input.name.trim(),
        description: input.description.trim(),
        status: input.status,
        startDate: input.startDate,
        targetDate: input.targetDate,
        leadId: state.workspace.currentUserId,
        memberIds: [state.workspace.currentUserId],
        isFavorite: false,
      };
      setState((prev) => ({ ...prev, modules: [mod, ...prev.modules] }));
      return mod;
    },
    [state.workspace.currentUserId]
  );

  const updateModule = useCallback((moduleId: string, patch: Partial<Module>) => {
    setState((prev) => ({
      ...prev,
      modules: prev.modules.map((m) => (m.id === moduleId ? { ...m, ...patch } : m)),
    }));
  }, []);

  const deleteModule = useCallback((moduleId: string) => {
    setState((prev) => ({
      ...prev,
      modules: prev.modules.filter((m) => m.id !== moduleId),
      workItems: prev.workItems.map((w) => ({
        ...w,
        moduleIds: w.moduleIds.filter((id) => id !== moduleId),
      })),
    }));
  }, []);

  // Saved Views
  const createView = useCallback(
    (input: Omit<SavedView, 'id' | 'createdById' | 'createdAt'>): SavedView => {
      const view: SavedView = {
        ...input,
        id: makeId('vw'),
        createdById: state.workspace.currentUserId,
        createdAt: new Date().toISOString(),
      };
      setState((prev) => ({ ...prev, views: [view, ...prev.views] }));
      return view;
    },
    [state.workspace.currentUserId]
  );

  const updateView = useCallback((viewId: string, patch: Partial<SavedView>) => {
    setState((prev) => ({
      ...prev,
      views: prev.views.map((v) => (v.id === viewId ? { ...v, ...patch } : v)),
    }));
  }, []);

  const duplicateView = useCallback((viewId: string): SavedView | null => {
    let copy: SavedView | null = null;
    setState((prev) => {
      const source = prev.views.find((v) => v.id === viewId);
      if (!source) return prev;
      copy = {
        ...source,
        id: makeId('vw'),
        name: `${source.name} (Copy)`,
        isFavorite: false,
        createdById: prev.workspace.currentUserId,
        createdAt: new Date().toISOString(),
      };
      return { ...prev, views: [copy, ...prev.views] };
    });
    return copy;
  }, []);

  const toggleViewFavorite = useCallback((viewId: string) => {
    setState((prev) => ({
      ...prev,
      views: prev.views.map((v) => (v.id === viewId ? { ...v, isFavorite: !v.isFavorite } : v)),
    }));
  }, []);

  const deleteView = useCallback((viewId: string) => {
    setState((prev) => ({
      ...prev,
      views: prev.views.filter((v) => v.id !== viewId),
    }));
  }, []);

  // Pages
  const createPage = useCallback(
    (projectId: string, title = 'Untitled page', content = ''): PageDoc => {
      const doc: PageDoc = {
        id: makeId('pg'),
        projectId,
        title: title.trim() || 'Untitled page',
        content,
        authorId: state.workspace.currentUserId,
        updatedAt: new Date().toISOString(),
        isFavorite: false,
        isLocked: false,
        isArchived: false,
      };
      setState((prev) => ({ ...prev, pages: [doc, ...prev.pages] }));
      return doc;
    },
    [state.workspace.currentUserId]
  );

  const updatePage = useCallback((pageId: string, patch: Partial<PageDoc>) => {
    setState((prev) => ({
      ...prev,
      pages: prev.pages.map((p) =>
        p.id === pageId ? { ...p, ...patch, updatedAt: new Date().toISOString() } : p
      ),
    }));
  }, []);

  const deletePage = useCallback((pageId: string) => {
    setState((prev) => ({
      ...prev,
      pages: prev.pages.filter((p) => p.id !== pageId),
    }));
  }, []);

  // Intake triage
  const createIntakeItem = useCallback(
    (input: {
      projectId: string;
      title: string;
      description: string;
      priority: Priority;
      source: IntakeItem['source'];
      submittedBy: string;
    }): IntakeItem => {
      const item: IntakeItem = {
        id: makeId('in'),
        projectId: input.projectId,
        title: input.title.trim(),
        description: input.description.trim(),
        priority: input.priority,
        source: input.source,
        submittedBy: input.submittedBy.trim() || 'Team Member',
        submittedAt: new Date().toISOString(),
        status: 'pending',
      };
      setState((prev) => ({
        ...prev,
        intakeItems: [item, ...prev.intakeItems],
      }));
      return item;
    },
    []
  );

  const deleteIntakeItem = useCallback((intakeId: string) => {
    setState((prev) => ({
      ...prev,
      intakeItems: prev.intakeItems.filter((it) => it.id !== intakeId),
    }));
  }, []);

  const updateIntakeStatus = useCallback((intakeId: string, status: IntakeStatus) => {
    setState((prev) => ({
      ...prev,
      intakeItems: prev.intakeItems.map((it) =>
        it.id === intakeId ? { ...it, status } : it
      ),
    }));
  }, []);

  const acceptIntakeItem = useCallback(
    (intakeId: string): string | null => {
      let createdId: string | null = null;
      const now = new Date().toISOString();
      setState((prev) => {
        const intake = prev.intakeItems.find((it) => it.id === intakeId);
        if (!intake) return prev;
        const seq = getNextSequenceId(prev.workItems, intake.projectId);
        const todoState =
          prev.states.find((s) => s.projectId === intake.projectId && s.group === 'unstarted') ??
          prev.states.find((s) => s.projectId === intake.projectId);
        const newId = makeId('wi');
        createdId = newId;
        const newWorkItem: WorkItem = {
          id: newId,
          projectId: intake.projectId,
          sequenceId: seq,
          title: intake.title,
          description: `${intake.description}\n\nSubmitted via ${intake.source} by ${intake.submittedBy}.`,
          stateId: todoState?.id ?? `${intake.projectId}-todo`,
          priority: intake.priority,
          assigneeIds: [],
          labelIds: [],
          cycleId: null,
          moduleIds: [],
          estimatePoint: null,
          startDate: null,
          targetDate: null,
          completedAt: null,
          createdById: prev.workspace.currentUserId,
          createdAt: now,
          updatedAt: now,
          subscribedIds: [prev.workspace.currentUserId],
          subItems: [],
          comments: [
            {
              id: makeId('act'),
              authorId: prev.workspace.currentUserId,
              body: `accepted from Intake (${intake.source}).`,
              createdAt: now,
              kind: 'activity',
            },
          ],
        };
        return {
          ...prev,
          workItems: [newWorkItem, ...prev.workItems],
          intakeItems: prev.intakeItems.map((it) =>
            it.id === intakeId
              ? { ...it, status: 'accepted', convertedWorkItemId: newId }
              : it
          ),
        };
      });
      return createdId;
    },
    []
  );

  return {
    state,
    updateWorkspace,
    resetDemoData,
    clearLocalCache,
    importStoreState,
    mergeCloudData,
    addEmailLog,
    deleteEmailLog,
    updateMailState,
    setEmailPreference,
    syncAuthenticatedUser,
    createProject,
    updateProject,
    duplicateProject,
    toggleProjectFavorite,
    deleteProject,
    updateMember,
    removeMember,
    inviteMember,
    acceptInvitation,
    revokeInvitation,
    createWorkItem,
    updateWorkItem,
    deleteWorkItem,
    duplicateWorkItem,
    addSubItem,
    toggleSubItem,
    deleteSubItem,
    addComment,
    addState,
    deleteState,
    addLabel,
    deleteLabel,
    createCycle,
    updateCycle,
    toggleCycleFavorite,
    deleteCycle,
    createModule,
    updateModule,
    deleteModule,
    createView,
    updateView,
    duplicateView,
    toggleViewFavorite,
    deleteView,
    createPage,
    updatePage,
    deletePage,
    createIntakeItem,
    deleteIntakeItem,
    updateIntakeStatus,
    acceptIntakeItem,
  };
}

export type PlaneStore = ReturnType<typeof usePlaneStore>;
