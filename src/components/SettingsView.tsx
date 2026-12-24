import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Mail,
  Minus,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Send,
  Shield,
  ShieldCheck,
  Square,
  Tag,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  EmailSettingsTab,
  type EmailServiceStatus,
  type SendEmailInput,
} from './EmailSettingsTab';
import {
  BUILTIN_ROLES,
  CustomRole,
  EmailPreference,
  Invitation,
  Member,
  MemberRole,
  PlaneStoreState,
  Project,
  ProjectNetwork,
  RolePermissions,
  STATE_GROUP_META,
  StateGroup,
} from '../types/plane';
import { getDefaultInviteTemplate, renderEmailTemplate } from '../utils/emailTemplates';
import { MemberAvatar, StateIcon } from './Icons';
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
  SegmentedControl,
  Select,
  SettingCard,
  Tabs,
  Textarea,
} from './ui';

type WorkspaceTab =
  | 'overview'
  | 'members'
  | 'invitations'
  | 'email'
  | 'roles'
  | 'general'
  | 'security'
  | 'appearance'
  | 'data';

type ProjectTab = 'general' | 'states' | 'labels';

const BUILTIN_ROLE_DESCRIPTIONS: Record<string, string> = {
  Admin: 'Full access to workspace configuration, members, roles, templates, and all projects.',
  Member: 'Can create and manage projects, work items, cycles, modules, views, and pages.',
  Guest: 'Scoped access to view and comment on assigned projects and work items.',
};

const EMPTY_PERMISSIONS: RolePermissions = {
  manageWorkspace: false,
  manageMembers: false,
  manageProjects: false,
  manageWorkItems: true,
  manageDocs: true,
};

const ROLE_PERMISSION_LABELS: Array<{
  key: keyof RolePermissions;
  label: string;
  description: string;
}> = [
  { key: 'manageWorkspace', label: 'Manage workspace', description: 'Edit workspace identity, appearance, and email templates.' },
  { key: 'manageMembers', label: 'Manage members', description: 'Invite teammates, edit profiles, and assign roles.' },
  { key: 'manageProjects', label: 'Manage projects', description: 'Create, configure, and archive projects, states, and labels.' },
  { key: 'manageWorkItems', label: 'Manage work items', description: 'Create, edit, assign, and transition work items.' },
  { key: 'manageDocs', label: 'Manage cycles & docs', description: 'Create and edit cycles, modules, views, and pages.' },
];

const PERMISSION_MATRIX: Array<{
  category: string;
  capability: string;
  permKey: keyof RolePermissions;
  admin: boolean;
  member: boolean;
  guest: boolean;
}> = [
  { category: 'Workspace', capability: 'View workspace overview', permKey: 'manageWorkItems', admin: true, member: true, guest: true },
  { category: 'Workspace', capability: 'Edit workspace name, slug & appearance', permKey: 'manageWorkspace', admin: true, member: false, guest: false },
  { category: 'Workspace', capability: 'Manage email templates & defaults', permKey: 'manageWorkspace', admin: true, member: false, guest: false },
  { category: 'Members', capability: 'View member directory', permKey: 'manageWorkItems', admin: true, member: true, guest: true },
  { category: 'Members', capability: 'Invite new members', permKey: 'manageMembers', admin: true, member: false, guest: false },
  { category: 'Members', capability: 'Change roles & remove members', permKey: 'manageMembers', admin: true, member: false, guest: false },
  { category: 'Projects', capability: 'Create & configure projects', permKey: 'manageProjects', admin: true, member: true, guest: false },
  { category: 'Projects', capability: 'Delete projects', permKey: 'manageWorkspace', admin: true, member: false, guest: false },
  { category: 'Projects', capability: 'Manage workflow states & labels', permKey: 'manageProjects', admin: true, member: true, guest: false },
  { category: 'Work Items', capability: 'Create, edit & transition work items', permKey: 'manageWorkItems', admin: true, member: true, guest: false },
  { category: 'Work Items', capability: 'Comment & view assigned items', permKey: 'manageWorkItems', admin: true, member: true, guest: true },
  { category: 'Cycles & Docs', capability: 'Manage cycles, modules & saved views', permKey: 'manageDocs', admin: true, member: true, guest: false },
  { category: 'Cycles & Docs', capability: 'Create & edit project pages', permKey: 'manageDocs', admin: true, member: true, guest: false },
];

function makeRoleId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `role-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `role-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function formatShortTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

function sanitizeSlug(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

export type WorkspaceSettingsMode = 'all' | 'team' | 'email' | 'settings';

interface WorkspaceSettingsViewProps {
  store: PlaneStoreState;
  mode?: WorkspaceSettingsMode;
  initialTab?: WorkspaceTab;
  initialEmailTo?: string;
  onClearInitialEmailTo?: () => void;
  onOpenEmail?: (email: string) => void;
  currentUserEmail?: string;
  emailStatus: EmailServiceStatus | null;
  loadingEmailStatus: boolean;
  onUpdateWorkspace: (patch: Partial<PlaneStoreState['workspace']>) => void;
  onUpdateMember: (id: string, patch: Partial<Pick<Member, 'name' | 'title' | 'role'>>) => void;
  onRemoveMember: (id: string) => void;
  onInviteMember: (payload: {
    email: string;
    role: MemberRole;
    title: string;
    sendEmail?: boolean;
    customSubject?: string;
    customMessage?: string;
  }) => void;
  onSendEmail: (input: SendEmailInput) => Promise<{ ok: boolean; error?: string }>;
  onDeleteEmailLog?: (id: string) => void;
  onUpdateEmailPreference?: (input: {
    email: string;
    status: 'subscribed' | 'unsubscribed';
    source: EmailPreference['source'];
    consentConfirmed?: boolean;
    consentNote?: string;
  }) => void;
  canFetchRemoteEmail?: boolean;
  onAcceptInvitation: (id: string) => void;
  onRevokeInvitation: (id: string) => void;
  onResetDemo: () => void;
  onImportStore?: (next: PlaneStoreState) => void;
  onSignOut?: () => void;
  onNotify: (message: string) => void;
}

const DEFAULT_TAB_BY_MODE: Record<WorkspaceSettingsMode, WorkspaceTab> = {
  all: 'overview',
  team: 'members',
  email: 'email',
  settings: 'general',
};

const ALLOWED_TABS_BY_MODE: Record<WorkspaceSettingsMode, WorkspaceTab[]> = {
  all: ['overview', 'members', 'invitations', 'email', 'roles', 'general', 'data'],
  team: ['members', 'invitations', 'roles'],
  email: ['email'],
  settings: ['general', 'data'],
};

export function WorkspaceSettingsView({
  store,
  mode = 'all',
  initialTab,
  initialEmailTo,
  onClearInitialEmailTo,
  onOpenEmail,
  currentUserEmail,
  emailStatus,
  loadingEmailStatus,
  onUpdateWorkspace,
  onUpdateMember,
  onRemoveMember,
  onInviteMember,
  onSendEmail,
  onDeleteEmailLog,
  onUpdateEmailPreference,
  canFetchRemoteEmail,
  onAcceptInvitation,
  onRevokeInvitation,
  onResetDemo,
  onImportStore,
  onSignOut,
  onNotify,
}: WorkspaceSettingsViewProps) {
  const resolveInitialTab = (nextMode: WorkspaceSettingsMode, requested?: WorkspaceTab): WorkspaceTab => {
    const allowed = ALLOWED_TABS_BY_MODE[nextMode];
    if (requested && allowed.includes(requested)) return requested;
    return DEFAULT_TAB_BY_MODE[nextMode];
  };
  const [tab, setTab] = useState<WorkspaceTab>(() => resolveInitialTab(mode, initialTab));

  useEffect(() => {
    setTab(resolveInitialTab(mode, initialTab));
  }, [mode, initialTab]);

  // General form state
  const [nameDraft, setNameDraft] = useState(store.workspace.name);
  const [nameError, setNameError] = useState('');
  const [slugDraft, setSlugDraft] = useState(store.workspace.slug);
  const [slugError, setSlugError] = useState('');

  // Member directory filters, sort & selection
  const [memberSearch, setMemberSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | MemberRole>('all');
  const [memberSort, setMemberSort] = useState<'name' | 'role' | 'email' | 'workload'>('name');
  const [selectedMemberIds, setSelectedMemberIds] = useState<Set<string>>(new Set());
  const [bulkRoleTarget, setBulkRoleTarget] = useState<MemberRole>('Member');
  const [inspectingMember, setInspectingMember] = useState<Member | null>(null);

  // Edit member dialog
  const [editingMember, setEditingMember] = useState<Member | null>(null);
  const [editName, setEditName] = useState('');
  const [editTitle, setEditTitle] = useState('');
  const [editRole, setEditRole] = useState<MemberRole>('Member');
  const [editError, setEditError] = useState('');

  // Remove member confirm
  const [removingMember, setRemovingMember] = useState<Member | null>(null);

  // Invite dialog
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteBulkMode, setInviteBulkMode] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteBulkEmails, setInviteBulkEmails] = useState('');
  const [inviteRole, setInviteRole] = useState<MemberRole>('Member');
  const [inviteTitle, setInviteTitle] = useState('');
  const [inviteSendEmail, setInviteSendEmail] = useState(true);
  const [inviteShowEmailEditor, setInviteShowEmailEditor] = useState(false);
  const [inviteEmailSubject, setInviteEmailSubject] = useState('');
  const [inviteEmailMessage, setInviteEmailMessage] = useState('');
  const [inviteEmailCustomized, setInviteEmailCustomized] = useState(false);
  const [inviteShowNewRole, setInviteShowNewRole] = useState(false);
  const [inlineRoleName, setInlineRoleName] = useState('');
  const [inlineRoleDesc, setInlineRoleDesc] = useState('');
  const [inlineRoleError, setInlineRoleError] = useState('');
  const [inviteError, setInviteError] = useState('');

  // Custom role dialog (Roles tab)
  const [roleDialogOpen, setRoleDialogOpen] = useState(false);
  const [editingCustomRole, setEditingCustomRole] = useState<CustomRole | null>(null);
  const [roleNameDraft, setRoleNameDraft] = useState('');
  const [roleDescDraft, setRoleDescDraft] = useState('');
  const [rolePermsDraft, setRolePermsDraft] = useState<RolePermissions>(EMPTY_PERMISSIONS);
  const [roleFormError, setRoleFormError] = useState('');
  const [deletingCustomRole, setDeletingCustomRole] = useState<CustomRole | null>(null);

  // Customize & resend invitation modal
  const [resendInviteTarget, setResendInviteTarget] = useState<Invitation | null>(null);
  const [resendSubject, setResendSubject] = useState('');
  const [resendMessage, setResendMessage] = useState('');
  const [resendError, setResendError] = useState('');

  // Quick compose recipient for Email tab
  const [composeInitialTo, setComposeInitialTo] = useState<string>(initialEmailTo ?? '');
  const [resendingInviteId, setResendingInviteId] = useState<string | null>(null);

  useEffect(() => {
    if (initialEmailTo) {
      setComposeInitialTo(initialEmailTo);
    }
  }, [initialEmailTo]);

  // Invitations filter, search & revoke confirm
  const [inviteFilter, setInviteFilter] = useState<'all' | Invitation['status']>('all');
  const [inviteSearch, setInviteSearch] = useState('');
  const [revokingInvite, setRevokingInvite] = useState<Invitation | null>(null);

  // Reset workspace confirm
  const [resetOpen, setResetOpen] = useState(false);
  const [importError, setImportError] = useState('');

  const customRoles = store.workspace.customRoles ?? [];
  const allRoles = useMemo<MemberRole[]>(() => {
    const names = new Set<string>(BUILTIN_ROLES);
    for (const r of customRoles) {
      if (r.name.trim()) names.add(r.name.trim());
    }
    for (const m of store.members) {
      if (m.role && m.role.trim()) names.add(m.role.trim());
    }
    return Array.from(names);
  }, [customRoles, store.members]);

  const roleDescriptionMap = useMemo(() => {
    const map: Record<string, string> = { ...BUILTIN_ROLE_DESCRIPTIONS };
    for (const r of customRoles) {
      map[r.name] = r.description || 'Custom workspace role.';
    }
    return map;
  }, [customRoles]);

  const defaultInviteTemplate = useMemo(
    () =>
      getDefaultInviteTemplate(
        store.workspace.emailTemplates,
        store.workspace.defaultInviteTemplateId
      ),
    [store.workspace.emailTemplates, store.workspace.defaultInviteTemplateId]
  );

  const invitations = store.invitations ?? [];
  const pendingInvitations = invitations.filter((i) => i.status === 'pending');
  const adminCount = store.members.filter((m) => m.role === 'Admin').length;

  const memberMap = useMemo(
    () => new Map(store.members.map((m) => [m.id, m])),
    [store.members]
  );

  const buildInvitePreview = (email: string, role: string, title: string) => {
    const vars = {
      workspace: store.workspace.name,
      email: email.trim().toLowerCase() || 'teammate@company.com',
      role: role || 'Member',
      title: title.trim() || role || 'Team Member',
      loginUrl: typeof window !== 'undefined' ? window.location.origin : '',
      senderName: store.workspace.emailSenderName || store.workspace.name,
    };
    return {
      subject: renderEmailTemplate(defaultInviteTemplate.subject, vars),
      message: renderEmailTemplate(defaultInviteTemplate.body, vars),
    };
  };

  const memberWorkloadMap = useMemo(() => {
    const stateMap = new Map(store.states.map((s) => [s.id, s]));
    const map = new Map<string, { open: number; completed: number; projects: number }>();
    for (const m of store.members) {
      const assigned = store.workItems.filter((w) => w.assigneeIds.includes(m.id));
      const completed = assigned.filter((w) => stateMap.get(w.stateId)?.group === 'completed').length;
      const open = assigned.filter((w) => {
        const g = stateMap.get(w.stateId)?.group;
        return g !== 'completed' && g !== 'cancelled';
      }).length;
      const projects = store.projects.filter(
        (p) => p.memberIds.includes(m.id) || p.leadId === m.id
      ).length;
      map.set(m.id, { open, completed, projects });
    }
    return map;
  }, [store.members, store.projects, store.states, store.workItems]);

  const filteredMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    const list = store.members.filter((m) => {
      if (roleFilter !== 'all' && m.role !== roleFilter) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q) ||
        m.title.toLowerCase().includes(q) ||
        m.role.toLowerCase().includes(q)
      );
    });
    const getRoleRank = (role: string) => {
      if (role === 'Admin') return 0;
      if (role === 'Member') return 1;
      if (role === 'Guest') return 2;
      return 3;
    };
    return [...list].sort((a, b) => {
      if (memberSort === 'workload') {
        const wDiff =
          (memberWorkloadMap.get(b.id)?.open ?? 0) - (memberWorkloadMap.get(a.id)?.open ?? 0);
        return wDiff !== 0 ? wDiff : a.name.localeCompare(b.name);
      }
      if (memberSort === 'role') {
        const diff = getRoleRank(a.role) - getRoleRank(b.role);
        if (diff !== 0) return diff;
        const nameDiff = a.role.localeCompare(b.role);
        return nameDiff !== 0 ? nameDiff : a.name.localeCompare(b.name);
      }
      if (memberSort === 'email') return a.email.localeCompare(b.email);
      return a.name.localeCompare(b.name);
    });
  }, [store.members, memberSearch, roleFilter, memberSort, memberWorkloadMap]);

  const filteredInvitations = useMemo(() => {
    const q = inviteSearch.trim().toLowerCase();
    return invitations.filter((i) => {
      if (inviteFilter !== 'all' && i.status !== inviteFilter) return false;
      if (!q) return true;
      return (
        i.email.toLowerCase().includes(q) ||
        i.role.toLowerCase().includes(q) ||
        (i.title || '').toLowerCase().includes(q)
      );
    });
  }, [invitations, inviteFilter, inviteSearch]);

  const allMembersSelected =
    filteredMembers.length > 0 && filteredMembers.every((m) => selectedMemberIds.has(m.id));
  const selectedMembersList = useMemo(
    () => store.members.filter((m) => selectedMemberIds.has(m.id)),
    [store.members, selectedMemberIds]
  );

  const toggleMemberSelectAll = () => {
    if (allMembersSelected) setSelectedMemberIds(new Set());
    else setSelectedMemberIds(new Set(filteredMembers.map((m) => m.id)));
  };

  const toggleMemberSelect = (id: string) => {
    setSelectedMemberIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const exportMembersCsv = () => {
    const rows = (selectedMembersList.length > 0 ? selectedMembersList : filteredMembers).map((m) => {
      const wl = memberWorkloadMap.get(m.id) ?? { open: 0, completed: 0, projects: 0 };
      return [m.name, m.email, m.role, m.title || '', String(wl.projects), String(wl.open), String(wl.completed)];
    });
    const csv = [
      ['Name', 'Email', 'Role', 'Title', 'Projects', 'Open Items', 'Completed Items'],
      ...rows,
    ]
      .map((line) => line.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${store.workspace.slug || 'workspace'}-members.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify(`Exported ${rows.length} member${rows.length === 1 ? '' : 's'} to CSV.`);
  };

  const applyBulkRole = () => {
    let changed = 0;
    let skippedLastAdmin = false;
    let remainingAdmins = adminCount;
    for (const m of selectedMembersList) {
      if (m.role === bulkRoleTarget) continue;
      if (m.role === 'Admin' && bulkRoleTarget !== 'Admin' && remainingAdmins <= 1) {
        skippedLastAdmin = true;
        continue;
      }
      if (m.role === 'Admin' && bulkRoleTarget !== 'Admin') remainingAdmins -= 1;
      if (m.role !== 'Admin' && bulkRoleTarget === 'Admin') remainingAdmins += 1;
      onUpdateMember(m.id, { role: bulkRoleTarget });
      changed += 1;
    }
    setSelectedMemberIds(new Set());
    if (skippedLastAdmin) {
      onNotify(`Updated ${changed} member${changed === 1 ? '' : 's'}. Kept at least one Admin.`);
    } else if (changed > 0) {
      onNotify(`Updated ${changed} member${changed === 1 ? '' : 's'} to ${bulkRoleTarget}.`);
    }
  };

  const duplicateCustomRole = (role: CustomRole) => {
    let candidate = `${role.name} Copy`;
    let n = 2;
    while (allRoles.some((r) => r.toLowerCase() === candidate.toLowerCase())) {
      candidate = `${role.name} Copy ${n}`;
      n += 1;
    }
    const clone: CustomRole = {
      id: makeRoleId(),
      name: candidate,
      description: role.description,
      permissions: { ...role.permissions },
    };
    onUpdateWorkspace({ customRoles: [...customRoles, clone] });
    onNotify(`Duplicated role as "${candidate}".`);
  };

  const openInviteDialog = () => {
    const initialRole: MemberRole = 'Member';
    const preview = buildInvitePreview('', initialRole, '');
    setInviteBulkMode(false);
    setInviteEmail('');
    setInviteBulkEmails('');
    setInviteRole(initialRole);
    setInviteTitle('');
    setInviteSendEmail(Boolean(emailStatus?.configured && (store.workspace.autoSendInviteEmail ?? true)));
    setInviteShowEmailEditor(false);
    setInviteEmailSubject(preview.subject);
    setInviteEmailMessage(preview.message);
    setInviteEmailCustomized(false);
    setInviteShowNewRole(false);
    setInlineRoleName('');
    setInlineRoleDesc('');
    setInlineRoleError('');
    setInviteError('');
    setInviteOpen(true);
  };

  const handleCreateInlineRole = () => {
    const clean = inlineRoleName.trim();
    if (!clean) {
      setInlineRoleError('Role name is required.');
      return;
    }
    if (allRoles.some((r) => r.toLowerCase() === clean.toLowerCase())) {
      setInlineRoleError('A role with this name already exists.');
      return;
    }
    const created: CustomRole = {
      id: makeRoleId(),
      name: clean,
      description: inlineRoleDesc.trim() || `Custom role for ${clean} teammates.`,
      permissions: { ...EMPTY_PERMISSIONS },
    };
    onUpdateWorkspace({ customRoles: [...customRoles, created] });
    setInviteRole(clean);
    if (!inviteEmailCustomized) {
      const next = buildInvitePreview(inviteEmail, clean, inviteTitle);
      setInviteEmailSubject(next.subject);
      setInviteEmailMessage(next.message);
    }
    setInlineRoleName('');
    setInlineRoleDesc('');
    setInlineRoleError('');
    setInviteShowNewRole(false);
    onNotify(`Created custom role "${clean}".`);
  };

  const handleInviteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const shouldSend = inviteSendEmail && Boolean(emailStatus?.configured);

    if (inviteBulkMode) {
      const tokens = Array.from(
        new Set(
          inviteBulkEmails
            .split(/[\n,;]+/)
            .map((v) => v.trim().toLowerCase())
            .filter(Boolean)
        )
      );
      if (tokens.length === 0) {
        setInviteError('Paste at least one email address.');
        return;
      }
      const invalid = tokens.find((email) => !isValidEmail(email));
      if (invalid) {
        setInviteError(`"${invalid}" is not a valid email address.`);
        return;
      }
      const existingMemberSet = new Set(store.members.map((m) => m.email.toLowerCase()));
      const pendingInviteSet = new Set(
        invitations.filter((i) => i.status === 'pending').map((i) => i.email.toLowerCase())
      );
      const fresh = tokens.filter((email) => !existingMemberSet.has(email) && !pendingInviteSet.has(email));
      if (fresh.length === 0) {
        setInviteError('All entered emails already belong to members or pending invites.');
        return;
      }
      for (const email of fresh) {
        onInviteMember({
          email,
          role: inviteRole,
          title: inviteTitle.trim(),
          sendEmail: shouldSend,
          customSubject: inviteEmailCustomized ? inviteEmailSubject.trim() : undefined,
          customMessage: inviteEmailCustomized ? inviteEmailMessage.trim() : undefined,
        });
      }
      if (fresh.length < tokens.length) {
        onNotify(`Invited ${fresh.length} teammate${fresh.length === 1 ? '' : 's'} (skipped ${tokens.length - fresh.length} duplicates).`);
      }
      setInviteOpen(false);
      return;
    }

    const normalized = inviteEmail.trim().toLowerCase();
    if (!normalized) {
      setInviteError('Email address is required.');
      return;
    }
    if (!isValidEmail(normalized)) {
      setInviteError('Enter a valid email address.');
      return;
    }
    if (store.members.some((m) => m.email.toLowerCase() === normalized)) {
      setInviteError('A member with this email already belongs to the workspace.');
      return;
    }
    if (invitations.some((i) => i.status === 'pending' && i.email.toLowerCase() === normalized)) {
      setInviteError('A pending invitation already exists for this email.');
      return;
    }
    onInviteMember({
      email: normalized,
      role: inviteRole,
      title: inviteTitle.trim(),
      sendEmail: shouldSend,
      customSubject: inviteEmailCustomized ? inviteEmailSubject.trim() : undefined,
      customMessage: inviteEmailCustomized ? inviteEmailMessage.trim() : undefined,
    });
    setInviteOpen(false);
  };

  const handleQuickEmail = (email: string) => {
    if (mode === 'team' && onOpenEmail) {
      onOpenEmail(email);
      return;
    }
    setComposeInitialTo(email);
    setTab('email');
  };

  const openResendInviteDialog = (inv: Invitation) => {
    const vars = {
      workspace: store.workspace.name,
      email: inv.email,
      role: inv.role,
      title: inv.title || inv.role,
      loginUrl: window.location.origin,
      senderName: store.workspace.emailSenderName || store.workspace.name,
    };
    setResendInviteTarget(inv);
    setResendSubject(renderEmailTemplate(defaultInviteTemplate.subject, vars));
    setResendMessage(renderEmailTemplate(defaultInviteTemplate.body, vars));
    setResendError('');
  };

  const handleResendInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resendInviteTarget) return;
    if (!emailStatus?.configured) {
      setResendError('RESEND_API_KEY is not configured on the server.');
      return;
    }
    if (!resendSubject.trim() || !resendMessage.trim()) {
      setResendError('Both subject and message are required.');
      return;
    }
    setResendError('');
    setResendingInviteId(resendInviteTarget.id);
    const result = await onSendEmail({
      to: [resendInviteTarget.email],
      subject: resendSubject.trim(),
      message: resendMessage.trim(),
      replyTo: store.workspace.emailReplyTo || currentUserEmail || undefined,
      fromName: store.workspace.emailSenderName || store.workspace.name,
      kind: 'invite',
    });
    setResendingInviteId(null);
    if (!result.ok) {
      setResendError(result.error || 'Could not send invitation email.');
      return;
    }
    const targetEmail = resendInviteTarget.email;
    setResendInviteTarget(null);
    onNotify(`Invitation email sent to ${targetEmail}.`);
  };

  const openCreateRoleDialog = () => {
    setEditingCustomRole(null);
    setRoleNameDraft('');
    setRoleDescDraft('');
    setRolePermsDraft({ ...EMPTY_PERMISSIONS });
    setRoleFormError('');
    setRoleDialogOpen(true);
  };

  const openEditRoleDialog = (role: CustomRole) => {
    setEditingCustomRole(role);
    setRoleNameDraft(role.name);
    setRoleDescDraft(role.description);
    setRolePermsDraft({ ...role.permissions });
    setRoleFormError('');
    setRoleDialogOpen(true);
  };

  const handleSaveRoleDialog = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = roleNameDraft.trim();
    if (!clean) {
      setRoleFormError('Role name is required.');
      return;
    }
    if (BUILTIN_ROLES.some((b) => b.toLowerCase() === clean.toLowerCase())) {
      setRoleFormError('That name is reserved for a built-in role.');
      return;
    }
    const conflict = customRoles.find(
      (r) => r.name.toLowerCase() === clean.toLowerCase() && r.id !== editingCustomRole?.id
    );
    if (conflict) {
      setRoleFormError('A custom role with this name already exists.');
      return;
    }

    if (editingCustomRole) {
      const oldName = editingCustomRole.name;
      const nextRoles = customRoles.map((r) =>
        r.id === editingCustomRole.id
          ? {
              ...r,
              name: clean,
              description: roleDescDraft.trim() || `Custom role for ${clean} teammates.`,
              permissions: { ...rolePermsDraft },
            }
          : r
      );
      onUpdateWorkspace({ customRoles: nextRoles });
      if (oldName !== clean) {
        store.members
          .filter((m) => m.role === oldName)
          .forEach((m) => onUpdateMember(m.id, { role: clean }));
      }
      onNotify(`Updated role "${clean}".`);
    } else {
      const created: CustomRole = {
        id: makeRoleId(),
        name: clean,
        description: roleDescDraft.trim() || `Custom role for ${clean} teammates.`,
        permissions: { ...rolePermsDraft },
      };
      onUpdateWorkspace({ customRoles: [...customRoles, created] });
      onNotify(`Created role "${clean}".`);
    }
    setRoleDialogOpen(false);
  };

  const handleDeleteCustomRole = (role: CustomRole) => {
    const nextRoles = customRoles.filter((r) => r.id !== role.id);
    onUpdateWorkspace({ customRoles: nextRoles });
    store.members
      .filter((m) => m.role === role.name)
      .forEach((m) => onUpdateMember(m.id, { role: 'Member' }));
    if (roleFilter === role.name) setRoleFilter('all');
    onNotify(`Deleted role "${role.name}". Affected members moved to Member.`);
  };

  const openEditMember = (member: Member) => {
    setEditingMember(member);
    setEditName(member.name);
    setEditTitle(member.title);
    setEditRole(member.role);
    setEditError('');
  };

  const handleEditMemberSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMember) return;
    if (!editName.trim()) {
      setEditError('Display name is required.');
      return;
    }
    if (editingMember.role === 'Admin' && editRole !== 'Admin' && adminCount <= 1) {
      setEditError('Cannot demote the last workspace Admin.');
      return;
    }
    onUpdateMember(editingMember.id, {
      name: editName.trim(),
      title: editTitle.trim() || editRole,
      role: editRole,
    });
    setEditingMember(null);
  };

  const handleCopyInviteLink = async (inv: Invitation) => {
    const link = `${window.location.origin}/invite/${inv.id}?workspace=${encodeURIComponent(
      store.workspace.slug
    )}`;
    try {
      await navigator.clipboard.writeText(link);
      onNotify('Invite link copied to clipboard.');
    } catch {
      onNotify(`Invite reference: ${inv.id}`);
    }
  };

  const canRemoveMember = (m: Member): { allowed: boolean; reason?: string } => {
    if (store.members.length <= 1) {
      return { allowed: false, reason: 'Cannot remove the only member.' };
    }
    if (m.id === store.workspace.currentUserId) {
      return { allowed: false, reason: 'You cannot remove your own active account.' };
    }
    if (m.role === 'Admin' && adminCount <= 1) {
      return { allowed: false, reason: 'At least one Admin is required.' };
    }
    return { allowed: true };
  };

  const nameDirty = nameDraft.trim() !== store.workspace.name;
  const slugDirty = sanitizeSlug(slugDraft) !== store.workspace.slug;

  const groupedPermissions = useMemo(() => {
    const map = new Map<string, typeof PERMISSION_MATRIX>();
    for (const row of PERMISSION_MATRIX) {
      const list = map.get(row.category) ?? [];
      list.push(row);
      map.set(row.category, list);
    }
    return Array.from(map.entries());
  }, []);

  const headerMeta =
    mode === 'team'
      ? {
          title: 'Team',
          description: 'Manage workspace members, pending invitations, and role permissions.',
          showInvite: true,
        }
      : mode === 'email'
        ? {
            title: 'Email',
            description: 'Write and send custom emails to teammates and review sent messages.',
            showInvite: false,
          }
        : mode === 'settings'
          ? {
              title: 'Settings',
              description: 'Essential workspace details, session, and backups.',
              showInvite: false,
            }
          : {
              title: 'Team & Settings',
              description: 'Manage workspace members, invitations, role permissions, and configuration.',
              showInvite: true,
            };

  const tabItems: Array<{ key: WorkspaceTab; label: string; count?: number }> =
    mode === 'team'
      ? [
          { key: 'members', label: 'Members', count: store.members.length },
          { key: 'invitations', label: 'Invitations', count: pendingInvitations.length },
          { key: 'roles', label: 'Roles' },
        ]
      : mode === 'settings'
        ? [
            { key: 'general', label: 'General' },
            { key: 'data', label: 'Data' },
          ]
        : mode === 'email'
          ? []
          : [
              { key: 'overview', label: 'Overview' },
              { key: 'members', label: 'Members', count: store.members.length },
              { key: 'invitations', label: 'Invitations', count: pendingInvitations.length },
              { key: 'email', label: 'Email' },
              { key: 'roles', label: 'Roles' },
              { key: 'general', label: 'General' },
              { key: 'data', label: 'Data' },
            ];

  return (
    <div className="mx-auto w-full max-w-[1040px] px-4 py-6 sm:px-8 sm:py-8 animate-fade-in">
      <PageHeader
        title={headerMeta.title}
        description={headerMeta.description}
        actions={
          headerMeta.showInvite ? (
            <Button
              variant="primary"
              size="sm"
              leftIcon={<UserPlus className="h-3.5 w-3.5" />}
              onClick={openInviteDialog}
            >
              Invite member
            </Button>
          ) : undefined
        }
      />

      {tabItems.length > 0 && (
        <Tabs<WorkspaceTab>
          ariaLabel={`${headerMeta.title} sections`}
          value={tab}
          onChange={setTab}
          className="mt-4"
          items={tabItems}
        />
      )}

      <div className="mt-6 space-y-6">
        {/* OVERVIEW TAB */}
        {tab === 'overview' && (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {[
                { label: 'Active Members', value: store.members.length, hint: `${adminCount} Admin` },
                {
                  label: 'Pending Invites',
                  value: pendingInvitations.length,
                  hint: `${invitations.length} total recorded`,
                },
                { label: 'Projects', value: store.projects.length, hint: 'Workspace spaces' },
                { label: 'Work Items', value: store.workItems.length, hint: 'Across all projects' },
              ].map((stat) => (
                <Card key={stat.label} className="p-4">
                  <div className="text-[12px] text-[var(--fg-secondary)]">{stat.label}</div>
                  <div className="mt-2 font-mono text-[24px] font-semibold leading-none tracking-tight text-[var(--fg-primary)] tabular-nums">
                    {stat.value}
                  </div>
                  <div className="mt-1.5 text-[11px] text-[var(--fg-muted)]">{stat.hint}</div>
                </Card>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <Card className="lg:col-span-2 overflow-hidden">
                <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3.5">
                  <div>
                    <h2 className="font-display text-[14px] font-semibold text-[var(--fg-primary)]">
                      Team directory
                    </h2>
                    <p className="text-[12px] text-[var(--fg-muted)]">
                      Current workspace members and assigned roles.
                    </p>
                  </div>
                  <Button variant="secondary" size="xs" onClick={() => setTab('members')}>
                    Manage
                  </Button>
                </div>
                <div className="divide-y divide-[var(--border)]">
                  {store.members.slice(0, 5).map((m) => (
                    <div
                      key={m.id}
                      className="flex items-center justify-between gap-3 px-5 py-3 transition-colors hover:bg-[var(--bg-hover)]"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <MemberAvatar member={m} size="sm" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-[13px] font-medium text-[var(--fg-primary)]">
                              {m.name}
                            </span>
                            {m.id === store.workspace.currentUserId && (
                              <span className="text-[11px] text-[var(--fg-muted)]">(You)</span>
                            )}
                          </div>
                          <div className="truncate text-[12px] text-[var(--fg-muted)]">
                            {m.email}
                          </div>
                        </div>
                      </div>
                      <span className="shrink-0 font-mono text-[11px] font-medium text-[var(--fg-secondary)]">
                        {m.role}
                      </span>
                    </div>
                  ))}
                </div>
              </Card>

              <Card className="flex flex-col justify-between p-5">
                <div className="space-y-4">
                  <div>
                    <h2 className="font-display text-[14px] font-semibold text-[var(--fg-primary)]">
                      Workspace details
                    </h2>
                    <p className="mt-0.5 text-[12px] text-[var(--fg-muted)]">
                      Quick reference for this administration panel.
                    </p>
                  </div>

                  <dl className="space-y-2.5 border-t border-[var(--border)] pt-3.5 text-[12px]">
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-[var(--fg-muted)]">Name</dt>
                      <dd className="truncate font-medium text-[var(--fg-primary)]">
                        {store.workspace.name}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-[var(--fg-muted)]">Slug</dt>
                      <dd className="truncate font-mono text-[var(--fg-primary)]">
                        {store.workspace.slug}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-[var(--fg-muted)]">Theme</dt>
                      <dd className="capitalize text-[var(--fg-primary)]">
                        {store.workspace.theme}
                      </dd>
                    </div>
                  </dl>
                </div>

                <div className="mt-5 flex flex-col gap-2 border-t border-[var(--border)] pt-4">
                  <Button variant="secondary" size="sm" fullWidth onClick={() => setTab('roles')}>
                    Review role permissions
                  </Button>
                  <Button variant="ghost" size="sm" fullWidth onClick={() => setTab('general')}>
                    Edit workspace settings
                  </Button>
                </div>
              </Card>
            </div>
          </>
        )}

        {/* MEMBERS TAB */}
        {tab === 'members' && (
          <div className="space-y-4">
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative flex-1 sm:max-w-xs">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--fg-muted)]" />
                <input
                  type="text"
                  value={memberSearch}
                  onChange={(e) => setMemberSearch(e.target.value)}
                  placeholder="Search by name, email, or title..."
                  aria-label="Search members"
                  className="h-8 w-full rounded-md border border-[var(--border)] bg-[var(--bg-surface)] pl-8 pr-3 text-[12px] text-[var(--fg-primary)] placeholder:text-[var(--fg-placeholder)] transition-colors hover:border-[var(--border-strong)] focus:border-[var(--border-focus)] focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="w-36">
                  <Select
                    aria-label="Filter members by role"
                    selectSize="sm"
                    value={roleFilter}
                    onChange={(e) => setRoleFilter(e.target.value as 'all' | MemberRole)}
                  >
                    <option value="all">All roles</option>
                    {allRoles.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="w-40">
                  <Select
                    aria-label="Sort members"
                    selectSize="sm"
                    value={memberSort}
                    onChange={(e) =>
                      setMemberSort(e.target.value as 'name' | 'role' | 'email' | 'workload')
                    }
                  >
                    <option value="name">Sort: Name</option>
                    <option value="role">Sort: Role</option>
                    <option value="workload">Sort: Workload</option>
                    <option value="email">Sort: Email</option>
                  </Select>
                </div>

                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Download className="h-3.5 w-3.5" />}
                  onClick={exportMembersCsv}
                >
                  Export CSV
                </Button>
              </div>
            </div>

            {selectedMembersList.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-3.5 py-2 text-[12px]">
                <div className="flex items-center gap-2">
                  <span className="font-mono font-medium text-[var(--fg-primary)] tabular-nums">
                    {selectedMembersList.length} selected
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedMemberIds(new Set())}
                    className="text-[var(--fg-muted)] hover:text-[var(--fg-primary)]"
                  >
                    Clear
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1.5">
                    <div className="w-32">
                      <Select
                        aria-label="Bulk role"
                        selectSize="sm"
                        value={bulkRoleTarget}
                        onChange={(e) => setBulkRoleTarget(e.target.value as MemberRole)}
                      >
                        {allRoles.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <Button variant="secondary" size="xs" onClick={applyBulkRole}>
                      Set role
                    </Button>
                  </div>
                  <Button
                    variant="primary"
                    size="xs"
                    leftIcon={<Mail className="h-3.5 w-3.5" />}
                    onClick={() => {
                      const emails = selectedMembersList.slice(0, 10).map((m) => m.email).join(', ');
                      handleQuickEmail(emails);
                      setSelectedMemberIds(new Set());
                    }}
                  >
                    Email selected
                  </Button>
                </div>
              </div>
            )}

            {filteredMembers.length === 0 ? (
              <EmptyState
                icon={Users}
                title="No members match your search"
                description="Adjust the search query or role filter, or invite a new team member."
                action={
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setMemberSearch('');
                      setRoleFilter('all');
                    }}
                  >
                    Clear filters
                  </Button>
                }
              />
            ) : (
              <Card className="overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[760px] border-collapse text-left text-[13px]">
                    <thead className="border-b border-[var(--border)] bg-[var(--bg-subtle)] text-[11px] font-medium text-[var(--fg-muted)]">
                      <tr>
                        <th className="w-10 pl-4 pr-1 py-2.5">
                          <button
                            type="button"
                            onClick={toggleMemberSelectAll}
                            aria-label={allMembersSelected ? 'Deselect all members' : 'Select all members'}
                            className="flex h-5 w-5 items-center justify-center rounded text-[var(--fg-muted)] hover:text-[var(--fg-primary)]"
                          >
                            {allMembersSelected ? (
                              <CheckSquare className="h-3.5 w-3.5 text-[var(--fg-primary)]" />
                            ) : (
                              <Square className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </th>
                        <th className="px-4 py-2.5">Member</th>
                        <th className="px-4 py-2.5">Title</th>
                        <th className="w-28 px-4 py-2.5 text-right">Workload</th>
                        <th className="w-36 px-4 py-2.5">Role</th>
                        <th className="w-24 px-4 py-2.5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]">
                      {filteredMembers.map((m) => {
                        const removeCheck = canRemoveMember(m);
                        const isLastAdmin = m.role === 'Admin' && adminCount <= 1;
                        const isChecked = selectedMemberIds.has(m.id);
                        const wl = memberWorkloadMap.get(m.id) ?? { open: 0, completed: 0, projects: 0 };
                        return (
                          <tr
                            key={m.id}
                            className={`transition-colors ${
                              isChecked ? 'bg-[var(--bg-subtle)]' : 'hover:bg-[var(--bg-hover)]'
                            }`}
                          >
                            <td className="pl-4 pr-1 py-3">
                              <button
                                type="button"
                                onClick={() => toggleMemberSelect(m.id)}
                                aria-label={isChecked ? `Deselect ${m.name}` : `Select ${m.name}`}
                                className="flex h-5 w-5 items-center justify-center rounded text-[var(--fg-muted)] hover:text-[var(--fg-primary)]"
                              >
                                {isChecked ? (
                                  <CheckSquare className="h-3.5 w-3.5 text-[var(--fg-primary)]" />
                                ) : (
                                  <Square className="h-3.5 w-3.5" />
                                )}
                              </button>
                            </td>
                            <td className="px-4 py-3">
                              <button
                                type="button"
                                onClick={() => setInspectingMember(m)}
                                className="flex items-center gap-3 text-left"
                              >
                                <MemberAvatar member={m} size="sm" />
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5 font-medium text-[var(--fg-primary)] hover:underline">
                                    <span className="truncate">{m.name}</span>
                                    {m.id === store.workspace.currentUserId && (
                                      <span className="text-[11px] font-normal text-[var(--fg-muted)]">
                                        (You)
                                      </span>
                                    )}
                                  </div>
                                  <div className="truncate text-[12px] text-[var(--fg-muted)]">
                                    {m.email}
                                  </div>
                                </div>
                              </button>
                            </td>
                            <td className="px-4 py-3 text-[12px] text-[var(--fg-secondary)]">
                              {m.title || '—'}
                            </td>
                            <td className="px-4 py-3 text-right font-mono text-[11.5px] text-[var(--fg-secondary)] tabular-nums">
                              <span>{wl.open} open</span>
                              <span className="mx-1 text-[var(--fg-muted)]">·</span>
                              <span className="text-[var(--fg-muted)]">{wl.projects}p</span>
                            </td>
                            <td className="px-4 py-3">
                              <Select
                                aria-label={`Role for ${m.name}`}
                                selectSize="sm"
                                value={m.role}
                                disabled={isLastAdmin}
                                title={
                                  isLastAdmin
                                    ? 'At least one Admin must remain in the workspace.'
                                    : undefined
                                }
                                onChange={(e) =>
                                  onUpdateMember(m.id, { role: e.target.value as MemberRole })
                                }
                              >
                                {allRoles.map((r) => (
                                  <option key={r} value={r}>
                                    {r}
                                  </option>
                                ))}
                              </Select>
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex items-center justify-end gap-1">
                                <IconButton
                                  label={`Email ${m.name}`}
                                  size="sm"
                                  onClick={() => handleQuickEmail(m.email)}
                                >
                                  <Mail className="h-3.5 w-3.5" />
                                </IconButton>
                                <IconButton
                                  label={`Edit ${m.name}`}
                                  size="sm"
                                  onClick={() => openEditMember(m)}
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </IconButton>
                                <IconButton
                                  label={
                                    removeCheck.allowed
                                      ? `Remove ${m.name}`
                                      : removeCheck.reason ?? `Cannot remove ${m.name}`
                                  }
                                  title={removeCheck.reason}
                                  size="sm"
                                  disabled={!removeCheck.allowed}
                                  onClick={() => setRemovingMember(m)}
                                  className="hover:text-[var(--danger)]"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </IconButton>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </Card>
            )}
          </div>
        )}

        {/* INVITATIONS TAB */}
        {tab === 'invitations' && (
          <div className="space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-2">
                <SegmentedControl<'all' | Invitation['status']>
                  ariaLabel="Filter invitations by status"
                  value={inviteFilter}
                  onChange={setInviteFilter}
                  items={[
                    { key: 'all', label: 'All' },
                    { key: 'pending', label: 'Pending' },
                    { key: 'accepted', label: 'Accepted' },
                    { key: 'revoked', label: 'Revoked' },
                  ]}
                />
                <div className="relative w-52">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--fg-muted)]" />
                  <input
                    type="text"
                    value={inviteSearch}
                    onChange={(e) => setInviteSearch(e.target.value)}
                    placeholder="Search invitations..."
                    aria-label="Search invitations"
                    className="h-8 w-full rounded-md border border-[var(--border)] bg-[var(--bg-surface)] pl-8 pr-7 text-[12px] text-[var(--fg-primary)] placeholder:text-[var(--fg-placeholder)] focus:border-[var(--border-focus)] focus:outline-none"
                  />
                  {inviteSearch && (
                    <button
                      type="button"
                      onClick={() => setInviteSearch('')}
                      aria-label="Clear invitation search"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--fg-muted)] hover:text-[var(--fg-primary)]"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>

              <Button variant="secondary" size="sm" onClick={openInviteDialog}>
                New invitation
              </Button>
            </div>

            <p className="text-[12px] text-[var(--fg-muted)]">
              {emailStatus?.configured
                ? `Invited emails are automatically authorized to sign in with Email OTP. Direct invite emails send via Resend (${emailStatus.fromEmail}).`
                : 'Invited emails are authorized to sign in once added. Configure RESEND_API_KEY on the server to send invitation emails directly.'}
            </p>

            {filteredInvitations.length === 0 ? (
              <EmptyState
                icon={Mail}
                title={
                  inviteFilter === 'all'
                    ? 'No invitations recorded yet'
                    : `No ${inviteFilter} invitations`
                }
                description="Invite a teammate by email to assign their role and track onboarding."
                action={
                  <Button variant="primary" size="sm" onClick={openInviteDialog}>
                    Invite member
                  </Button>
                }
              />
            ) : (
              <Card className="overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[680px] border-collapse text-left text-[13px]">
                    <thead className="border-b border-[var(--border)] bg-[var(--bg-subtle)] text-[11px] font-medium text-[var(--fg-muted)]">
                      <tr>
                        <th className="px-4 py-2.5">Email</th>
                        <th className="px-4 py-2.5">Role</th>
                        <th className="px-4 py-2.5">Invited by</th>
                        <th className="px-4 py-2.5">Date</th>
                        <th className="px-4 py-2.5">Status</th>
                        <th className="px-4 py-2.5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]">
                      {filteredInvitations.map((inv) => {
                        const inviter = memberMap.get(inv.invitedById);
                        return (
                          <tr
                            key={inv.id}
                            className="transition-colors hover:bg-[var(--bg-hover)]"
                          >
                            <td className="px-4 py-3">
                              <div className="font-medium text-[var(--fg-primary)]">
                                {inv.email}
                              </div>
                              {inv.title && (
                                <div className="text-[12px] text-[var(--fg-muted)]">
                                  {inv.title}
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-3 font-mono text-[12px] text-[var(--fg-secondary)]">
                              {inv.role}
                            </td>
                            <td className="px-4 py-3 text-[12px] text-[var(--fg-secondary)]">
                              {inviter?.name ?? 'Workspace Admin'}
                            </td>
                            <td className="px-4 py-3 font-mono text-[11px] text-[var(--fg-muted)] tabular-nums">
                              {formatShortTimestamp(inv.createdAt)}
                            </td>
                            <td className="px-4 py-3">
                              <span
                                className={`text-[12px] font-medium capitalize ${
                                  inv.status === 'pending'
                                    ? 'text-[var(--fg-primary)]'
                                    : inv.status === 'accepted'
                                    ? 'text-[var(--fg-secondary)]'
                                    : 'text-[var(--fg-muted)]'
                                }`}
                              >
                                {inv.status}
                              </span>
                            </td>
                            <td className="px-4 py-3">
                              {inv.status === 'pending' ? (
                                <div className="flex items-center justify-end gap-1.5">
                                  <IconButton
                                    label={`Customize and send invitation email to ${inv.email}`}
                                    size="sm"
                                    disabled={!emailStatus?.configured || resendingInviteId === inv.id}
                                    onClick={() => openResendInviteDialog(inv)}
                                  >
                                    <Send className="h-3.5 w-3.5" />
                                  </IconButton>
                                  <IconButton
                                    label={`Copy invite link for ${inv.email}`}
                                    size="sm"
                                    onClick={() => handleCopyInviteLink(inv)}
                                  >
                                    <Copy className="h-3.5 w-3.5" />
                                  </IconButton>
                                  <Button
                                    variant="secondary"
                                    size="xs"
                                    onClick={() => onAcceptInvitation(inv.id)}
                                  >
                                    Accept &amp; add
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="xs"
                                    onClick={() => setRevokingInvite(inv)}
                                    className="text-[var(--danger)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                                  >
                                    Revoke
                                  </Button>
                                </div>
                              ) : (
                                <span className="block text-right text-[11px] text-[var(--fg-muted)]">
                                  —
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </Card>
            )}
          </div>
        )}

        {/* EMAIL TAB */}
        {tab === 'email' && (
          <EmailSettingsTab
            store={store}
            emailStatus={emailStatus}
            loadingStatus={loadingEmailStatus}
            canFetchRemote={canFetchRemoteEmail}
            currentUserEmail={currentUserEmail}
            initialTo={composeInitialTo}
            embedded
            onClearInitialTo={() => {
              setComposeInitialTo('');
              onClearInitialEmailTo?.();
            }}
            onUpdateWorkspace={onUpdateWorkspace}
            onSendEmail={onSendEmail}
            onDeleteEmailLog={onDeleteEmailLog}
            onNotify={onNotify}
          />
        )}

        {/* ROLES TAB */}
        {tab === 'roles' && (
          <div className="space-y-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2 text-[12px] text-[var(--fg-secondary)]">
                <Shield className="h-4 w-4 text-[var(--fg-muted)]" />
                <span>
                  {BUILTIN_ROLES.length} built-in roles · {customRoles.length}{' '}
                  {customRoles.length === 1 ? 'custom role' : 'custom roles'}
                </span>
              </div>
              <Button
                variant="primary"
                size="sm"
                leftIcon={<Plus className="h-3.5 w-3.5" />}
                onClick={openCreateRoleDialog}
              >
                Create role
              </Button>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {BUILTIN_ROLES.map((role) => {
                const count = store.members.filter((m) => m.role === role).length;
                return (
                  <Card key={role} className="p-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <ShieldCheck className="h-4 w-4 text-[var(--fg-primary)]" />
                        <h3 className="font-display text-[14px] font-semibold text-[var(--fg-primary)]">
                          {role}
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setRoleFilter(role);
                          setTab('members');
                        }}
                        className="font-mono text-[11px] text-[var(--fg-muted)] tabular-nums hover:text-[var(--fg-primary)] hover:underline"
                      >
                        {count} {count === 1 ? 'member' : 'members'}
                      </button>
                    </div>
                    <p className="mt-2 text-[12px] leading-relaxed text-[var(--fg-secondary)]">
                      {BUILTIN_ROLE_DESCRIPTIONS[role]}
                    </p>
                    <div className="mt-3 text-[11px] text-[var(--fg-muted)]">Built-in role</div>
                  </Card>
                );
              })}

              {customRoles.map((role) => {
                const count = store.members.filter((m) => m.role === role.name).length;
                const enabledPerms = Object.values(role.permissions).filter(Boolean).length;
                return (
                  <Card key={role.id} className="flex flex-col justify-between p-4">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <Shield className="h-4 w-4 shrink-0 text-[var(--fg-secondary)]" />
                          <h3 className="truncate font-display text-[14px] font-semibold text-[var(--fg-primary)]">
                            {role.name}
                          </h3>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setRoleFilter(role.name);
                            setTab('members');
                          }}
                          className="shrink-0 font-mono text-[11px] text-[var(--fg-muted)] tabular-nums hover:text-[var(--fg-primary)] hover:underline"
                        >
                          {count} {count === 1 ? 'member' : 'members'}
                        </button>
                      </div>
                      <p className="mt-2 text-[12px] leading-relaxed text-[var(--fg-secondary)]">
                        {role.description || 'Custom workspace role.'}
                      </p>
                    </div>
                    <div className="mt-3 flex items-center justify-between border-t border-[var(--border)] pt-2.5">
                      <span className="font-mono text-[11px] text-[var(--fg-muted)] tabular-nums">
                        {enabledPerms}/5 permissions
                      </span>
                      <div className="flex items-center gap-1">
                        <IconButton
                          label={`Duplicate role ${role.name}`}
                          size="sm"
                          onClick={() => duplicateCustomRole(role)}
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </IconButton>
                        <IconButton
                          label={`Edit role ${role.name}`}
                          size="sm"
                          onClick={() => openEditRoleDialog(role)}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </IconButton>
                        <IconButton
                          label={`Delete role ${role.name}`}
                          size="sm"
                          onClick={() => setDeletingCustomRole(role)}
                          className="hover:text-[var(--danger)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </IconButton>
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>

            <Card className="overflow-hidden">
              <div className="border-b border-[var(--border)] px-5 py-3.5">
                <h2 className="font-display text-[14px] font-semibold text-[var(--fg-primary)]">
                  Permission matrix
                </h2>
                <p className="text-[12px] text-[var(--fg-muted)]">
                  Baseline access rules enforced per built-in and custom role.
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[540px] border-collapse text-left text-[13px]">
                  <thead className="border-b border-[var(--border)] bg-[var(--bg-subtle)] text-[11px] font-medium text-[var(--fg-muted)]">
                    <tr>
                      <th className="px-5 py-2.5">Capability</th>
                      <th className="w-24 px-4 py-2.5 text-center">Admin</th>
                      <th className="w-24 px-4 py-2.5 text-center">Member</th>
                      <th className="w-24 px-4 py-2.5 text-center">Guest</th>
                      {customRoles.map((r) => (
                        <th key={r.id} className="w-28 px-4 py-2.5 text-center">
                          {r.name}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {groupedPermissions.map(([category, rows]) => (
                      <React.Fragment key={category}>
                        <tr className="bg-[var(--bg-subtle)]/50">
                          <td
                            colSpan={4 + customRoles.length}
                            className="px-5 py-1.5 text-[11.5px] font-medium text-[var(--fg-secondary)]"
                          >
                            {category}
                          </td>
                        </tr>
                        {rows.map((row) => (
                          <tr key={row.capability}>
                            <td className="px-5 py-2.5 text-[12px] text-[var(--fg-primary)]">
                              {row.capability}
                            </td>
                            {(['admin', 'member', 'guest'] as const).map((col) => (
                              <td key={col} className="px-4 py-2.5 text-center">
                                {row[col] ? (
                                  <Check
                                    aria-label="Allowed"
                                    className="mx-auto h-3.5 w-3.5 text-[var(--fg-primary)]"
                                  />
                                ) : (
                                  <Minus
                                    aria-label="Not allowed"
                                    className="mx-auto h-3.5 w-3.5 text-[var(--fg-muted)] opacity-50"
                                  />
                                )}
                              </td>
                            ))}
                            {customRoles.map((r) => (
                              <td key={r.id} className="px-4 py-2.5 text-center">
                                {r.permissions[row.permKey] ? (
                                  <Check
                                    aria-label="Allowed"
                                    className="mx-auto h-3.5 w-3.5 text-[var(--fg-primary)]"
                                  />
                                ) : (
                                  <Minus
                                    aria-label="Not allowed"
                                    className="mx-auto h-3.5 w-3.5 text-[var(--fg-muted)] opacity-50"
                                  />
                                )}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </React.Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>
        )}

        {/* GENERAL TAB */}
        {tab === 'general' && (
          <div className="space-y-4">
            <SettingCard
              title="Workspace"
              description="Identity and defaults used across projects and invite links."
              footerAction={
                <Button
                  variant="primary"
                  size="sm"
                  disabled={(!nameDirty && !slugDirty) || !nameDraft.trim() || !sanitizeSlug(slugDraft)}
                  onClick={() => {
                    const nextName = nameDraft.trim();
                    const cleanedSlug = sanitizeSlug(slugDraft);
                    if (!nextName) {
                      setNameError('Workspace name cannot be empty.');
                      return;
                    }
                    if (!cleanedSlug) {
                      setSlugError('Use letters, numbers, or hyphens only.');
                      return;
                    }
                    setNameError('');
                    setSlugError('');
                    setSlugDraft(cleanedSlug);
                    onUpdateWorkspace({ name: nextName, slug: cleanedSlug });
                  }}
                >
                  Save changes
                </Button>
              }
            >
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Name" htmlFor="ws-name" error={nameError}>
                  <Input
                    id="ws-name"
                    type="text"
                    maxLength={48}
                    hasError={!!nameError}
                    value={nameDraft}
                    onChange={(e) => {
                      setNameDraft(e.target.value);
                      if (nameError) setNameError('');
                    }}
                  />
                </Field>
                <Field label="URL slug" htmlFor="ws-slug" error={slugError}>
                  <Input
                    id="ws-slug"
                    type="text"
                    maxLength={40}
                    hasError={!!slugError}
                    value={slugDraft}
                    onChange={(e) => {
                      setSlugDraft(e.target.value);
                      if (slugError) setSlugError('');
                    }}
                    className="font-mono"
                  />
                </Field>
                <Field label="Default landing page" htmlFor="ws-default-section">
                  <Select
                    id="ws-default-section"
                    value={store.workspace.defaultSection ?? 'home'}
                    onChange={(e) => {
                      onUpdateWorkspace({
                        defaultSection: e.target.value as PlaneStoreState['workspace']['defaultSection'],
                      });
                      onNotify('Default landing page updated.');
                    }}
                  >
                    <option value="home">Overview</option>
                    <option value="your-work">Your Work</option>
                    <option value="projects">Projects</option>
                    <option value="team">Team</option>
                    <option value="email">Email</option>
                    <option value="settings">Settings</option>
                  </Select>
                </Field>
                <Field label="New project visibility" htmlFor="ws-default-network">
                  <Select
                    id="ws-default-network"
                    value={store.workspace.defaultProjectNetwork ?? 'private'}
                    onChange={(e) => {
                      onUpdateWorkspace({
                        defaultProjectNetwork: e.target.value as ProjectNetwork,
                      });
                      onNotify('Default project visibility updated.');
                    }}
                  >
                    <option value="private">Private</option>
                    <option value="public">Public</option>
                  </Select>
                </Field>
              </div>
            </SettingCard>

            <SettingCard
              title="Session"
              description="Current authenticated account."
              footerAction={
                onSignOut ? (
                  <Button variant="secondary" size="sm" onClick={onSignOut}>
                    Sign out
                  </Button>
                ) : undefined
              }
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
                <span className="text-[var(--fg-muted)]">Signed in as</span>
                <span className="font-mono text-[var(--fg-primary)]">
                  {currentUserEmail || '—'}
                </span>
              </div>
            </SettingCard>
          </div>
        )}

        {/* DATA TAB */}
        {tab === 'data' && (
          <div className="space-y-5">
            <SettingCard
              title="Export & import backup"
              description="Download your complete workspace as JSON or restore from a previous backup."
            >
              <div className="flex flex-wrap items-center gap-2.5">
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Download className="h-3.5 w-3.5" />}
                  onClick={() => {
                    const blob = new Blob([JSON.stringify(store, null, 2)], {
                      type: 'application/json',
                    });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `${store.workspace.slug || 'workspace'}-backup-${new Date()
                      .toISOString()
                      .slice(0, 10)}.json`;
                    a.click();
                    URL.revokeObjectURL(url);
                    onNotify('Workspace backup exported.');
                  }}
                >
                  Export JSON
                </Button>

                {onImportStore && (
                  <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--bg-surface)] px-3 text-[12px] font-medium text-[var(--fg-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]">
                    <Upload className="h-3.5 w-3.5" />
                    <span>Import JSON</span>
                    <input
                      type="file"
                      accept="application/json,.json"
                      className="sr-only"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        try {
                          const text = await file.text();
                          const parsed = JSON.parse(text) as PlaneStoreState;
                          if (
                            !parsed?.workspace ||
                            !Array.isArray(parsed.projects) ||
                            !Array.isArray(parsed.members) ||
                            !Array.isArray(parsed.workItems)
                          ) {
                            setImportError('Invalid workspace backup file.');
                            return;
                          }
                          setImportError('');
                          onImportStore(parsed);
                          onNotify('Workspace backup imported.');
                        } catch {
                          setImportError('Could not read JSON backup file.');
                        }
                      }}
                    />
                  </label>
                )}
              </div>
              <div
                role="alert"
                aria-live="polite"
                className="mt-2 min-h-[18px] text-[12px] leading-[18px] text-[var(--danger)]"
              >
                {importError || ''}
              </div>
            </SettingCard>

            <SettingCard
              title="Clear workspace data"
              description="Remove all projects, work items, cycles, modules, views, pages, invitations, and email logs. Your active admin account is kept."
              destructive
              footerHint="This action cannot be undone."
              footerAction={
                <Button variant="danger" size="sm" onClick={() => setResetOpen(true)}>
                  Clear data
                </Button>
              }
            >
              <p className="text-[12px] text-[var(--fg-secondary)]">
                Workspace records are persisted to your configured database and mirrored in browser storage.
              </p>
            </SettingCard>
          </div>
        )}
      </div>

      {/* Invite Member Dialog */}
      <Dialog
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        title="Invite member"
        description="Assign a built-in or custom role and optionally customize the invitation email before sending."
        size="lg"
        onSubmit={handleInviteSubmit}
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setInviteOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              type="submit"
              leftIcon={<UserPlus className="h-3.5 w-3.5" />}
            >
              Send invitation
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-[var(--fg-secondary)]">
              {inviteBulkMode ? 'Multiple email addresses' : 'Email address'}
            </span>
            <button
              type="button"
              onClick={() => {
                setInviteBulkMode((prev) => !prev);
                setInviteError('');
              }}
              className="text-[11.5px] font-medium text-[var(--fg-secondary)] underline underline-offset-2 hover:text-[var(--fg-primary)]"
            >
              {inviteBulkMode ? 'Single invite' : 'Bulk invite'}
            </button>
          </div>

          {inviteBulkMode ? (
            <Field
              label=""
              htmlFor="inv-bulk-emails"
              error={inviteError}
              hint="Paste one email per line, or separate with commas."
            >
              <Textarea
                id="inv-bulk-emails"
                autoFocus
                rows={4}
                hasError={!!inviteError}
                value={inviteBulkEmails}
                onChange={(e) => {
                  setInviteBulkEmails(e.target.value);
                  if (inviteError) setInviteError('');
                }}
                placeholder={'alex@company.com\njamie@company.com'}
              />
            </Field>
          ) : (
            <Field label="" htmlFor="inv-email" error={inviteError}>
              <Input
                id="inv-email"
                autoFocus
                type="email"
                hasError={!!inviteError}
                value={inviteEmail}
                onChange={(e) => {
                  const nextEmail = e.target.value;
                  setInviteEmail(nextEmail);
                  if (inviteError) setInviteError('');
                  if (!inviteEmailCustomized) {
                    const preview = buildInvitePreview(nextEmail, inviteRole, inviteTitle);
                    setInviteEmailSubject(preview.subject);
                    setInviteEmailMessage(preview.message);
                  }
                }}
                placeholder="teammate@company.com"
              />
            </Field>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label
                  htmlFor="inv-role"
                  className="text-[12px] font-medium text-[var(--fg-primary)]"
                >
                  Role
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setInviteShowNewRole((prev) => !prev);
                    setInlineRoleError('');
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--fg-secondary)] transition-colors hover:text-[var(--fg-primary)]"
                >
                  <Plus className="h-3 w-3" />
                  {inviteShowNewRole ? 'Close' : 'New role'}
                </button>
              </div>
              <Select
                id="inv-role"
                selectSize="sm"
                value={inviteRole}
                onChange={(e) => {
                  const nextRole = e.target.value as MemberRole;
                  setInviteRole(nextRole);
                  if (!inviteEmailCustomized) {
                    const preview = buildInvitePreview(inviteEmail, nextRole, inviteTitle);
                    setInviteEmailSubject(preview.subject);
                    setInviteEmailMessage(preview.message);
                  }
                }}
              >
                {allRoles.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </Select>
            </div>

            <Field label="Title" htmlFor="inv-title" hint="Optional">
              <Input
                id="inv-title"
                type="text"
                inputSize="sm"
                value={inviteTitle}
                onChange={(e) => {
                  const nextTitle = e.target.value;
                  setInviteTitle(nextTitle);
                  if (!inviteEmailCustomized) {
                    const preview = buildInvitePreview(inviteEmail, inviteRole, nextTitle);
                    setInviteEmailSubject(preview.subject);
                    setInviteEmailMessage(preview.message);
                  }
                }}
                placeholder="e.g. Engineer"
              />
            </Field>
          </div>

          {inviteShowNewRole && (
            <div className="rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] p-3.5 space-y-3">
              <div className="text-[12px] font-medium text-[var(--fg-primary)]">
                Create a custom role
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <Input
                  type="text"
                  inputSize="sm"
                  aria-label="New role name"
                  value={inlineRoleName}
                  onChange={(e) => {
                    setInlineRoleName(e.target.value);
                    if (inlineRoleError) setInlineRoleError('');
                  }}
                  placeholder="Role name (e.g. Tech Lead)"
                />
                <Input
                  type="text"
                  inputSize="sm"
                  aria-label="New role description"
                  value={inlineRoleDesc}
                  onChange={(e) => setInlineRoleDesc(e.target.value)}
                  placeholder="Short description (optional)"
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-[var(--danger)]">{inlineRoleError || ''}</span>
                <Button
                  type="button"
                  variant="secondary"
                  size="xs"
                  onClick={handleCreateInlineRole}
                >
                  Add &amp; select role
                </Button>
              </div>
            </div>
          )}

          <p className="text-[11px] leading-relaxed text-[var(--fg-muted)]">
            {roleDescriptionMap[inviteRole] || 'Custom workspace role.'}
          </p>

          <div className="border-t border-[var(--border)] pt-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="inv-send-email"
                className="flex cursor-pointer items-center gap-2 text-[12px] text-[var(--fg-primary)]"
              >
                <input
                  id="inv-send-email"
                  type="checkbox"
                  disabled={!emailStatus?.configured}
                  checked={Boolean(inviteSendEmail && emailStatus?.configured)}
                  onChange={(e) => setInviteSendEmail(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[var(--fg-primary)]"
                />
                <span>
                  {emailStatus?.configured
                    ? 'Send invitation email now via Resend'
                    : 'Email delivery unavailable (RESEND_API_KEY not set)'}
                </span>
              </label>

              <button
                type="button"
                onClick={() => setInviteShowEmailEditor((prev) => !prev)}
                className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[var(--fg-secondary)] transition-colors hover:text-[var(--fg-primary)]"
              >
                <Mail className="h-3 w-3" />
                {inviteShowEmailEditor ? 'Hide email editor' : 'Customize email'}
                {inviteShowEmailEditor ? (
                  <ChevronUp className="h-3 w-3" />
                ) : (
                  <ChevronDown className="h-3 w-3" />
                )}
              </button>
            </div>

            {inviteShowEmailEditor && (
              <div className="rounded-lg border border-[var(--border)] bg-[var(--bg-canvas)] p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-[var(--fg-muted)]">
                    {inviteEmailCustomized
                      ? 'Custom message active (won’t be overwritten when editing role/email).'
                      : `Pre-filled from "${defaultInviteTemplate.name}" template.`}
                  </span>
                  {inviteEmailCustomized && (
                    <button
                      type="button"
                      onClick={() => {
                        const preview = buildInvitePreview(inviteEmail, inviteRole, inviteTitle);
                        setInviteEmailSubject(preview.subject);
                        setInviteEmailMessage(preview.message);
                        setInviteEmailCustomized(false);
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Reset
                    </button>
                  )}
                </div>

                <Field label="Subject" htmlFor="inv-email-subject">
                  <Input
                    id="inv-email-subject"
                    type="text"
                    inputSize="sm"
                    maxLength={200}
                    value={inviteEmailSubject}
                    onChange={(e) => {
                      setInviteEmailSubject(e.target.value);
                      setInviteEmailCustomized(true);
                    }}
                  />
                </Field>

                <Field label="Message" htmlFor="inv-email-message">
                  <Textarea
                    id="inv-email-message"
                    rows={5}
                    maxLength={10000}
                    value={inviteEmailMessage}
                    onChange={(e) => {
                      setInviteEmailMessage(e.target.value);
                      setInviteEmailCustomized(true);
                    }}
                  />
                </Field>
              </div>
            )}
          </div>
        </div>
      </Dialog>

      {/* Customize & Resend Invitation Email Dialog */}
      <Dialog
        open={!!resendInviteTarget}
        onClose={() => setResendInviteTarget(null)}
        title="Customize & send invitation email"
        description={
          resendInviteTarget
            ? `Review or edit the email sent to ${resendInviteTarget.email} (${resendInviteTarget.role}).`
            : undefined
        }
        size="lg"
        onSubmit={handleResendInviteSubmit}
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setResendInviteTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              type="submit"
              leftIcon={<Send className="h-3.5 w-3.5" />}
              loading={Boolean(resendInviteTarget && resendingInviteId === resendInviteTarget.id)}
            >
              Send email
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="Subject" htmlFor="resend-subject" error={resendError}>
            <Input
              id="resend-subject"
              type="text"
              maxLength={200}
              value={resendSubject}
              onChange={(e) => {
                setResendSubject(e.target.value);
                if (resendError) setResendError('');
              }}
            />
          </Field>
          <Field label="Message" htmlFor="resend-message">
            <Textarea
              id="resend-message"
              rows={7}
              maxLength={10000}
              value={resendMessage}
              onChange={(e) => {
                setResendMessage(e.target.value);
                if (resendError) setResendError('');
              }}
            />
          </Field>
        </div>
      </Dialog>

      {/* Create / Edit Custom Role Dialog */}
      <Dialog
        open={roleDialogOpen}
        onClose={() => setRoleDialogOpen(false)}
        title={editingCustomRole ? 'Edit custom role' : 'Create custom role'}
        description="Define a role name, summary, and baseline capabilities for workspace members."
        size="md"
        onSubmit={handleSaveRoleDialog}
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setRoleDialogOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" type="submit">
              {editingCustomRole ? 'Save role' : 'Create role'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="Role name" htmlFor="role-name" error={roleFormError}>
            <Input
              id="role-name"
              autoFocus
              type="text"
              maxLength={40}
              hasError={!!roleFormError}
              value={roleNameDraft}
              onChange={(e) => {
                setRoleNameDraft(e.target.value);
                if (roleFormError) setRoleFormError('');
              }}
              placeholder="e.g. Tech Lead, QA Reviewer, Contractor"
            />
          </Field>

          <Field label="Description" htmlFor="role-desc" hint="Optional">
            <Input
              id="role-desc"
              type="text"
              maxLength={160}
              value={roleDescDraft}
              onChange={(e) => setRoleDescDraft(e.target.value)}
              placeholder="Briefly describe what this role can access"
            />
          </Field>

          <div className="space-y-2 border-t border-[var(--border)] pt-3.5">
            <div className="text-[12px] font-medium text-[var(--fg-primary)]">Permissions</div>
            <div className="space-y-2">
              {ROLE_PERMISSION_LABELS.map((perm) => (
                <label
                  key={perm.key}
                  className="flex cursor-pointer items-start gap-2.5 rounded-md border border-[var(--border)] bg-[var(--bg-subtle)] px-3 py-2 text-[12px]"
                >
                  <input
                    type="checkbox"
                    checked={rolePermsDraft[perm.key]}
                    onChange={(e) =>
                      setRolePermsDraft((prev) => ({
                        ...prev,
                        [perm.key]: e.target.checked,
                      }))
                    }
                    className="mt-0.5 h-3.5 w-3.5 accent-[var(--fg-primary)]"
                  />
                  <span>
                    <span className="font-medium text-[var(--fg-primary)]">{perm.label}</span>
                    <span className="block text-[11px] text-[var(--fg-muted)]">
                      {perm.description}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </div>
        </div>
      </Dialog>

      {/* Delete Custom Role Confirm */}
      <ConfirmDialog
        open={!!deletingCustomRole}
        onClose={() => setDeletingCustomRole(null)}
        onConfirm={() => {
          if (deletingCustomRole) handleDeleteCustomRole(deletingCustomRole);
        }}
        title="Delete custom role"
        description={
          deletingCustomRole
            ? `Delete "${deletingCustomRole.name}"? Any workspace members assigned to this role will be reassigned to Member.`
            : ''
        }
        confirmLabel="Delete role"
      />

      {/* Edit Member Dialog */}
      <Dialog
        open={!!editingMember}
        onClose={() => setEditingMember(null)}
        title="Edit member"
        description={editingMember ? `Update profile and role for ${editingMember.email}.` : undefined}
        size="sm"
        onSubmit={handleEditMemberSubmit}
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setEditingMember(null)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" type="submit">
              Save changes
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="Display name" htmlFor="em-name" error={editError}>
            <Input
              id="em-name"
              autoFocus
              type="text"
              hasError={!!editError}
              value={editName}
              onChange={(e) => {
                setEditName(e.target.value);
                if (editError) setEditError('');
              }}
            />
          </Field>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Title" htmlFor="em-title">
              <Input
                id="em-title"
                type="text"
                inputSize="sm"
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
              />
            </Field>
            <Field label="Role" htmlFor="em-role">
              <Select
                id="em-role"
                selectSize="sm"
                value={editRole}
                disabled={editingMember?.role === 'Admin' && adminCount <= 1}
                onChange={(e) => setEditRole(e.target.value as MemberRole)}
              >
                {allRoles.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        </div>
      </Dialog>

      {/* Inspect Member Profile Dialog */}
      <Dialog
        open={!!inspectingMember}
        onClose={() => setInspectingMember(null)}
        title={inspectingMember?.name || 'Member profile'}
        description={
          inspectingMember
            ? `${inspectingMember.email} · ${inspectingMember.title || inspectingMember.role}`
            : undefined
        }
        size="md"
        footer={
          inspectingMember ? (
            <div className="flex w-full items-center justify-between gap-2">
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<Mail className="h-3.5 w-3.5" />}
                onClick={() => {
                  const email = inspectingMember.email;
                  setInspectingMember(null);
                  handleQuickEmail(email);
                }}
              >
                Send email
              </Button>
              <div className="flex items-center gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    const m = inspectingMember;
                    setInspectingMember(null);
                    openEditMember(m);
                  }}
                >
                  Edit profile
                </Button>
                <Button variant="primary" size="sm" onClick={() => setInspectingMember(null)}>
                  Done
                </Button>
              </div>
            </div>
          ) : undefined
        }
      >
        {inspectingMember && (() => {
          const wl = memberWorkloadMap.get(inspectingMember.id) ?? { open: 0, completed: 0, projects: 0 };
          const memberProjects = store.projects.filter(
            (p) => p.memberIds.includes(inspectingMember.id) || p.leadId === inspectingMember.id
          );
          const openItems = store.workItems
            .filter((w) => w.assigneeIds.includes(inspectingMember.id))
            .slice(0, 6);
          return (
            <div className="space-y-5">
              <div className="grid grid-cols-3 divide-x divide-[var(--border)] rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] text-center">
                <div className="py-3">
                  <div className="font-mono text-[20px] font-semibold text-[var(--fg-primary)] tabular-nums">
                    {wl.open}
                  </div>
                  <div className="text-[11px] text-[var(--fg-muted)]">Open items</div>
                </div>
                <div className="py-3">
                  <div className="font-mono text-[20px] font-semibold text-[var(--fg-primary)] tabular-nums">
                    {wl.completed}
                  </div>
                  <div className="text-[11px] text-[var(--fg-muted)]">Completed</div>
                </div>
                <div className="py-3">
                  <div className="font-mono text-[20px] font-semibold text-[var(--fg-primary)] tabular-nums">
                    {wl.projects}
                  </div>
                  <div className="text-[11px] text-[var(--fg-muted)]">Projects</div>
                </div>
              </div>

              <div>
                <div className="mb-2 text-[12px] font-medium text-[var(--fg-secondary)]">
                  Assigned projects
                </div>
                {memberProjects.length === 0 ? (
                  <p className="text-[12px] text-[var(--fg-muted)]">Not assigned to any projects yet.</p>
                ) : (
                  <div className="divide-y divide-[var(--border)] rounded-md border border-[var(--border)]">
                    {memberProjects.map((p) => (
                      <div key={p.id} className="flex items-center justify-between px-3 py-2 text-[12.5px]">
                        <span className="font-medium text-[var(--fg-primary)]">{p.name}</span>
                        <span className="font-mono text-[11px] text-[var(--fg-muted)]">
                          {p.leadId === inspectingMember.id ? 'Lead' : 'Member'} · {p.identifier}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <div className="mb-2 text-[12px] font-medium text-[var(--fg-secondary)]">
                  Recent work items
                </div>
                {openItems.length === 0 ? (
                  <p className="text-[12px] text-[var(--fg-muted)]">No assigned work items.</p>
                ) : (
                  <div className="divide-y divide-[var(--border)] rounded-md border border-[var(--border)]">
                    {openItems.map((item) => {
                      const proj = store.projects.find((p) => p.id === item.projectId);
                      return (
                        <div key={item.id} className="flex items-center justify-between gap-3 px-3 py-2 text-[12px]">
                          <span className="min-w-0 truncate text-[var(--fg-primary)]">{item.title}</span>
                          <span className="shrink-0 font-mono text-[11px] text-[var(--fg-muted)] tabular-nums">
                            {proj ? `${proj.identifier}-${item.sequenceId}` : item.sequenceId}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          );
        })()}
      </Dialog>

      {/* Remove Member Confirm */}
      <ConfirmDialog
        open={!!removingMember}
        onClose={() => setRemovingMember(null)}
        onConfirm={() => {
          if (removingMember) onRemoveMember(removingMember.id);
        }}
        title="Remove member"
        description={
          removingMember
            ? `Remove ${removingMember.name} (${removingMember.email}) from the workspace? They will be unassigned from existing projects and work items.`
            : ''
        }
        confirmLabel="Remove member"
      />

      {/* Revoke Invite Confirm */}
      <ConfirmDialog
        open={!!revokingInvite}
        onClose={() => setRevokingInvite(null)}
        onConfirm={() => {
          if (revokingInvite) onRevokeInvitation(revokingInvite.id);
        }}
        title="Revoke invitation"
        description={
          revokingInvite
            ? `Revoke the pending invitation for ${revokingInvite.email}? They will need a new invite to join.`
            : ''
        }
        confirmLabel="Revoke invitation"
      />

      {/* Clear Workspace Confirm */}
      <ConfirmDialog
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        onConfirm={onResetDemo}
        title="Clear workspace data"
        description="This removes all projects, work items, invitations, and email logs. Your signed-in admin account will remain active."
        confirmLabel="Clear data"
      />
    </div>
  );
}

interface ProjectSettingsViewProps {
  store: PlaneStoreState;
  project: Project;
  canDeleteProject: boolean;
  onUpdateProject: (projectId: string, patch: Partial<Project>) => void;
  onDeleteProject: (projectId: string) => void;
  onAddState: (projectId: string, name: string, group: StateGroup, color: string) => void;
  onDeleteState: (stateId: string) => void;
  onAddLabel: (projectId: string, name: string, color: string) => void;
  onDeleteLabel: (labelId: string) => void;
}

export function ProjectSettingsView({
  store,
  project,
  canDeleteProject,
  onUpdateProject,
  onDeleteProject,
  onAddState,
  onDeleteState,
  onAddLabel,
  onDeleteLabel,
}: ProjectSettingsViewProps) {
  const [tab, setTab] = useState<ProjectTab>('general');
  const [nameDraft, setNameDraft] = useState(project.name);
  const [descDraft, setDescDraft] = useState(project.description);
  const [newStateName, setNewStateName] = useState('');
  const [newStateGroup, setNewStateGroup] = useState<StateGroup>('started');
  const [newLabelName, setNewLabelName] = useState('');

  const [deletingState, setDeletingState] = useState<{ id: string; name: string } | null>(null);
  const [deletingLabel, setDeletingLabel] = useState<{ id: string; name: string } | null>(null);
  const [deleteProjectOpen, setDeleteProjectOpen] = useState(false);

  const projectStates = store.states
    .filter((s) => s.projectId === project.id)
    .sort((a, b) => a.order - b.order);
  const projectLabels = store.labels.filter((l) => l.projectId === project.id);

  const projectDirty =
    (nameDraft.trim() || project.name) !== project.name ||
    descDraft.trim() !== project.description;

  return (
    <div className="mx-auto w-full max-w-[920px] px-4 py-6 sm:px-8 sm:py-8 animate-fade-in">
      <PageHeader
        title="Project Settings"
        description={`Manage workflow states, labels, and visibility for ${project.name}.`}
      />

      <Tabs<ProjectTab>
        ariaLabel="Project settings sections"
        value={tab}
        onChange={setTab}
        className="mt-4"
        items={[
          { key: 'general', label: 'General' },
          { key: 'states', label: 'States', count: projectStates.length },
          { key: 'labels', label: 'Labels', count: projectLabels.length },
        ]}
      />

      <div className="mt-6 space-y-5">
        {tab === 'general' && (
          <>
            <SettingCard
              title="Project details"
              description="Configure name, visibility, and description."
              footerHint={`Identifier: ${project.identifier}`}
              footerAction={
                <Button
                  variant="primary"
                  size="sm"
                  disabled={!projectDirty}
                  onClick={() =>
                    onUpdateProject(project.id, {
                      name: nameDraft.trim() || project.name,
                      description: descDraft.trim(),
                    })
                  }
                >
                  Save changes
                </Button>
              }
            >
              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <Field label="Name" htmlFor="ps-name">
                      <Input
                        id="ps-name"
                        type="text"
                        value={nameDraft}
                        onChange={(e) => setNameDraft(e.target.value)}
                      />
                    </Field>
                  </div>
                  <Field label="Visibility" htmlFor="ps-net">
                    <Select
                      id="ps-net"
                      value={project.network}
                      onChange={(e) =>
                        onUpdateProject(project.id, { network: e.target.value as ProjectNetwork })
                      }
                    >
                      <option value="public">Public</option>
                      <option value="private">Private</option>
                    </Select>
                  </Field>
                </div>
                <Field label="Description" htmlFor="ps-desc" hint="Optional">
                  <Textarea
                    id="ps-desc"
                    rows={3}
                    value={descDraft}
                    onChange={(e) => setDescDraft(e.target.value)}
                  />
                </Field>
              </div>
            </SettingCard>

            <SettingCard
              title="Delete project"
              description="Permanently delete this project along with its work items, cycles, modules, views, and pages."
              destructive
              footerHint={
                canDeleteProject
                  ? 'This action cannot be undone.'
                  : 'Create another project before deleting the only remaining project.'
              }
              footerAction={
                <Button
                  variant="danger"
                  size="sm"
                  disabled={!canDeleteProject}
                  onClick={() => setDeleteProjectOpen(true)}
                >
                  Delete project
                </Button>
              }
            >
              <p className="text-[12px] text-[var(--fg-secondary)]">
                Deleting <span className="font-medium text-[var(--fg-primary)]">{project.name}</span>{' '}
                removes all associated records immediately.
              </p>
            </SettingCard>
          </>
        )}

        {tab === 'states' && (
          <SettingCard
            title="Workflow states"
            description="Define the ordered columns and stages items move through."
            noPadding
          >
            <div className="divide-y divide-[var(--border)]">
              {projectStates.map((st) => (
                <div
                  key={st.id}
                  className="flex items-center justify-between gap-3 px-5 py-3 transition-colors hover:bg-[var(--bg-hover)]"
                >
                  <div className="flex items-center gap-2.5">
                    <StateIcon group={st.group} color={st.color} size={15} />
                    <span className="text-[13px] font-medium text-[var(--fg-primary)]">
                      {st.name}
                    </span>
                    <span className="text-[11px] capitalize text-[var(--fg-muted)]">
                      {st.group}
                    </span>
                  </div>
                  {projectStates.length > 1 && (
                    <IconButton
                      label={`Delete state ${st.name}`}
                      size="sm"
                      onClick={() => setDeletingState({ id: st.id, name: st.name })}
                      className="hover:text-[var(--danger)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </IconButton>
                  )}
                </div>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newStateName.trim()) return;
                onAddState(
                  project.id,
                  newStateName.trim(),
                  newStateGroup,
                  STATE_GROUP_META[newStateGroup].color
                );
                setNewStateName('');
              }}
              className="flex flex-wrap items-center gap-2 border-t border-[var(--border)] bg-[var(--bg-subtle)] px-5 py-3"
            >
              <div className="min-w-[180px] flex-1">
                <Input
                  type="text"
                  inputSize="sm"
                  value={newStateName}
                  onChange={(e) => setNewStateName(e.target.value)}
                  placeholder="New state name (e.g. In Review)"
                  aria-label="New state name"
                />
              </div>
              <div className="w-36">
                <Select
                  aria-label="State group"
                  selectSize="sm"
                  value={newStateGroup}
                  onChange={(e) => setNewStateGroup(e.target.value as StateGroup)}
                >
                  {(Object.keys(STATE_GROUP_META) as StateGroup[]).map((g) => (
                    <option key={g} value={g}>
                      {STATE_GROUP_META[g].label}
                    </option>
                  ))}
                </Select>
              </div>
              <Button type="submit" variant="secondary" size="sm" disabled={!newStateName.trim()}>
                Add state
              </Button>
            </form>
          </SettingCard>
        )}

        {tab === 'labels' && (
          <SettingCard
            title="Labels"
            description="Categorize work items across states and cycles."
            noPadding
          >
            {projectLabels.length === 0 ? (
              <div className="px-5 py-8 text-center text-[12px] text-[var(--fg-muted)]">
                No labels configured yet.
              </div>
            ) : (
              <div className="flex flex-wrap gap-2 px-5 py-4">
                {projectLabels.map((lbl) => (
                  <div
                    key={lbl.id}
                    className="inline-flex items-center gap-2 rounded-md border border-[var(--border)] bg-[var(--bg-surface)] px-2.5 py-1 text-[12px] text-[var(--fg-primary)]"
                  >
                    <Tag className="h-3 w-3 text-[var(--fg-muted)]" aria-hidden="true" />
                    <span>{lbl.name}</span>
                    <button
                      type="button"
                      onClick={() => setDeletingLabel({ id: lbl.id, name: lbl.name })}
                      aria-label={`Delete label ${lbl.name}`}
                      className="text-[var(--fg-muted)] transition-colors hover:text-[var(--danger)]"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newLabelName.trim()) return;
                onAddLabel(project.id, newLabelName.trim(), '#71717a');
                setNewLabelName('');
              }}
              className="flex flex-wrap items-center gap-2 border-t border-[var(--border)] bg-[var(--bg-subtle)] px-5 py-3"
            >
              <div className="min-w-[160px] flex-1">
                <Input
                  type="text"
                  inputSize="sm"
                  value={newLabelName}
                  onChange={(e) => setNewLabelName(e.target.value)}
                  placeholder="New label name"
                  aria-label="New label name"
                />
              </div>
              <Button
                type="submit"
                variant="secondary"
                size="sm"
                leftIcon={<Plus className="h-3.5 w-3.5" />}
                disabled={!newLabelName.trim()}
              >
                Add label
              </Button>
            </form>
          </SettingCard>
        )}
      </div>

      <ConfirmDialog
        open={!!deletingState}
        onClose={() => setDeletingState(null)}
        onConfirm={() => {
          if (deletingState) onDeleteState(deletingState.id);
        }}
        title="Delete workflow state"
        description={
          deletingState
            ? `Delete "${deletingState.name}"? Work items currently in this state will be moved to another available state.`
            : ''
        }
        confirmLabel="Delete state"
      />

      <ConfirmDialog
        open={!!deletingLabel}
        onClose={() => setDeletingLabel(null)}
        onConfirm={() => {
          if (deletingLabel) onDeleteLabel(deletingLabel.id);
        }}
        title="Delete label"
        description={
          deletingLabel
            ? `Remove the label "${deletingLabel.name}" from this project and all tagged work items?`
            : ''
        }
        confirmLabel="Delete label"
      />

      <ConfirmDialog
        open={deleteProjectOpen}
        onClose={() => setDeleteProjectOpen(false)}
        onConfirm={() => onDeleteProject(project.id)}
        title="Delete project"
        description={`Permanently delete "${project.name}" and all of its work items, cycles, modules, views, and pages?`}
        confirmLabel="Delete project"
      />
    </div>
  );
}
