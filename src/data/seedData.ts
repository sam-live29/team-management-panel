import type { PlaneStoreState } from '../types/plane';

export const TODAY_ISO = new Date().toISOString().slice(0, 10);

export function createSeedState(): PlaneStoreState {
  return {
    workspace: {
      name: 'Team Management',
      slug: 'tmpanel',
      theme: 'dark',
      accentColor: '#171717',
      currentUserId: '',
      sidebarCollapsed: false,
      defaultSection: 'home',
      defaultProjectNetwork: 'private',
      compactMode: false,
      emailSenderName: 'Team Management',
      emailReplyTo: '',
      autoSendInviteEmail: true,
    },
    members: [],
    projects: [],
    states: [],
    labels: [],
    workItems: [],
    cycles: [],
    modules: [],
    views: [],
    pages: [],
    intakeItems: [],
    invitations: [],
    emailLogs: [],
  };
}
