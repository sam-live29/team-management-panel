import React, { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  Compass,
  FolderPlus,
  ListPlus,
  Mail,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import type { ActiveRoute, PlaneStoreState } from '../types/plane';
import { Button } from './ui';

export interface OnboardingState {
  tourCompleted: boolean;
  checklistOpen: boolean;
  checklistDismissed: boolean;
  visitedEmail: boolean;
  visitedTeam: boolean;
}

const DEFAULT_ONBOARDING: OnboardingState = {
  tourCompleted: false,
  checklistOpen: true,
  checklistDismissed: false,
  visitedEmail: false,
  visitedTeam: false,
};

function getStorageKey(workspaceSlug: string, userEmail: string): string {
  const slug = (workspaceSlug || 'default').toLowerCase().trim();
  const email = (userEmail || 'member').toLowerCase().trim();
  return `tm_onboarding_${slug}_${email}`;
}

function loadOnboardingState(key: string): OnboardingState {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return DEFAULT_ONBOARDING;
    const parsed = JSON.parse(raw) as Partial<OnboardingState>;
    return {
      tourCompleted: Boolean(parsed.tourCompleted),
      checklistOpen: typeof parsed.checklistOpen === 'boolean' ? parsed.checklistOpen : true,
      checklistDismissed: Boolean(parsed.checklistDismissed),
      visitedEmail: Boolean(parsed.visitedEmail),
      visitedTeam: Boolean(parsed.visitedTeam),
    };
  } catch {
    return DEFAULT_ONBOARDING;
  }
}

function saveOnboardingState(key: string, state: OnboardingState): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

export function useOnboarding(workspaceSlug: string, userEmail: string) {
  const storageKey = useMemo(
    () => getStorageKey(workspaceSlug, userEmail),
    [workspaceSlug, userEmail]
  );

  const [state, setState] = useState<OnboardingState>(() =>
    typeof window !== 'undefined' ? loadOnboardingState(storageKey) : DEFAULT_ONBOARDING
  );
  const [tourActive, setTourActive] = useState(false);
  const [tourStep, setTourStep] = useState(0);

  // Reload if workspace slug or user email changes
  useEffect(() => {
    setState(loadOnboardingState(storageKey));
  }, [storageKey]);

  const update = useCallback(
    (patch: Partial<OnboardingState> | ((prev: OnboardingState) => OnboardingState)) => {
      setState((prev) => {
        const next = typeof patch === 'function' ? patch(prev) : { ...prev, ...patch };
        saveOnboardingState(storageKey, next);
        return next;
      });
    },
    [storageKey]
  );

  const startTour = useCallback(() => {
    setTourStep(0);
    setTourActive(true);
  }, []);

  const closeTour = useCallback(() => {
    setTourActive(false);
  }, []);

  const completeTour = useCallback(() => {
    setTourActive(false);
    update({ tourCompleted: true });
  }, [update]);

  const nextTourStep = useCallback(
    (totalSteps: number) => {
      setTourStep((prev) => {
        if (prev + 1 >= totalSteps) {
          setTourActive(false);
          update({ tourCompleted: true });
          return 0;
        }
        return prev + 1;
      });
    },
    [update]
  );

  const prevTourStep = useCallback(() => {
    setTourStep((prev) => Math.max(0, prev - 1));
  }, []);

  const setChecklistOpen = useCallback(
    (open: boolean) => {
      update({ checklistOpen: open });
    },
    [update]
  );

  const dismissChecklist = useCallback(() => {
    update({ checklistDismissed: true, checklistOpen: false });
  }, [update]);

  const showChecklist = useCallback(() => {
    update({ checklistDismissed: false, checklistOpen: true });
  }, [update]);

  const resetOnboarding = useCallback(() => {
    update({ ...DEFAULT_ONBOARDING });
    setTourStep(0);
  }, [update]);

  const markVisitedEmail = useCallback(() => {
    setState((prev) => {
      if (prev.visitedEmail) return prev;
      const next = { ...prev, visitedEmail: true };
      saveOnboardingState(storageKey, next);
      return next;
    });
  }, [storageKey]);

  const markVisitedTeam = useCallback(() => {
    setState((prev) => {
      if (prev.visitedTeam) return prev;
      const next = { ...prev, visitedTeam: true };
      saveOnboardingState(storageKey, next);
      return next;
    });
  }, [storageKey]);

  return {
    state,
    tourActive,
    tourStep,
    startTour,
    closeTour,
    completeTour,
    nextTourStep,
    prevTourStep,
    setChecklistOpen,
    dismissChecklist,
    showChecklist,
    resetOnboarding,
    markVisitedEmail,
    markVisitedTeam,
  };
}

export interface TourStep {
  id: string;
  selector: string;
  title: string;
  description: string;
  placement?: 'right' | 'left' | 'bottom' | 'top';
  requiresSidebar?: boolean;
  requiresGlobalNav?: boolean;
}

export const PRODUCT_TOUR_STEPS: TourStep[] = [
  {
    id: 'new-work-item',
    selector: '[data-tour="sidebar-new-item"]',
    title: 'Create work fast',
    description:
      'Start a new project or add a work item from anywhere in the workspace using this quick button.',
    placement: 'right',
    requiresSidebar: true,
  },
  {
    id: 'command-palette',
    selector: '[data-tour="header-search"]',
    title: 'Jump anywhere with ⌘K',
    description:
      'Open the command palette to search projects, work items, teammates, or launch actions without leaving the keyboard.',
    placement: 'bottom',
  },
  {
    id: 'projects',
    selector: '[data-tour="sidebar-projects"]',
    title: 'Organize projects & delivery',
    description:
      'Each project includes work items, cycles, modules, saved views, pages, intake, and analytics.',
    placement: 'right',
    requiresSidebar: true,
    requiresGlobalNav: true,
  },
  {
    id: 'team',
    selector: '[data-tour="sidebar-team"]',
    title: 'Manage your team & access',
    description:
      'Invite teammates with prefilled sign-in links, review active roles, and export the member directory.',
    placement: 'right',
    requiresSidebar: true,
    requiresGlobalNav: true,
  },
  {
    id: 'email',
    selector: '[data-tour="sidebar-email"]',
    title: 'Send & organize workspace email',
    description:
      'Compose emails, manage folders and labels, save synced drafts, and print clean message threads.',
    placement: 'right',
    requiresSidebar: true,
    requiresGlobalNav: true,
  },
  {
    id: 'settings',
    selector: '[data-tour="sidebar-settings"]',
    title: 'Workspace settings & tour replay',
    description:
      'Adjust workspace defaults, switch display density, back up data, or replay this walkthrough anytime.',
    placement: 'right',
    requiresSidebar: true,
    requiresGlobalNav: true,
  },
];

interface ProductTourProps {
  open: boolean;
  stepIndex: number;
  steps?: TourStep[];
  onNext: () => void;
  onPrev: () => void;
  onSkip: () => void;
  onEnsureSidebarOpen?: () => void;
  onEnsureGlobalNav?: () => void;
}

interface RectBox {
  top: number;
  left: number;
  width: number;
  height: number;
}

const CARD_WIDTH = 312;
const VIEWPORT_MARGIN = 16;
const SPOTLIGHT_PAD = 6;

export function ProductTour({
  open,
  stepIndex,
  steps = PRODUCT_TOUR_STEPS,
  onNext,
  onPrev,
  onSkip,
  onEnsureSidebarOpen,
  onEnsureGlobalNav,
}: ProductTourProps) {
  const step = steps[stepIndex];
  const [targetRect, setTargetRect] = useState<RectBox | null>(null);
  const [viewport, setViewport] = useState({ width: 1280, height: 800 });

  // Prepare visible chrome before measuring the step target
  useEffect(() => {
    if (!open || !step) return;
    if (step.requiresSidebar) onEnsureSidebarOpen?.();
    if (step.requiresGlobalNav) onEnsureGlobalNav?.();
  }, [open, step, onEnsureSidebarOpen, onEnsureGlobalNav]);

  const measureTarget = useCallback(() => {
    if (!open || !step || typeof window === 'undefined') return;
    setViewport({ width: window.innerWidth, height: window.innerHeight });

    const el = document.querySelector(step.selector) as HTMLElement | null;
    if (!el) {
      setTargetRect(null);
      return;
    }
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) {
      setTargetRect(null);
      return;
    }
    setTargetRect({
      top: rect.top,
      left: rect.left,
      width: rect.width,
      height: rect.height,
    });
  }, [open, step]);

  useLayoutEffect(() => {
    if (!open || !step) return;
    measureTarget();
    const t1 = window.setTimeout(measureTarget, 80);
    const t2 = window.setTimeout(measureTarget, 260);
    window.addEventListener('resize', measureTarget);
    window.addEventListener('scroll', measureTarget, true);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.removeEventListener('resize', measureTarget);
      window.removeEventListener('scroll', measureTarget, true);
    };
  }, [open, step, measureTarget]);

  // Keyboard navigation
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onSkip();
      } else if (e.key === 'ArrowRight' || e.key === 'Enter') {
        e.preventDefault();
        onNext();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        onPrev();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onNext, onPrev, onSkip]);

  if (!open || !step) return null;

  const isLast = stepIndex === steps.length - 1;
  const spotTop = targetRect ? Math.max(4, targetRect.top - SPOTLIGHT_PAD) : 0;
  const spotLeft = targetRect ? Math.max(4, targetRect.left - SPOTLIGHT_PAD) : 0;
  const spotWidth = targetRect ? targetRect.width + SPOTLIGHT_PAD * 2 : 0;
  const spotHeight = targetRect ? targetRect.height + SPOTLIGHT_PAD * 2 : 0;

  // Position coach mark card cleanly relative to spotlight, staying inside viewport
  let cardStyle: React.CSSProperties;
  const estimatedHeight = 196;
  const effectiveCardWidth = Math.min(CARD_WIDTH, viewport.width - VIEWPORT_MARGIN * 2);

  if (!targetRect || viewport.width < 640) {
    cardStyle = {
      width: effectiveCardWidth,
      left: Math.max(VIEWPORT_MARGIN, (viewport.width - effectiveCardWidth) / 2),
      top: Math.max(VIEWPORT_MARGIN, (viewport.height - estimatedHeight) / 2),
    };
  } else {
    const placement = step.placement ?? 'right';
    let top = spotTop;
    let left = spotLeft;

    if (placement === 'right') {
      left = spotLeft + spotWidth + 14;
      top = spotTop;
      if (left + effectiveCardWidth > viewport.width - VIEWPORT_MARGIN) {
        left = Math.max(VIEWPORT_MARGIN, viewport.width - effectiveCardWidth - VIEWPORT_MARGIN);
        top = spotTop + spotHeight + 14;
      }
    } else if (placement === 'left') {
      left = spotLeft - effectiveCardWidth - 14;
      top = spotTop;
      if (left < VIEWPORT_MARGIN) {
        left = VIEWPORT_MARGIN;
        top = spotTop + spotHeight + 14;
      }
    } else if (placement === 'bottom') {
      left = Math.min(
        viewport.width - effectiveCardWidth - VIEWPORT_MARGIN,
        Math.max(VIEWPORT_MARGIN, spotLeft + spotWidth - effectiveCardWidth)
      );
      top = spotTop + spotHeight + 14;
    } else {
      left = Math.max(VIEWPORT_MARGIN, spotLeft);
      top = Math.max(VIEWPORT_MARGIN, spotTop - estimatedHeight - 14);
    }

    top = Math.min(Math.max(VIEWPORT_MARGIN, top), viewport.height - estimatedHeight - VIEWPORT_MARGIN);
    cardStyle = { width: effectiveCardWidth, left, top };
  }

  return (
    <div
      className="no-print fixed inset-0 z-[70]"
      role="dialog"
      aria-modal="true"
      aria-label={`Product tour step ${stepIndex + 1} of ${steps.length}: ${step.title}`}
    >
      {/* Dim backdrop with smooth SVG spotlight cutout */}
      <svg
        className="fixed inset-0 h-full w-full"
        width={viewport.width}
        height={viewport.height}
        aria-hidden="true"
        onClick={onSkip}
      >
        <defs>
          <mask id="tour-spotlight-mask">
            <rect x="0" y="0" width="100%" height="100%" fill="white" />
            {targetRect && (
              <rect
                x={spotLeft}
                y={spotTop}
                width={spotWidth}
                height={spotHeight}
                rx="8"
                ry="8"
                fill="black"
              />
            )}
          </mask>
        </defs>
        <rect
          x="0"
          y="0"
          width="100%"
          height="100%"
          fill="rgba(0,0,0,0.56)"
          mask="url(#tour-spotlight-mask)"
        />
      </svg>

      {/* Spotlight highlight ring */}
      {targetRect && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed rounded-[8px] ring-1 ring-white/80 transition-all duration-200 ease-out"
          style={{
            top: spotTop,
            left: spotLeft,
            width: spotWidth,
            height: spotHeight,
          }}
        />
      )}

      {/* Floating coach mark card */}
      <div
        className="fixed z-[71] rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-4 text-[var(--fg-primary)] shadow-popover transition-all duration-200 ease-out"
        style={cardStyle}
      >
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="font-mono text-[11px] font-medium text-[var(--fg-muted)] tabular-nums">
            Step {stepIndex + 1} of {steps.length}
          </span>
          <button
            type="button"
            onClick={onSkip}
            aria-label="Skip product tour"
            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <h3 className="font-display text-[14.5px] font-semibold leading-snug tracking-[-0.01em] text-[var(--fg-primary)]">
          {step.title}
        </h3>
        <p className="mt-1.5 text-[12.5px] leading-relaxed text-[var(--fg-secondary)]">
          {step.description}
        </p>

        {/* Progress dots */}
        <div className="mt-3.5 flex items-center gap-1.5" aria-hidden="true">
          {steps.map((s, idx) => (
            <span
              key={s.id}
              className={`h-1 rounded-full transition-all ${
                idx === stepIndex
                  ? 'w-4 bg-[var(--fg-primary)]'
                  : idx < stepIndex
                  ? 'w-1.5 bg-[var(--fg-secondary)]'
                  : 'w-1.5 bg-[var(--border-strong)]'
              }`}
            />
          ))}
        </div>

        <div className="mt-4 flex items-center justify-between gap-2 border-t border-[var(--border)] pt-3">
          <button
            type="button"
            onClick={onSkip}
            className="text-[12px] text-[var(--fg-muted)] transition-colors hover:text-[var(--fg-primary)]"
          >
            Skip tour
          </button>
          <div className="flex items-center gap-1.5">
            {stepIndex > 0 && (
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<ArrowLeft className="h-3 w-3" />}
                onClick={onPrev}
              >
                Back
              </Button>
            )}
            <Button variant="primary" size="sm" onClick={onNext}>
              <span>{isLast ? 'Done' : 'Next'}</span>
              {!isLast && <ArrowRight className="h-3 w-3" />}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

interface OnboardingChecklistProps {
  store: PlaneStoreState;
  state: OnboardingState;
  tourActive: boolean;
  onStartTour: () => void;
  onToggleOpen: (open: boolean) => void;
  onDismiss: () => void;
  onNavigate: (route: ActiveRoute) => void;
  onOpenNewProject: () => void;
  onOpenNewWorkItem: () => void;
}

interface ChecklistTask {
  id: string;
  label: string;
  done: boolean;
  icon: React.ComponentType<{ className?: string }>;
  action: () => void;
}

export function OnboardingChecklist({
  store,
  state,
  tourActive,
  onStartTour,
  onToggleOpen,
  onDismiss,
  onNavigate,
  onOpenNewProject,
  onOpenNewWorkItem,
}: OnboardingChecklistProps) {
  if (state.checklistDismissed || tourActive) return null;

  const tasks: ChecklistTask[] = [
    {
      id: 'tour',
      label: 'Take the product tour',
      done: state.tourCompleted,
      icon: Compass,
      action: onStartTour,
    },
    {
      id: 'project',
      label: 'Create a project',
      done: store.projects.length > 0,
      icon: FolderPlus,
      action: onOpenNewProject,
    },
    {
      id: 'work-item',
      label: 'Add a work item',
      done: store.workItems.length > 0,
      icon: ListPlus,
      action: onOpenNewWorkItem,
    },
    {
      id: 'team',
      label: 'Review or invite teammates',
      done: state.visitedTeam || (store.invitations ?? []).length > 0,
      icon: Users,
      action: () => onNavigate({ kind: 'global', section: 'team' }),
    },
    {
      id: 'email',
      label: 'Open workspace email',
      done: state.visitedEmail || (store.emailLogs ?? []).length > 0,
      icon: Mail,
      action: () => onNavigate({ kind: 'global', section: 'email' }),
    },
  ];

  const completedCount = tasks.filter((t) => t.done).length;
  const totalCount = tasks.length;
  const allDone = completedCount === totalCount;
  const pct = Math.round((completedCount / totalCount) * 100);

  if (!state.checklistOpen) {
    return (
      <button
        type="button"
        onClick={() => onToggleOpen(true)}
        aria-label="Open getting started checklist"
        className="no-print fixed bottom-4 right-4 z-40 inline-flex items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-[12.5px] font-medium text-[var(--fg-primary)] shadow-popover transition-colors hover:bg-[var(--bg-hover)]"
      >
        <Sparkles className="h-3.5 w-3.5 text-[var(--fg-muted)]" aria-hidden="true" />
        <span>Getting started</span>
        <span className="font-mono text-[11px] text-[var(--fg-muted)] tabular-nums">
          {completedCount}/{totalCount}
        </span>
      </button>
    );
  }

  return (
    <aside
      aria-label="Onboarding checklist"
      className="no-print fixed bottom-4 right-4 z-40 w-[308px] max-w-[calc(100vw-2rem)] rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-popover"
    >
      <div className="flex items-start justify-between gap-2 px-4 pt-3.5 pb-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="font-display text-[13.5px] font-semibold text-[var(--fg-primary)]">
              Getting started
            </h2>
            <span className="font-mono text-[11px] text-[var(--fg-muted)] tabular-nums">
              {completedCount}/{totalCount}
            </span>
          </div>
          <p className="mt-0.5 text-[11.5px] text-[var(--fg-muted)]">
            {allDone ? 'Workspace setup complete.' : 'Complete a few quick steps to get oriented.'}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            onClick={() => onToggleOpen(false)}
            aria-label="Minimize checklist"
            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
          >
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss checklist"
            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Progress bar */}
      <div className="px-4 pb-3">
        <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
          <div
            className="h-full rounded-full bg-[var(--fg-primary)] transition-all duration-300 ease-out"
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      <ul className="divide-y divide-[var(--border)] border-t border-[var(--border)]">
        {tasks.map((task) => {
          const Icon = task.icon;
          return (
            <li key={task.id}>
              <button
                type="button"
                onClick={task.action}
                className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
              >
                <span
                  aria-hidden="true"
                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-colors ${
                    task.done
                      ? 'border-[var(--fg-primary)] bg-[var(--fg-primary)] text-[var(--bg-canvas)]'
                      : 'border-[var(--border-strong)] bg-transparent'
                  }`}
                >
                  {task.done && <Check className="h-2.5 w-2.5" strokeWidth={2.75} />}
                </span>
                <span
                  className={`min-w-0 flex-1 truncate text-[12.5px] ${
                    task.done
                      ? 'text-[var(--fg-muted)] line-through'
                      : 'font-medium text-[var(--fg-primary)]'
                  }`}
                >
                  {task.label}
                </span>
                <Icon className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
              </button>
            </li>
          );
        })}
      </ul>

      <div className="flex items-center justify-between gap-2 border-t border-[var(--border)] px-4 py-2.5">
        <Button
          variant={allDone ? 'secondary' : 'primary'}
          size="sm"
          leftIcon={<Compass className="h-3.5 w-3.5" />}
          onClick={onStartTour}
        >
          {state.tourCompleted ? 'Replay tour' : 'Start tour'}
        </Button>
        <button
          type="button"
          onClick={onDismiss}
          className="text-[11.5px] text-[var(--fg-muted)] transition-colors hover:text-[var(--fg-primary)]"
        >
          {allDone ? 'Done' : 'Hide'}
        </button>
      </div>
    </aside>
  );
}
