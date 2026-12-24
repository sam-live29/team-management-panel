/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, PanelLeftOpen, Search } from 'lucide-react';
import { useFirebase } from './components/FirebaseProvider';
import { apiUrl } from './lib/api';
import {
  buildSyncFingerprint,
  describeFirestoreError,
  ensureFirebaseUserProfile,
  subscribeFirestoreWorkspace,
  syncStateToFirestore,
  type SyncFingerprint,
} from './lib/firebaseSync';
import { AnalyticsView } from './components/AnalyticsView';
import { CommandPalette } from './components/CommandPalette';
import { CreateProjectModal, CreateWorkItemModal } from './components/CreateModals';
import { CyclesView } from './components/CyclesView';
import { HomeView } from './components/HomeView';
import { LoginView } from './components/LoginView';
import { ModulesView } from './components/ModulesView';
import {
  OnboardingChecklist,
  PRODUCT_TOUR_STEPS,
  ProductTour,
  useOnboarding,
} from './components/OnboardingGuide';
import { PagesView } from './components/PagesView';
import { ProjectsDirectoryView } from './components/ProjectsDirectoryView';
import { ProjectSettingsView, WorkspaceSettingsView } from './components/SettingsView';
import {
  EmailSettingsTab,
  type EmailServiceStatus,
  type SendEmailInput,
} from './components/EmailSettingsTab';
import { Sidebar } from './components/Sidebar';
import { ViewsView, IntakeView } from './components/ViewsAndIntakeView';
import { WorkItemDetailDrawer } from './components/WorkItemDetailDrawer';
import { WorkItemsView } from './components/WorkItemsView';
import { YourWorkView } from './components/YourWorkView';
import { Button, Dialog, Field, IconButton, Input, Toast } from './components/ui';
import { useAuth } from './hooks/useAuth';
import { usePlaneStore } from './hooks/usePlaneStore';
import {
  ActiveRoute,
  EMPTY_FILTERS,
  FilterState,
  GroupByOption,
  LayoutType,
  ProjectSection,
} from './types/plane';
import { getDefaultInviteTemplate, renderEmailTemplate } from './utils/emailTemplates';

const SECTION_LABELS: Record<ProjectSection, string> = {
  'work-items': 'Work Items',
  cycles: 'Cycles',
  modules: 'Modules',
  views: 'Views',
  pages: 'Pages',
  intake: 'Intake',
  analytics: 'Analytics',
  settings: 'Settings',
};

export default function App() {
  const auth = useAuth();
  const fb = useFirebase();
  const isAppAuthenticated = auth.isAuthenticated || Boolean(fb.user);
  const activeEmail = auth.user?.email ?? fb.user?.email ?? '';
  const activeDisplayName =
    auth.user?.name ?? fb.user?.displayName ?? (activeEmail ? activeEmail.split('@')[0] : '');
  const activeAvatarUrl = auth.user?.avatarUrl ?? fb.user?.photoURL ?? '';

  const fbHydratedRef = useRef(false);
  const fbApplyingRemoteRef = useRef(false);
  const fbHasRemoteProjectsRef = useRef(false);
  const fbHasRemoteWorkItemsRef = useRef(false);
  const fbErrorToastShownRef = useRef(false);
  const fbFingerprintRef = useRef<SyncFingerprint>({
    workspace: '',
    projects: new Map(),
    workItems: new Map(),
  });
  const fbSyncTimerRef = useRef<number | null>(null);
  const [fbSyncVersion, setFbSyncVersion] = useState(0);

  const storeApi = usePlaneStore({
    isAuthenticated: auth.isAuthenticated,
    persistLocal: isAppAuthenticated,
    onAuthExpired: () => {
      auth.forceSignOut();
      if (!fb.user) {
        setSelectedWorkItemId(null);
      }
      setToast('Session expired. Please sign in again.');
    },
  });
  const { state } = storeApi;
  const latestWorkspaceRef = useRef(state.workspace);
  const latestProjectsRef = useRef(state.projects);
  const latestWorkItemsRef = useRef(state.workItems);
  latestWorkspaceRef.current = state.workspace;
  latestProjectsRef.current = state.projects;
  latestWorkItemsRef.current = state.workItems;

  const [route, setRoute] = useState<ActiveRoute>({
    kind: 'global',
    section: state.workspace.defaultSection ?? 'home',
  });
  const [selectedWorkItemId, setSelectedWorkItemId] = useState<string | null>(null);
  const [commandOpen, setCommandOpen] = useState(false);
  const [newWorkItemOpen, setNewWorkItemOpen] = useState(false);
  const [newWorkItemProjectId, setNewWorkItemProjectId] = useState<string | undefined>(undefined);
  const [newWorkItemCycleId, setNewWorkItemCycleId] = useState<string | null>(null);
  const [newWorkItemModuleId, setNewWorkItemModuleId] = useState<string | null>(null);
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [emailComposeTo, setEmailComposeTo] = useState('');
  const [toast, setToast] = useState<string | null>(null);
  const [emailStatus, setEmailStatus] = useState<EmailServiceStatus | null>(null);
  const [loadingEmailStatus, setLoadingEmailStatus] = useState(false);

  const onboarding = useOnboarding(state.workspace.slug, activeEmail);

  const ensureSidebarOpen = useCallback(() => {
    if (latestWorkspaceRef.current.sidebarCollapsed) {
      storeApi.updateWorkspace({ sidebarCollapsed: false });
    }
  }, [storeApi.updateWorkspace]);

  const ensureGlobalNav = useCallback(() => {
    setRoute((prev) => (prev.kind === 'project' ? { kind: 'global', section: 'home' } : prev));
  }, []);

  const [workItemPreset, setWorkItemPreset] = useState<{
    key: number;
    filters: FilterState;
    layout: LayoutType;
    groupBy: GroupByOption;
    badge?: string;
  }>({
    key: 0,
    filters: EMPTY_FILTERS,
    layout: 'list',
    groupBy: 'state',
  });

  const [saveViewDraft, setSaveViewDraft] = useState<{
    filters: FilterState;
    layout: LayoutType;
    groupBy: GroupByOption;
  } | null>(null);
  const [saveViewName, setSaveViewName] = useState('');
  const [saveViewDesc, setSaveViewDesc] = useState('');

  const showToast = (msg: string) => {
    setToast(msg);
  };

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!activeEmail) return;
    storeApi.syncAuthenticatedUser({
      name: activeDisplayName,
      email: activeEmail,
      avatarUrl: activeAvatarUrl,
    });
  }, [activeAvatarUrl, activeDisplayName, activeEmail, storeApi.syncAuthenticatedUser]);

  // Real-time Firestore sync (onSnapshot listeners) when signed in with Firebase (verified email)
  useEffect(() => {
    const fbUser = fb.user;
    if (!fb.authReady || !fbUser) {
      fbHydratedRef.current = false;
      fbApplyingRemoteRef.current = false;
      fbHasRemoteProjectsRef.current = false;
      fbHasRemoteWorkItemsRef.current = false;
      fbErrorToastShownRef.current = false;
      fbFingerprintRef.current = { workspace: '', projects: new Map(), workItems: new Map() };
      return;
    }

    if (!fbUser.emailVerified) {
      fbHydratedRef.current = false;
      setToast('Verify your email address to enable Firestore cloud sync.');
      return;
    }

    let cancelled = false;
    let unsubscribe: (() => void) | null = null;

    (async () => {
      // Best-effort profile write: never block workspace sync if the project's rules differ for users/{uid}.
      try {
        await ensureFirebaseUserProfile(fbUser);
      } catch (err) {
        console.warn('Firestore profile sync skipped:', describeFirestoreError(err));
      }
      if (cancelled) return;

      unsubscribe = subscribeFirestoreWorkspace(fbUser, {
        onInitialLoad: (remote) => {
          if (cancelled) return;
          fbHasRemoteProjectsRef.current = remote.projects.length > 0;
          fbHasRemoteWorkItemsRef.current = remote.workItems.length > 0;
          const mergedWs = remote.workspace
            ? { ...latestWorkspaceRef.current, ...remote.workspace }
            : null;
          fbFingerprintRef.current = buildSyncFingerprint(
            fbUser,
            mergedWs,
            remote.projects,
            remote.workItems,
            {
              states: remote.states,
              labels: remote.labels,
              cycles: remote.cycles,
              modules: remote.modules,
              views: remote.views,
              pages: remote.pages,
              intakeItems: remote.intakeItems,
              members: remote.members,
              invitations: remote.invitations,
              emailLogs: remote.emailLogs,
              emailPreferences: remote.emailPreferences,
            }
          );
          const hasAnyRemote =
            Boolean(remote.workspace) ||
            remote.projects.length > 0 ||
            remote.workItems.length > 0 ||
            Boolean(remote.states?.length) ||
            Boolean(remote.labels?.length) ||
            Boolean(remote.cycles?.length) ||
            Boolean(remote.modules?.length) ||
            Boolean(remote.views?.length) ||
            Boolean(remote.pages?.length) ||
            Boolean(remote.intakeItems?.length) ||
            Boolean(remote.members?.length) ||
            Boolean(remote.invitations?.length) ||
            Boolean(remote.emailLogs?.length) ||
            Boolean(remote.emailPreferences?.length);
          if (hasAnyRemote) {
            fbApplyingRemoteRef.current = true;
            storeApi.mergeCloudData({
              workspace: remote.workspace,
              projects: remote.projects,
              workItems: remote.workItems,
              states: remote.states,
              labels: remote.labels,
              cycles: remote.cycles,
              modules: remote.modules,
              views: remote.views,
              pages: remote.pages,
              intakeItems: remote.intakeItems,
              members: remote.members,
              invitations: remote.invitations,
              emailLogs: remote.emailLogs,
              emailPreferences: remote.emailPreferences,
            });
            window.setTimeout(() => {
              fbApplyingRemoteRef.current = false;
            }, 0);
          }
          fbHydratedRef.current = true;
          // Trigger an immediate diff check so unsaved local data gets pushed right after hydration.
          setFbSyncVersion((v) => v + 1);
        },
        onWorkspaceChange: (remoteWs) => {
          if (cancelled || !remoteWs) return;
          const mergedWs = { ...latestWorkspaceRef.current, ...remoteWs };
          const nextFp = buildSyncFingerprint(
            fbUser,
            mergedWs,
            latestProjectsRef.current,
            latestWorkItemsRef.current
          );
          if (nextFp.workspace === fbFingerprintRef.current.workspace) return;
          fbFingerprintRef.current = {
            ...fbFingerprintRef.current,
            workspace: nextFp.workspace,
          };
          fbApplyingRemoteRef.current = true;
          storeApi.mergeCloudData({ workspace: remoteWs });
          window.setTimeout(() => {
            fbApplyingRemoteRef.current = false;
          }, 0);
        },
        onProjectsChange: (remoteProjects) => {
          if (cancelled) return;
          if (remoteProjects.length > 0) {
            fbHasRemoteProjectsRef.current = true;
          }
          const nextFp = buildSyncFingerprint(
            fbUser,
            latestWorkspaceRef.current,
            remoteProjects,
            latestWorkItemsRef.current
          );
          fbFingerprintRef.current = {
            ...fbFingerprintRef.current,
            projects: nextFp.projects,
          };
          fbApplyingRemoteRef.current = true;
          storeApi.mergeCloudData({
            projects: remoteProjects,
            replaceProjects: fbHasRemoteProjectsRef.current,
          });
          window.setTimeout(() => {
            fbApplyingRemoteRef.current = false;
          }, 0);
        },
        onWorkItemsChange: (remoteWorkItems) => {
          if (cancelled) return;
          if (remoteWorkItems.length > 0) {
            fbHasRemoteWorkItemsRef.current = true;
          }
          const nextFp = buildSyncFingerprint(
            fbUser,
            latestWorkspaceRef.current,
            latestProjectsRef.current,
            remoteWorkItems
          );
          fbFingerprintRef.current = {
            ...fbFingerprintRef.current,
            workItems: nextFp.workItems,
          };
          fbApplyingRemoteRef.current = true;
          storeApi.mergeCloudData({
            workItems: remoteWorkItems,
            replaceWorkItems: fbHasRemoteWorkItemsRef.current,
          });
          window.setTimeout(() => {
            fbApplyingRemoteRef.current = false;
          }, 0);
        },
        onError: (error) => {
          if (!cancelled && !fbErrorToastShownRef.current) {
            fbErrorToastShownRef.current = true;
            setToast(describeFirestoreError(error));
          }
        },
      });
    })();

    return () => {
      cancelled = true;
      if (unsubscribe) unsubscribe();
    };
  }, [fb.authReady, fb.user?.uid, fb.user?.emailVerified, storeApi.mergeCloudData]);

  // Debounced Firestore persistence (skips unchanged docs and remote snapshot echoes; surfaces real errors via toast)
  useEffect(() => {
    const fbUser = fb.user;
    if (!fbUser || !fbUser.emailVerified || !fbHydratedRef.current || fbApplyingRemoteRef.current) {
      return;
    }
    if (fbSyncTimerRef.current) {
      window.clearTimeout(fbSyncTimerRef.current);
    }
    fbSyncTimerRef.current = window.setTimeout(() => {
      if (fbApplyingRemoteRef.current) return;
      void syncStateToFirestore(fbUser, state, fbFingerprintRef.current)
        .then(({ next, errors }) => {
          fbFingerprintRef.current = next;
          if (errors.length > 0 && !fbErrorToastShownRef.current) {
            fbErrorToastShownRef.current = true;
            setToast(errors[0].message);
          } else if (errors.length === 0) {
            fbErrorToastShownRef.current = false;
          }
        })
        .catch((err) => {
          if (!fbErrorToastShownRef.current) {
            fbErrorToastShownRef.current = true;
            setToast(describeFirestoreError(err));
          }
        });
    }, 900);
    return () => {
      if (fbSyncTimerRef.current) {
        window.clearTimeout(fbSyncTimerRef.current);
      }
    };
  }, [state, fb.user, fbSyncVersion]);

  const refreshEmailStatus = useCallback(async () => {
    if (!auth.isAuthenticated) {
      setEmailStatus(null);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 15_000);
    setLoadingEmailStatus(true);
    try {
      const res = await fetch(apiUrl('/api/email/status'), {
        credentials: 'include',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      if (res.status === 401) {
        auth.forceSignOut();
        return;
      }
      if (res.ok) {
        const data = (await res.json()) as EmailServiceStatus;
        setEmailStatus(data);
      }
    } catch {
      setEmailStatus(null);
    } finally {
      window.clearTimeout(timer);
      setLoadingEmailStatus(false);
    }
  }, [auth.isAuthenticated, auth.forceSignOut]);

  useEffect(() => {
    void refreshEmailStatus();
  }, [refreshEmailStatus]);

  const sendWorkspaceEmail = async (
    input: SendEmailInput
  ): Promise<{ ok: boolean; error?: string }> => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 15_000);
    try {
      const res = await fetch(apiUrl('/api/email/send'), {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
        signal: controller.signal,
      });
      if (res.status === 401) {
        auth.forceSignOut();
        return { ok: false, error: 'Session expired. Please sign in again.' };
      }
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        id?: string;
        from?: string;
        cc?: string[];
        bcc?: string[];
        sentAt?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        const errMsg = data.error || 'Could not send email.';
        storeApi.addEmailLog({
          to: input.to,
          cc: input.cc,
          bcc: input.bcc,
          replyTo: input.replyTo ? [input.replyTo] : undefined,
          subject: input.subject,
          sentAt: new Date().toISOString(),
          sentBy: activeEmail || 'unknown',
          from: emailStatus?.fromEmail || activeEmail || 'Workspace',
          body: input.message,
          direction: 'sent',
          kind: input.kind || 'direct',
          status: 'failed',
          error: errMsg,
        });
        return { ok: false, error: errMsg };
      }
      storeApi.addEmailLog({
        id: data.id,
        to: input.to,
        cc: data.cc ?? input.cc,
        bcc: data.bcc ?? input.bcc,
        replyTo: input.replyTo ? [input.replyTo] : undefined,
        subject: input.subject,
        sentAt: data.sentAt || new Date().toISOString(),
        sentBy: activeEmail || 'unknown',
        from: data.from || emailStatus?.fromEmail || activeEmail || 'Workspace',
        body: input.message,
        direction: 'sent',
        kind: input.kind || 'direct',
        status: 'sent',
      });
      return { ok: true };
    } catch {
      return { ok: false, error: 'Network error while sending email.' };
    } finally {
      window.clearTimeout(timer);
    }
  };

  const activeProject =
    route.kind === 'project'
      ? state.projects.find((p) => p.id === route.projectId) ?? state.projects[0]
      : null;

  const selectedWorkItem = selectedWorkItemId
    ? state.workItems.find((w) => w.id === selectedWorkItemId) ?? null
    : null;
  const selectedWorkItemProject = selectedWorkItem
    ? state.projects.find((p) => p.id === selectedWorkItem.projectId) ?? null
    : null;

  const handleToggleTheme = () => {
    const isCurrentlyDark = document.documentElement.classList.contains('dark');
    storeApi.updateWorkspace({ theme: isCurrentlyDark ? 'light' : 'dark' });
  };

  const handleNavigate = (next: ActiveRoute) => {
    if (next.kind === 'project' && next.section === 'work-items' && !next.entityId) {
      setWorkItemPreset((prev) => ({
        key: prev.key + 1,
        filters: EMPTY_FILTERS,
        layout: 'list',
        groupBy: 'state',
      }));
    }
    if (next.kind === 'global' && next.section === 'email') {
      onboarding.markVisitedEmail();
    }
    if (next.kind === 'global' && next.section === 'team') {
      onboarding.markVisitedTeam();
    }
    setRoute(next);
  };

  const openNewWorkItem = (
    projectId?: string,
    defaults?: { cycleId?: string | null; moduleId?: string | null }
  ) => {
    setNewWorkItemProjectId(
      projectId ?? (route.kind === 'project' ? route.projectId : state.projects[0]?.id)
    );
    setNewWorkItemCycleId(defaults?.cycleId ?? null);
    setNewWorkItemModuleId(defaults?.moduleId ?? null);
    setNewWorkItemOpen(true);
  };

  const breadcrumbText =
    route.kind === 'global'
      ? route.section === 'home'
        ? 'Overview'
        : route.section === 'your-work'
        ? 'Your Work'
        : route.section === 'projects'
        ? 'Projects'
        : route.section === 'team'
        ? 'Team'
        : route.section === 'email'
        ? 'Email'
        : 'Settings'
      : activeProject
      ? SECTION_LABELS[route.section]
      : 'Workspace';

  const handleSignOut = async () => {
    if (auth.isAuthenticated) {
      await auth.signOut();
    }
    if (fb.user) {
      await fb.signOutFirebase();
    }
    fbHydratedRef.current = false;
    fbFingerprintRef.current = { workspace: '', projects: new Map(), workItems: new Map() };
    storeApi.clearLocalCache();
    setSelectedWorkItemId(null);
    setCommandOpen(false);
  };

  if (auth.loading || !fb.authReady) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-[var(--bg-canvas)] text-[var(--fg-muted)]">
        <Loader2 className="h-5 w-5 animate-spin" aria-label="Checking session" />
      </div>
    );
  }

  if (!isAppAuthenticated) {
    return (
      <>
        <LoginView
          workspaceName={state.workspace.name}
          onLoginWithPassword={auth.loginWithPassword}
          onSendEmailOtp={auth.sendEmailOtp}
          onVerifyEmailOtp={auth.verifyEmailOtp}
          onSignInWithGoogle={fb.isConfigured ? fb.signInWithGoogle : undefined}
          googleSigningIn={fb.signingIn}
          onClearError={() => {
            auth.clearError();
            fb.clearError();
          }}
          onNotify={showToast}
          loggingIn={auth.loggingIn}
          sendingOtp={auth.sendingOtp}
          verifyingOtp={auth.verifyingOtp}
          error={auth.error || fb.error}
        />
        <Toast message={toast} onDismiss={() => setToast(null)} />
      </>
    );
  }

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[var(--bg-canvas)] text-[var(--fg-primary)]">
      <Sidebar
        store={state}
        route={route}
        onNavigate={handleNavigate}
        onOpenNewProject={() => setNewProjectOpen(true)}
        onOpenNewWorkItem={openNewWorkItem}
        onToggleTheme={handleToggleTheme}
        onSignOut={handleSignOut}
        collapsed={state.workspace.sidebarCollapsed}
        onCollapse={() => storeApi.updateWorkspace({ sidebarCollapsed: true })}
      />

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden transition-[width] duration-200 ease-out">
        <header className="flex h-12 shrink-0 items-center justify-between gap-4 border-b border-[var(--border)] bg-[var(--bg-surface)] px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-2">
            {state.workspace.sidebarCollapsed && (
              <IconButton
                label="Expand sidebar"
                onClick={() => storeApi.updateWorkspace({ sidebarCollapsed: false })}
              >
                <PanelLeftOpen className="h-4 w-4" />
              </IconButton>
            )}

            {route.kind === 'project' && activeProject ? (
              <div className="flex min-w-0 items-center gap-2 text-[13px]">
                <button
                  type="button"
                  onClick={() =>
                    handleNavigate({
                      kind: 'project',
                      projectId: activeProject.id,
                      section: 'work-items',
                    })
                  }
                  className="truncate text-[var(--fg-secondary)] hover:text-[var(--fg-primary)] whitespace-nowrap"
                >
                  {activeProject.name}
                </button>
                <span className="text-[var(--fg-muted)]" aria-hidden="true">
                  /
                </span>
                <span className="truncate font-medium text-[var(--fg-primary)] whitespace-nowrap">
                  {breadcrumbText}
                </span>
              </div>
            ) : (
              <span className="truncate text-[13px] font-medium text-[var(--fg-primary)] whitespace-nowrap">
                {breadcrumbText}
              </span>
            )}
          </div>

          <button
            type="button"
            data-tour="header-search"
            onClick={() => setCommandOpen(true)}
            aria-label="Open command palette"
            className="inline-flex h-8 shrink-0 items-center gap-2 rounded-md border border-[var(--border)] bg-[var(--bg-subtle)] px-2.5 text-[12px] text-[var(--fg-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--fg-primary)] whitespace-nowrap"
          >
            <Search className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Search</span>
            <kbd className="hidden rounded border border-[var(--border)] bg-[var(--bg-surface)] px-1 font-mono text-[10px] text-[var(--fg-muted)] sm:inline">
              ⌘K
            </kbd>
          </button>
        </header>

        <main className="flex-1 overflow-auto bg-[var(--bg-canvas)]">
          {route.kind === 'global' && route.section === 'home' && (
            <HomeView
              store={state}
              onNavigate={handleNavigate}
              onSelectWorkItem={(id) => setSelectedWorkItemId(id)}
              onOpenNewWorkItem={openNewWorkItem}
              onOpenNewProject={() => setNewProjectOpen(true)}
            />
          )}

          {route.kind === 'global' && route.section === 'your-work' && (
            <YourWorkView
              store={state}
              onNavigate={handleNavigate}
              onSelectWorkItem={(id) => setSelectedWorkItemId(id)}
              onUpdateState={(id, stateId) => storeApi.updateWorkItem(id, { stateId })}
              onUpdatePriority={(id, priority) => storeApi.updateWorkItem(id, { priority })}
              onDeleteWorkItem={(id) => {
                storeApi.deleteWorkItem(id);
                showToast('Work item deleted.');
              }}
              onOpenNewWorkItem={() => openNewWorkItem()}
            />
          )}

          {route.kind === 'global' && route.section === 'projects' && (
            <ProjectsDirectoryView
              store={state}
              onNavigate={handleNavigate}
              onToggleFavorite={storeApi.toggleProjectFavorite}
              onOpenNewProject={() => setNewProjectOpen(true)}
              onOpenNewWorkItem={(projectId) => openNewWorkItem(projectId)}
              onDuplicateProject={(projectId) => {
                const copy = storeApi.duplicateProject(projectId);
                if (copy) showToast(`Duplicated "${copy.name}".`);
              }}
              onDeleteProject={(projectId) => {
                storeApi.deleteProject(projectId);
                showToast('Project deleted.');
              }}
            />
          )}

          {route.kind === 'global' && route.section === 'email' && (
            <EmailSettingsTab
              store={state}
              emailStatus={emailStatus}
              loadingStatus={loadingEmailStatus}
              canFetchRemote={auth.isAuthenticated}
              currentUserEmail={activeEmail}
              initialTo={emailComposeTo}
              onClearInitialTo={() => setEmailComposeTo('')}
              onUpdateWorkspace={(patch) => storeApi.updateWorkspace(patch)}
              onUpdateMailState={storeApi.updateMailState}
              onSendEmail={sendWorkspaceEmail}
              onDeleteEmailLog={(id) => storeApi.deleteEmailLog(id)}
              onRefreshStatus={() => void refreshEmailStatus()}
              onNotify={showToast}
            />
          )}

          {route.kind === 'global' &&
            (route.section === 'team' || route.section === 'settings') && (
              <WorkspaceSettingsView
                key={`${route.section}-${route.tab ?? ''}`}
                mode={route.section}
                initialTab={
                  route.tab as
                    | 'overview'
                    | 'members'
                    | 'invitations'
                    | 'roles'
                    | 'general'
                    | 'data'
                    | undefined
                }
                onOpenEmail={(email) => {
                  setEmailComposeTo(email);
                  handleNavigate({ kind: 'global', section: 'email' });
                }}
                store={state}
                currentUserEmail={activeEmail}
                emailStatus={emailStatus}
              onUpdateWorkspace={(patch) => {
                storeApi.updateWorkspace(patch);
                if (patch.name !== undefined || patch.slug !== undefined) {
                  showToast('Workspace settings saved.');
                }
              }}
              onUpdateMember={(id, patch) => {
                storeApi.updateMember(id, patch);
                showToast('Member updated.');
              }}
              onRemoveMember={(id) => {
                storeApi.removeMember(id);
                showToast('Member removed.');
              }}
              onInviteMember={(payload) => {
                storeApi.inviteMember(payload);
                if (payload.sendEmail && emailStatus?.configured) {
                  const loginUrl = `${window.location.origin}/?email=${encodeURIComponent(payload.email)}`;
                  const tpl = getDefaultInviteTemplate(
                    state.workspace.emailTemplates,
                    state.workspace.defaultInviteTemplateId
                  );
                  const vars = {
                    workspace: state.workspace.name,
                    email: payload.email,
                    role: payload.role,
                    title: payload.title || payload.role,
                    loginUrl,
                    senderName: state.workspace.emailSenderName || state.workspace.name,
                  };
                  const finalSubject =
                    payload.customSubject?.trim()
                      ? renderEmailTemplate(payload.customSubject.trim(), vars)
                      : renderEmailTemplate(tpl.subject, vars);
                  const finalMessage =
                    payload.customMessage?.trim()
                      ? renderEmailTemplate(payload.customMessage.trim(), vars)
                      : renderEmailTemplate(tpl.body, vars);
                  void sendWorkspaceEmail({
                    to: [payload.email],
                    subject: finalSubject,
                    message: finalMessage,
                    replyTo: state.workspace.emailReplyTo || auth.user?.email || undefined,
                    fromName: state.workspace.emailSenderName || state.workspace.name,
                    kind: 'invite',
                  }).then((result) => {
                    if (result.ok) {
                      showToast(`Invitation emailed to ${payload.email}.`);
                    } else {
                      showToast(result.error || `Invite saved, but email failed for ${payload.email}.`);
                    }
                  });
                } else {
                  showToast(`Invitation recorded for ${payload.email}.`);
                }
              }}
              onSendEmail={sendWorkspaceEmail}
              onAcceptInvitation={(id) => {
                const created = storeApi.acceptInvitation(id);
                if (created) {
                  showToast(`${created.name} added to workspace.`);
                }
              }}
              onRevokeInvitation={(id) => {
                storeApi.revokeInvitation(id);
                showToast('Invitation revoked.');
              }}
              onResetDemo={() => {
                storeApi.resetDemoData();
                setSelectedWorkItemId(null);
                showToast('Workspace data cleared.');
              }}
              onImportStore={storeApi.importStoreState}
              onSignOut={handleSignOut}
              onStartTour={onboarding.startTour}
              onShowChecklist={onboarding.showChecklist}
              onResetOnboarding={onboarding.resetOnboarding}
              onNotify={showToast}
            />
          )}

          {route.kind === 'project' && activeProject && route.section === 'work-items' && (
            <WorkItemsView
              key={`${activeProject.id}-${workItemPreset.key}`}
              store={state}
              project={activeProject}
              initialFilters={workItemPreset.filters}
              initialLayout={workItemPreset.layout}
              initialGroupBy={workItemPreset.groupBy}
              headerBadge={workItemPreset.badge}
              onSelectWorkItem={(id) => setSelectedWorkItemId(id)}
              onCreateWorkItemQuick={(payload) => {
                storeApi.createWorkItem(payload);
                showToast(`Created "${payload.title}".`);
              }}
              onOpenNewWorkItemModal={() => openNewWorkItem(activeProject.id)}
              onUpdateWorkItem={storeApi.updateWorkItem}
              onSaveAsView={(filters, layout, groupBy) => {
                setSaveViewName('');
                setSaveViewDesc('');
                setSaveViewDraft({ filters, layout, groupBy });
              }}
            />
          )}

          {route.kind === 'project' && activeProject && route.section === 'cycles' && (
            <CyclesView
              store={state}
              project={activeProject}
              onCreateCycle={(payload) => {
                storeApi.createCycle(payload);
                showToast(`Created cycle "${payload.name}".`);
              }}
              onUpdateCycle={(id, patch) => {
                storeApi.updateCycle(id, patch);
                showToast('Cycle updated.');
              }}
              onToggleFavorite={storeApi.toggleCycleFavorite}
              onDeleteCycle={(id) => {
                storeApi.deleteCycle(id);
                showToast('Cycle deleted.');
              }}
              onAddWorkItemToCycle={(cycleId) =>
                openNewWorkItem(activeProject.id, { cycleId })
              }
              onOpenCycleWorkItems={(cycleId) => {
                const cyc = state.cycles.find((c) => c.id === cycleId);
                setWorkItemPreset((prev) => ({
                  key: prev.key + 1,
                  filters: { ...EMPTY_FILTERS, cycleId },
                  layout: 'kanban',
                  groupBy: 'state',
                  badge: cyc?.name,
                }));
                setRoute({
                  kind: 'project',
                  projectId: activeProject.id,
                  section: 'work-items',
                  entityId: cycleId,
                });
              }}
            />
          )}

          {route.kind === 'project' && activeProject && route.section === 'modules' && (
            <ModulesView
              store={state}
              project={activeProject}
              onCreateModule={(payload) => {
                storeApi.createModule(payload);
                showToast(`Created module "${payload.name}".`);
              }}
              onUpdateModule={storeApi.updateModule}
              onDeleteModule={(id) => {
                storeApi.deleteModule(id);
                showToast('Module deleted.');
              }}
              onAddWorkItemToModule={(moduleId) =>
                openNewWorkItem(activeProject.id, { moduleId })
              }
              onOpenModuleWorkItems={(moduleId) => {
                const mod = state.modules.find((m) => m.id === moduleId);
                setWorkItemPreset((prev) => ({
                  key: prev.key + 1,
                  filters: { ...EMPTY_FILTERS, moduleId },
                  layout: 'list',
                  groupBy: 'state',
                  badge: mod?.name,
                }));
                setRoute({
                  kind: 'project',
                  projectId: activeProject.id,
                  section: 'work-items',
                  entityId: moduleId,
                });
              }}
            />
          )}

          {route.kind === 'project' && activeProject && route.section === 'views' && (
            <ViewsView
              store={state}
              project={activeProject}
              onApplyView={(view) => {
                setWorkItemPreset((prev) => ({
                  key: prev.key + 1,
                  filters: view.filters,
                  layout: view.layout,
                  groupBy: view.groupBy,
                  badge: view.name,
                }));
                setRoute({
                  kind: 'project',
                  projectId: activeProject.id,
                  section: 'work-items',
                  entityId: view.id,
                });
              }}
              onCreateView={(payload) => {
                storeApi.createView(payload);
                showToast(`Created view "${payload.name}".`);
              }}
              onUpdateView={(id, patch) => {
                storeApi.updateView(id, patch);
                showToast('View updated.');
              }}
              onDuplicateView={(id) => {
                const copy = storeApi.duplicateView(id);
                if (copy) showToast(`Duplicated "${copy.name}".`);
              }}
              onToggleFavorite={storeApi.toggleViewFavorite}
              onDeleteView={(id) => {
                storeApi.deleteView(id);
                showToast('View deleted.');
              }}
            />
          )}

          {route.kind === 'project' && activeProject && route.section === 'pages' && (
            <PagesView
              store={state}
              project={activeProject}
              initialPageId={route.entityId}
              onCreatePage={storeApi.createPage}
              onUpdatePage={storeApi.updatePage}
              onDeletePage={(id) => {
                storeApi.deletePage(id);
                showToast('Page deleted.');
              }}
              onCreateWorkItemFromPage={(title, description) => {
                const created = storeApi.createWorkItem({
                  projectId: activeProject.id,
                  title,
                  description,
                  priority: 'medium',
                });
                showToast('Created work item from page.');
                setSelectedWorkItemId(created.id);
              }}
            />
          )}

          {route.kind === 'project' && activeProject && route.section === 'intake' && (
            <IntakeView
              store={state}
              project={activeProject}
              onCreateIntake={(payload) => {
                storeApi.createIntakeItem(payload);
                showToast('Added intake item.');
              }}
              onDeleteIntake={(id) => {
                storeApi.deleteIntakeItem(id);
                showToast('Intake item deleted.');
              }}
              onAccept={(id) => {
                storeApi.acceptIntakeItem(id);
                showToast('Accepted into project work items.');
              }}
              onUpdateStatus={(id, status) => {
                storeApi.updateIntakeStatus(id, status);
                showToast(`Marked intake item as ${status}.`);
              }}
              onOpenWorkItem={(wiId) => {
                setRoute({
                  kind: 'project',
                  projectId: activeProject.id,
                  section: 'work-items',
                });
                setSelectedWorkItemId(wiId);
              }}
            />
          )}

          {route.kind === 'project' && activeProject && route.section === 'analytics' && (
            <AnalyticsView
              store={state}
              project={activeProject}
              onOpenAssigneeWorkItems={(memberId) => {
                const member = state.members.find((m) => m.id === memberId);
                setWorkItemPreset((prev) => ({
                  key: prev.key + 1,
                  filters: { ...EMPTY_FILTERS, assigneeIds: [memberId] },
                  layout: 'list',
                  groupBy: 'state',
                  badge: member?.name,
                }));
                setRoute({
                  kind: 'project',
                  projectId: activeProject.id,
                  section: 'work-items',
                  entityId: memberId,
                });
              }}
            />
          )}

          {route.kind === 'project' && activeProject && route.section === 'settings' && (
            <ProjectSettingsView
              key={activeProject.id}
              store={state}
              project={activeProject}
              canDeleteProject={state.projects.length > 1}
              onUpdateProject={(id, patch) => {
                storeApi.updateProject(id, patch);
                showToast('Project settings saved.');
              }}
              onDeleteProject={(id) => {
                storeApi.deleteProject(id);
                setRoute({ kind: 'global', section: 'projects' });
                showToast('Project deleted.');
              }}
              onAddState={storeApi.addState}
              onDeleteState={storeApi.deleteState}
              onAddLabel={storeApi.addLabel}
              onDeleteLabel={storeApi.deleteLabel}
            />
          )}
        </main>
      </div>

      <WorkItemDetailDrawer
        item={selectedWorkItem}
        project={selectedWorkItemProject}
        store={state}
        onClose={() => setSelectedWorkItemId(null)}
        onUpdate={storeApi.updateWorkItem}
        onDelete={(id) => {
          storeApi.deleteWorkItem(id);
          showToast('Work item deleted.');
        }}
        onDuplicate={(id) => {
          storeApi.duplicateWorkItem(id);
          showToast('Work item duplicated.');
        }}
        onAddSubItem={storeApi.addSubItem}
        onToggleSubItem={storeApi.toggleSubItem}
        onDeleteSubItem={storeApi.deleteSubItem}
        onAddComment={storeApi.addComment}
      />

      <CommandPalette
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
        store={state}
        onNavigate={handleNavigate}
        onSelectWorkItem={(id) => setSelectedWorkItemId(id)}
        onOpenNewWorkItem={() => openNewWorkItem()}
        onOpenNewProject={() => setNewProjectOpen(true)}
        onToggleTheme={handleToggleTheme}
        onStartTour={onboarding.startTour}
        onShowChecklist={onboarding.showChecklist}
      />

      <CreateWorkItemModal
        open={newWorkItemOpen}
        store={state}
        defaultProjectId={newWorkItemProjectId}
        defaultCycleId={newWorkItemCycleId}
        defaultModuleId={newWorkItemModuleId}
        onClose={() => setNewWorkItemOpen(false)}
        onSubmit={(payload) => {
          const created = storeApi.createWorkItem(payload);
          showToast(`Created "${created.title}".`);
        }}
      />

      <CreateProjectModal
        open={newProjectOpen}
        members={state.members}
        currentUserId={state.workspace.currentUserId}
        onClose={() => setNewProjectOpen(false)}
        onSubmit={(payload) => {
          const proj = storeApi.createProject(payload);
          setRoute({ kind: 'project', projectId: proj.id, section: 'work-items' });
          showToast(`Created project "${proj.name}".`);
        }}
      />

      <Dialog
        open={!!(saveViewDraft && activeProject)}
        onClose={() => setSaveViewDraft(null)}
        title="Save view"
        description="Store the current filters, layout, and grouping as a reusable preset."
        size="sm"
        onSubmit={(e) => {
          e.preventDefault();
          if (!saveViewDraft || !activeProject || !saveViewName.trim()) return;
          storeApi.createView({
            projectId: activeProject.id,
            name: saveViewName.trim(),
            description: saveViewDesc.trim(),
            filters: saveViewDraft.filters,
            layout: saveViewDraft.layout,
            groupBy: saveViewDraft.groupBy,
            isFavorite: false,
          });
          setSaveViewDraft(null);
          showToast(`Saved view "${saveViewName.trim()}".`);
        }}
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setSaveViewDraft(null)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" type="submit" disabled={!saveViewName.trim()}>
              Save view
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="View name" htmlFor="sv-name">
            <Input
              id="sv-name"
              autoFocus
              required
              type="text"
              value={saveViewName}
              onChange={(e) => setSaveViewName(e.target.value)}
              placeholder="e.g. Sprint Focus"
            />
          </Field>
          <Field label="Description" htmlFor="sv-desc" hint="Optional">
            <Input
              id="sv-desc"
              type="text"
              value={saveViewDesc}
              onChange={(e) => setSaveViewDesc(e.target.value)}
              placeholder="Short note about this view"
            />
          </Field>
        </div>
      </Dialog>

      {!(route.kind === 'global' && route.section === 'email') && (
        <OnboardingChecklist
          store={state}
          state={onboarding.state}
          tourActive={onboarding.tourActive}
          onStartTour={onboarding.startTour}
          onToggleOpen={onboarding.setChecklistOpen}
          onDismiss={onboarding.dismissChecklist}
          onNavigate={handleNavigate}
          onOpenNewProject={() => setNewProjectOpen(true)}
          onOpenNewWorkItem={() => {
            if (state.projects.length === 0) {
              setNewProjectOpen(true);
            } else {
              openNewWorkItem();
            }
          }}
        />
      )}

      <ProductTour
        open={onboarding.tourActive}
        stepIndex={onboarding.tourStep}
        steps={PRODUCT_TOUR_STEPS}
        onNext={() => onboarding.nextTourStep(PRODUCT_TOUR_STEPS.length)}
        onPrev={onboarding.prevTourStep}
        onSkip={onboarding.completeTour}
        onEnsureSidebarOpen={ensureSidebarOpen}
        onEnsureGlobalNav={ensureGlobalNav}
      />

      <Toast message={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}
