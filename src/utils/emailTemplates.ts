import type { EmailTemplate } from '../types/plane';

export interface EmailTemplateVariables {
  workspace: string;
  email?: string;
  role?: string;
  title?: string;
  loginUrl?: string;
  senderName?: string;
}

export const EMAIL_TEMPLATE_VARIABLES: Array<{
  token: string;
  label: string;
  example: string;
}> = [
  { token: '{{workspace}}', label: 'Workspace', example: 'Team Management' },
  { token: '{{email}}', label: 'Recipient email', example: 'teammate@company.com' },
  { token: '{{role}}', label: 'Role', example: 'Member' },
  { token: '{{title}}', label: 'Title', example: 'Product Engineer' },
  { token: '{{loginUrl}}', label: 'Sign-in URL', example: 'https://your-workspace.app' },
  { token: '{{senderName}}', label: 'Sender name', example: 'Workspace Admin' },
];

export const DEFAULT_EMAIL_TEMPLATES: EmailTemplate[] = [
  {
    id: 'tpl-invite-default',
    name: 'Workspace Invitation',
    category: 'invite',
    isDefault: true,
    subject: "You're invited to {{workspace}}",
    body: [
      'Hi there,',
      '',
      'You have been invited to join {{workspace}} as {{role}} ({{title}}).',
      '',
      'To get started, open {{loginUrl}} and sign in using {{email}} with Email OTP verification.',
      '',
      'Best regards,',
      '{{senderName}}',
    ].join('\n'),
  },
  {
    id: 'tpl-welcome-default',
    name: 'Welcome Onboarding',
    category: 'welcome',
    isDefault: true,
    subject: 'Welcome to {{workspace}}',
    body: [
      'Hi there,',
      '',
      'Welcome aboard! Your account ({{email}}) is now active in {{workspace}} with the {{role}} role.',
      '',
      'Sign in anytime at {{loginUrl}} to explore active projects, cycles, and team docs.',
      '',
      'Best regards,',
      '{{senderName}}',
    ].join('\n'),
  },
  {
    id: 'tpl-update-default',
    name: 'Project Update',
    category: 'update',
    isDefault: true,
    subject: '{{workspace}} — Weekly update',
    body: [
      'Hi team,',
      '',
      'Here is a quick status update for {{workspace}}:',
      '',
      '- Completed this week: ',
      '- In progress: ',
      '- Upcoming priorities: ',
      '',
      'Review full details at {{loginUrl}}.',
      '',
      '— {{senderName}}',
    ].join('\n'),
  },
  {
    id: 'tpl-reminder-default',
    name: 'Invitation Reminder',
    category: 'custom',
    isDefault: true,
    subject: 'Reminder: Your invitation to {{workspace}} is waiting',
    body: [
      'Hi there,',
      '',
      'Just a quick reminder that your {{role}} invitation to {{workspace}} is ready.',
      '',
      'Visit {{loginUrl}} and sign in with {{email}} using "Send OTP to log in" whenever you are ready.',
      '',
      'Best,',
      '{{senderName}}',
    ].join('\n'),
  },
];

export function getWorkspaceTemplates(saved?: EmailTemplate[]): EmailTemplate[] {
  if (!Array.isArray(saved) || saved.length === 0) {
    return DEFAULT_EMAIL_TEMPLATES;
  }
  return saved;
}

export function getDefaultInviteTemplate(
  saved?: EmailTemplate[],
  defaultInviteTemplateId?: string
): EmailTemplate {
  const templates = getWorkspaceTemplates(saved);
  if (defaultInviteTemplateId) {
    const byId = templates.find((t) => t.id === defaultInviteTemplateId);
    if (byId) return byId;
  }
  return (
    templates.find((t) => t.category === 'invite') ??
    templates[0] ??
    DEFAULT_EMAIL_TEMPLATES[0]
  );
}

export function renderEmailTemplate(text: string, vars: EmailTemplateVariables): string {
  const replacements: Record<string, string> = {
    workspace: vars.workspace || 'Workspace',
    email: vars.email || 'teammate@company.com',
    role: vars.role || 'Member',
    title: vars.title || vars.role || 'Team Member',
    loginUrl: vars.loginUrl || (typeof window !== 'undefined' ? window.location.origin : ''),
    senderName: vars.senderName || vars.workspace || 'Workspace Admin',
  };
  return text.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (match, key: string) => {
    return Object.prototype.hasOwnProperty.call(replacements, key) ? replacements[key] : match;
  });
}
