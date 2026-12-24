export type StateGroup = 'backlog' | 'unstarted' | 'started' | 'completed' | 'cancelled';

export type Priority = 'urgent' | 'high' | 'medium' | 'low' | 'none';

export type LayoutType = 'list' | 'kanban' | 'spreadsheet' | 'calendar' | 'gantt';

export type GroupByOption = 'state' | 'priority' | 'cycle' | 'module' | 'assignee' | 'none';

export type OrderByOption =
  | 'sequence_id'
  | 'priority'
  | 'updated_at'
  | 'target_date'
  | 'name'
  | 'estimate_point';

export type ThemeMode = 'light' | 'dark' | 'system';

export type ModuleStatus = 'backlog' | 'planned' | 'in-progress' | 'paused' | 'completed' | 'cancelled';

export type IntakeStatus = 'pending' | 'accepted' | 'declined' | 'snoozed';

export type ProjectNetwork = 'public' | 'private';

export type ProjectSection =
  | 'work-items'
  | 'cycles'
  | 'modules'
  | 'views'
  | 'pages'
  | 'intake'
  | 'analytics'
  | 'settings';

export type GlobalSection =
  | 'home'
  | 'your-work'
  | 'projects'
  | 'team'
  | 'email'
  | 'settings';

export type BuiltinMemberRole = 'Admin' | 'Member' | 'Guest';
export type MemberRole = BuiltinMemberRole | (string & {});

export const BUILTIN_ROLES: BuiltinMemberRole[] = ['Admin', 'Member', 'Guest'];

export interface RolePermissions {
  manageWorkspace: boolean;
  manageMembers: boolean;
  manageProjects: boolean;
  manageWorkItems: boolean;
  manageDocs: boolean;
}

export interface CustomRole {
  id: string;
  name: string;
  description: string;
  permissions: RolePermissions;
}

export type EmailTemplateCategory = 'invite' | 'welcome' | 'update' | 'custom';

export interface EmailTemplate {
  id: string;
  name: string;
  subject: string;
  body: string;
  category: EmailTemplateCategory;
  isDefault?: boolean;
}

export interface Member {
  id: string;
  name: string;
  email: string;
  role: MemberRole;
  title: string;
  avatarUrl: string;
  initials: string;
  color: string;
}

export interface Invitation {
  id: string;
  email: string;
  role: MemberRole;
  title: string;
  invitedById: string;
  createdAt: string;
  status: 'pending' | 'accepted' | 'revoked';
}

export interface ProjectState {
  id: string;
  projectId: string;
  name: string;
  group: StateGroup;
  color: string;
  order: number;
}

export interface Label {
  id: string;
  projectId: string;
  name: string;
  color: string;
}

export interface Project {
  id: string;
  name: string;
  identifier: string; // e.g., "PLN"
  description: string;
  icon: string; // Lucide icon key or short glyph
  color: string;
  network: ProjectNetwork;
  leadId: string;
  memberIds: string[];
  isFavorite: boolean;
  createdAt: string;
  coverGradient: string;
}

export interface SubItem {
  id: string;
  title: string;
  completed: boolean;
}

export interface ActivityComment {
  id: string;
  authorId: string;
  body: string;
  createdAt: string;
  kind: 'comment' | 'activity';
}

export interface WorkItem {
  id: string;
  projectId: string;
  sequenceId: number;
  title: string;
  description: string;
  stateId: string;
  priority: Priority;
  assigneeIds: string[];
  labelIds: string[];
  cycleId: string | null;
  moduleIds: string[];
  estimatePoint: number | null;
  startDate: string | null; // YYYY-MM-DD
  targetDate: string | null; // YYYY-MM-DD
  completedAt: string | null;
  createdById: string;
  createdAt: string;
  updatedAt: string;
  subscribedIds: string[];
  subItems: SubItem[];
  comments: ActivityComment[];
  isDraft?: boolean;
}

export interface Cycle {
  id: string;
  projectId: string;
  name: string;
  description: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  ownerId: string;
  isFavorite: boolean;
}

export interface Module {
  id: string;
  projectId: string;
  name: string;
  description: string;
  status: ModuleStatus;
  startDate: string | null;
  targetDate: string | null;
  leadId: string;
  memberIds: string[];
  isFavorite: boolean;
}

export interface FilterState {
  search: string;
  stateIds: string[];
  priorities: Priority[];
  assigneeIds: string[];
  labelIds: string[];
  cycleId: string | null;
  moduleId: string | null;
}

export interface DisplayOptions {
  groupBy: GroupByOption;
  orderBy: OrderByOption;
  showSubItems: boolean;
  showEmptyGroups: boolean;
  visibleFields: {
    id: boolean;
    priority: boolean;
    state: boolean;
    assignees: boolean;
    labels: boolean;
    dueDate: boolean;
    estimate: boolean;
  };
}

export interface SavedView {
  id: string;
  projectId: string;
  name: string;
  description: string;
  filters: FilterState;
  layout: LayoutType;
  groupBy: GroupByOption;
  isFavorite: boolean;
  createdById: string;
  createdAt: string;
}

export interface PageDoc {
  id: string;
  projectId: string;
  title: string;
  content: string; // Markdown-like plain text with headings/checklists
  authorId: string;
  updatedAt: string;
  isFavorite: boolean;
  isLocked: boolean;
  isArchived: boolean;
}

export interface IntakeItem {
  id: string;
  projectId: string;
  title: string;
  description: string;
  priority: Priority;
  source: 'Email' | 'Slack' | 'Support' | 'GitHub';
  submittedBy: string;
  submittedAt: string;
  status: IntakeStatus;
  snoozedUntil?: string | null;
  convertedWorkItemId?: string | null;
}

export interface EmailLogEntry {
  id: string;
  to: string[];
  cc?: string[];
  bcc?: string[];
  replyTo?: string[];
  subject: string;
  sentAt: string;
  sentBy: string;
  kind: 'direct' | 'invite';
  status: 'sent' | 'failed';
  error?: string;
  from?: string;
  body?: string;
  direction?: 'sent' | 'received';
}

export interface EmailPreference {
  id: string;
  email: string;
  status: 'subscribed' | 'unsubscribed';
  updatedAt: string;
  subscribedAt?: string;
  unsubscribedAt?: string;
  source: 'explicit_opt_in' | 'one_click_link' | 'workspace_admin';
  consentConfirmed?: boolean;
  consentNote?: string;
}

export interface WorkspaceSettings {
  name: string;
  slug: string;
  theme: ThemeMode;
  accentColor: string;
  currentUserId: string;
  sidebarCollapsed: boolean;
  defaultSection?: GlobalSection;
  defaultProjectNetwork?: ProjectNetwork;
  compactMode?: boolean;
  emailSenderName?: string;
  emailReplyTo?: string;
  autoSendInviteEmail?: boolean;
  customRoles?: CustomRole[];
  emailTemplates?: EmailTemplate[];
  defaultInviteTemplateId?: string;
}

export interface WorkspaceMailDraft {
  id: string;
  to: string[];
  cc: string[];
  bcc: string[];
  replyTo?: string;
  subject: string;
  body: string;
  updatedAt: string;
}

export interface WorkspaceMailState {
  readIds: string[];
  starredIds: string[];
  archivedIds: string[];
  trashedIds: string[];
  hiddenIds: string[];
  labels: string[];
  labelMap: Record<string, string[]>;
  drafts: WorkspaceMailDraft[];
  signature: string;
  density: 'comfortable' | 'compact';
  defaultFolder: 'all' | 'inbox';
}

export interface PlaneStoreState {
  workspace: WorkspaceSettings;
  members: Member[];
  projects: Project[];
  states: ProjectState[];
  labels: Label[];
  workItems: WorkItem[];
  cycles: Cycle[];
  modules: Module[];
  views: SavedView[];
  pages: PageDoc[];
  intakeItems: IntakeItem[];
  invitations?: Invitation[];
  emailLogs?: EmailLogEntry[];
  emailPreferences?: EmailPreference[];
  mailState?: WorkspaceMailState;
}

export type ActiveRoute =
  | { kind: 'global'; section: GlobalSection; tab?: string }
  | { kind: 'project'; projectId: string; section: ProjectSection; entityId?: string };

export const EMPTY_FILTERS: FilterState = {
  search: '',
  stateIds: [],
  priorities: [],
  assigneeIds: [],
  labelIds: [],
  cycleId: null,
  moduleId: null,
};

export const DEFAULT_DISPLAY: DisplayOptions = {
  groupBy: 'state',
  orderBy: 'sequence_id',
  showSubItems: true,
  showEmptyGroups: true,
  visibleFields: {
    id: true,
    priority: true,
    state: true,
    assignees: true,
    labels: true,
    dueDate: true,
    estimate: true,
  },
};

export const STATE_GROUP_META: Record<
  StateGroup,
  { label: string; color: string; order: number }
> = {
  backlog: { label: 'Backlog', color: '#94a3b8', order: 0 },
  unstarted: { label: 'Unstarted', color: '#3f76ff', order: 1 },
  started: { label: 'Started', color: '#f59e0b', order: 2 },
  completed: { label: 'Completed', color: '#16a34a', order: 3 },
  cancelled: { label: 'Cancelled', color: '#dc2626', order: 4 },
};

export const PRIORITY_META: Record<
  Priority,
  { label: string; rank: number; color: string }
> = {
  urgent: { label: 'Urgent', rank: 0, color: '#dc2626' },
  high: { label: 'High', rank: 1, color: '#ea580c' },
  medium: { label: 'Medium', rank: 2, color: '#d97706' },
  low: { label: 'Low', rank: 3, color: '#16a34a' },
  none: { label: 'None', rank: 4, color: '#9ca3af' },
};

export const MODULE_STATUS_META: Record<
  ModuleStatus,
  { label: string; color: string }
> = {
  backlog: { label: 'Backlog', color: '#94a3b8' },
  planned: { label: 'Planned', color: '#3f76ff' },
  'in-progress': { label: 'In Progress', color: '#f59e0b' },
  paused: { label: 'Paused', color: '#8b5cf6' },
  completed: { label: 'Completed', color: '#16a34a' },
  cancelled: { label: 'Cancelled', color: '#dc2626' },
};
