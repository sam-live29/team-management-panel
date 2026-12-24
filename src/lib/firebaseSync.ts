import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type DocumentData,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import type {
  GlobalSection,
  PlaneStoreState,
  Priority,
  Project,
  ProjectNetwork,
  ThemeMode,
  WorkItem,
} from '../types/plane';

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const SLUG_RE = /^[a-z0-9-]+$/;
const IDENTIFIER_RE = /^[A-Z0-9]+$/;
const ID_RE = /^[a-zA-Z0-9_-]+$/;
const INITIALS_RE = /^[A-Za-z0-9]{1,4}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const VALID_THEMES = new Set<ThemeMode>(['light', 'dark', 'system']);
const VALID_SECTIONS = new Set<GlobalSection>([
  'home',
  'your-work',
  'projects',
  'team',
  'email',
  'settings',
]);
const VALID_NETWORKS = new Set<ProjectNetwork>(['public', 'private']);
const VALID_PRIORITIES = new Set<Priority>(['urgent', 'high', 'medium', 'low', 'none']);

type ExtraCollectionKey =
  | 'states'
  | 'labels'
  | 'cycles'
  | 'modules'
  | 'views'
  | 'pages'
  | 'intakeItems'
  | 'members'
  | 'invitations'
  | 'emailLogs'
  | 'emailPreferences';

const EXTRA_COLLECTION_LIMITS: Record<ExtraCollectionKey, number> = {
  states: 500,
  labels: 500,
  cycles: 250,
  modules: 250,
  views: 250,
  pages: 500,
  intakeItems: 500,
  members: 250,
  invitations: 250,
  emailLogs: 100,
  emailPreferences: 500,
};

const EXTRA_COLLECTION_KEYS: ExtraCollectionKey[] = [
  'states',
  'labels',
  'cycles',
  'modules',
  'views',
  'pages',
  'intakeItems',
  'members',
  'invitations',
  'emailLogs',
  'emailPreferences',
];

function extractErrorCode(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string') {
    return error.code;
  }
  const msg = error instanceof Error ? error.message : String(error);
  if (msg.includes('permission-denied')) return 'permission-denied';
  if (msg.includes('not-found')) return 'not-found';
  if (msg.includes('unavailable') || msg.includes('offline')) return 'unavailable';
  if (msg.includes('unauthenticated')) return 'unauthenticated';
  return 'unknown';
}

export function describeFirestoreError(error: unknown): string {
  const code = extractErrorCode(error);
  if (code === 'permission-denied') {
    return 'Firestore blocked the save (permission denied). Check your Firestore security rules.';
  }
  if (code === 'not-found') {
    return 'Firestore database not found. Check VITE_FIREBASE_DATABASE_ID in your environment settings.';
  }
  if (code === 'unauthenticated') {
    return 'Your Google session expired. Sign in again to save to Firestore.';
  }
  if (code === 'unavailable') {
    return 'Firestore is currently unreachable. Changes are saved locally.';
  }
  return 'Could not save changes to Firestore. Changes are saved locally.';
}

function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return value;
}

function safeId(raw: string, fallback: string): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  return cleaned && ID_RE.test(cleaned) ? cleaned : fallback;
}

function clampStr(raw: unknown, maxLen: number, fallback = ''): string {
  if (typeof raw !== 'string') return fallback;
  return raw.slice(0, maxLen);
}

function safeInitials(name: string): string {
  const cleaned = name
    .split(/[\s._-]+/)
    .filter(Boolean)
    .map((p) => p[0] ?? '')
    .join('')
    .replace(/[^A-Za-z0-9]/g, '')
    .slice(0, 4)
    .toUpperCase();
  return INITIALS_RE.test(cleaned) ? cleaned : 'MB';
}

function safeSlug(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  return cleaned && SLUG_RE.test(cleaned) ? cleaned : 'workspace';
}

function safeIdentifier(raw: string): string {
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
  return cleaned && IDENTIFIER_RE.test(cleaned) ? cleaned : 'PRJ';
}

function safeHex(raw: string, fallback = '#171717'): string {
  return HEX_COLOR_RE.test(raw) ? raw : fallback;
}

function safeStringList(raw: unknown, maxLen = 20): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .slice(0, maxLen)
    .map((v) => v.slice(0, 128));
}

export async function ensureFirebaseUserProfile(user: User): Promise<void> {
  if (!db || !user.uid || !user.emailVerified) return;
  const uid = safeId(user.uid, 'user');
  const displayName = clampStr(user.displayName?.trim() || user.email?.split('@')[0] || 'Member', 80, 'Member') || 'Member';
  const initials = safeInitials(displayName);
  const avatarUrl = clampStr(user.photoURL || '', 500, '');

  const profilePath = `users/${uid}`;
  const profileRef = doc(db, 'users', uid);
  try {
    const snap = await getDoc(profileRef);
    if (!snap.exists()) {
      await setDoc(profileRef, {
        displayName,
        initials,
        avatarUrl,
        role: 'Member',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existing = snap.data();
      if (
        existing.displayName !== displayName ||
        existing.initials !== initials ||
        existing.avatarUrl !== avatarUrl
      ) {
        await updateDoc(profileRef, {
          displayName,
          initials,
          avatarUrl,
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, profilePath);
  }

  const email = (user.email || '').trim().toLowerCase().slice(0, 254);
  if (EMAIL_RE.test(email)) {
    const privatePath = `users/${uid}/private/info`;
    const privateRef = doc(db, 'users', uid, 'private', 'info');
    try {
      const snap = await getDoc(privateRef);
      if (!snap.exists()) {
        await setDoc(privateRef, {
          ownerId: uid,
          email,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else if (snap.data().email !== email) {
        await updateDoc(privateRef, {
          email,
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, privatePath);
    }
  }
}

function mapWorkspaceDoc(data: DocumentData): Partial<PlaneStoreState['workspace']> {
  return {
    name: clampStr(data.name, 60, 'Team Management'),
    slug: safeSlug(String(data.slug || 'tmpanel')),
    theme: VALID_THEMES.has(data.theme) ? data.theme : 'dark',
    accentColor: safeHex(String(data.accentColor || '#171717')),
    defaultSection: VALID_SECTIONS.has(data.defaultSection) ? data.defaultSection : 'home',
    defaultProjectNetwork: VALID_NETWORKS.has(data.defaultProjectNetwork)
      ? data.defaultProjectNetwork
      : 'private',
    compactMode: Boolean(data.compactMode),
    ...(typeof data.emailSenderName === 'string'
      ? { emailSenderName: clampStr(data.emailSenderName, 80, '') }
      : {}),
    ...(typeof data.emailReplyTo === 'string'
      ? { emailReplyTo: clampStr(data.emailReplyTo, 254, '') }
      : {}),
    ...(typeof data.autoSendInviteEmail === 'boolean'
      ? { autoSendInviteEmail: data.autoSendInviteEmail }
      : {}),
    ...(typeof data.defaultInviteTemplateId === 'string' && data.defaultInviteTemplateId
      ? { defaultInviteTemplateId: clampStr(data.defaultInviteTemplateId, 128, '') }
      : {}),
  };
}

function mapProjectDoc(id: string, d: DocumentData): Project {
  return {
    id,
    name: clampStr(d.name, 80, 'Untitled'),
    identifier: safeIdentifier(String(d.identifier || 'PRJ')),
    description: clampStr(d.description, 1000, ''),
    icon: clampStr(d.icon, 32, 'layers') || 'layers',
    color: safeHex(String(d.color || '#3f76ff'), '#3f76ff'),
    network: VALID_NETWORKS.has(d.network) ? d.network : 'private',
    leadId: '',
    memberIds: [],
    isFavorite: Boolean(d.isFavorite),
    createdAt:
      typeof d.createdAt?.toDate === 'function'
        ? d.createdAt.toDate().toISOString()
        : new Date().toISOString(),
    coverGradient: clampStr(d.coverGradient, 80, 'from-blue-600 to-indigo-700'),
  };
}

function mapWorkItemDoc(id: string, d: DocumentData): WorkItem {
  const rawEstimate = typeof d.estimatePoint === 'number' ? d.estimatePoint : -1;
  return {
    id,
    projectId: String(d.projectId || ''),
    sequenceId:
      typeof d.sequenceId === 'number' && d.sequenceId >= 1 ? Math.floor(d.sequenceId) : 1,
    title: clampStr(d.title, 200, 'Untitled'),
    description: clampStr(d.description, 5000, ''),
    stateId: clampStr(d.stateId, 128, ''),
    priority: VALID_PRIORITIES.has(d.priority) ? d.priority : 'none',
    assigneeIds: safeStringList(d.assigneeIds, 20),
    labelIds: safeStringList(d.labelIds, 20),
    cycleId: typeof d.cycleId === 'string' && d.cycleId ? d.cycleId : null,
    moduleIds: safeStringList(d.moduleIds, 20),
    estimatePoint: rawEstimate >= 0 ? rawEstimate : null,
    startDate: typeof d.startDate === 'string' && d.startDate ? d.startDate : null,
    targetDate: typeof d.targetDate === 'string' && d.targetDate ? d.targetDate : null,
    completedAt: typeof d.completedAt === 'string' && d.completedAt ? d.completedAt : null,
    createdById: '',
    createdAt:
      typeof d.createdAt?.toDate === 'function'
        ? d.createdAt.toDate().toISOString()
        : new Date().toISOString(),
    updatedAt:
      typeof d.updatedAt?.toDate === 'function'
        ? d.updatedAt.toDate().toISOString()
        : new Date().toISOString(),
    subscribedIds: [],
    subItems: [],
    comments: [],
  };
}

export async function loadFirestoreWorkspace(user: User): Promise<{
  workspace: Partial<PlaneStoreState['workspace']> | null;
  projects: Project[];
  workItems: WorkItem[];
}> {
  const uid = safeId(user.uid, '');
  if (!db || !uid || !user.emailVerified) {
    return { workspace: null, projects: [], workItems: [] };
  }

  let workspace: Partial<PlaneStoreState['workspace']> | null = null;
  const wsPath = `workspaces/${uid}`;
  try {
    const wsSnap = await getDoc(doc(db, 'workspaces', uid));
    if (wsSnap.exists()) {
      workspace = mapWorkspaceDoc(wsSnap.data());
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, wsPath);
  }

  const projects: Project[] = [];
  const projectsPath = `workspaces/${uid}/projects`;
  try {
    const pQuery = query(
      collection(db, 'workspaces', uid, 'projects'),
      where('ownerId', '==', uid),
      limit(100)
    );
    const pSnap = await getDocs(pQuery);
    pSnap.forEach((docSnap) => {
      projects.push(mapProjectDoc(docSnap.id, docSnap.data()));
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, projectsPath);
  }

  const workItems: WorkItem[] = [];
  const itemsPath = `workspaces/${uid}/workItems`;
  try {
    const wQuery = query(
      collection(db, 'workspaces', uid, 'workItems'),
      where('ownerId', '==', uid),
      limit(200)
    );
    const wSnap = await getDocs(wQuery);
    wSnap.forEach((docSnap) => {
      workItems.push(mapWorkItemDoc(docSnap.id, docSnap.data()));
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, itemsPath);
  }

  return { workspace, projects, workItems };
}

export interface RealtimeWorkspaceSnapshot {
  workspace: Partial<PlaneStoreState['workspace']> | null;
  projects: Project[];
  workItems: WorkItem[];
  states?: PlaneStoreState['states'];
  labels?: PlaneStoreState['labels'];
  cycles?: PlaneStoreState['cycles'];
  modules?: PlaneStoreState['modules'];
  views?: PlaneStoreState['views'];
  pages?: PlaneStoreState['pages'];
  intakeItems?: PlaneStoreState['intakeItems'];
  members?: PlaneStoreState['members'];
  invitations?: PlaneStoreState['invitations'];
  emailLogs?: PlaneStoreState['emailLogs'];
  emailPreferences?: PlaneStoreState['emailPreferences'];
}

export interface SubscribeWorkspaceCallbacks {
  onInitialLoad: (snapshot: RealtimeWorkspaceSnapshot) => void;
  onWorkspaceChange: (workspace: Partial<PlaneStoreState['workspace']> | null) => void;
  onProjectsChange: (projects: Project[]) => void;
  onWorkItemsChange: (workItems: WorkItem[]) => void;
  onError: (error: unknown, operationType: OperationType, path: string) => void;
}

async function loadExtraCollections(
  uid: string
): Promise<Partial<Record<ExtraCollectionKey, Array<Record<string, unknown>>>>> {
  if (!db) return {};
  const result: Partial<Record<ExtraCollectionKey, Array<Record<string, unknown>>>> = {};
  await Promise.all(
    EXTRA_COLLECTION_KEYS.map(async (key) => {
      try {
        const q = query(
          collection(db!, 'workspaces', uid, key),
          where('ownerId', '==', uid),
          limit(EXTRA_COLLECTION_LIMITS[key])
        );
        const snap = await getDocs(q);
        const items: Array<Record<string, unknown>> = [];
        snap.forEach((docSnap) => {
          const data = docSnap.data();
          if (data && typeof data.json === 'string') {
            try {
              const parsed = JSON.parse(data.json) as Record<string, unknown>;
              if (parsed && typeof parsed === 'object') {
                items.push({ ...parsed, id: docSnap.id });
              }
            } catch {
              // Skip malformed record
            }
          }
        });
        if (items.length > 0) {
          result[key] = items;
        }
      } catch {
        // Optional subcollection may not be enabled by the project's Firestore rules
      }
    })
  );
  return result;
}

export function subscribeFirestoreWorkspace(
  user: User,
  callbacks: SubscribeWorkspaceCallbacks
): Unsubscribe {
  const uid = safeId(user.uid, '');
  if (!db || !uid || !user.emailVerified) {
    return () => {};
  }

  let wsReady = false;
  let projectsReady = false;
  let workItemsReady = false;
  let extraReady = false;
  let emittedInitial = false;
  let disposed = false;

  let latestWorkspace: Partial<PlaneStoreState['workspace']> | null = null;
  let latestProjects: Project[] = [];
  let latestWorkItems: WorkItem[] = [];
  let latestExtra: Partial<Record<ExtraCollectionKey, Array<Record<string, unknown>>>> = {};

  const maybeEmitInitial = () => {
    if (
      disposed ||
      emittedInitial ||
      !wsReady ||
      !projectsReady ||
      !workItemsReady ||
      !extraReady
    ) {
      return;
    }
    emittedInitial = true;
    callbacks.onInitialLoad({
      workspace: latestWorkspace,
      projects: latestProjects,
      workItems: latestWorkItems,
      states: latestExtra.states as PlaneStoreState['states'] | undefined,
      labels: latestExtra.labels as PlaneStoreState['labels'] | undefined,
      cycles: latestExtra.cycles as PlaneStoreState['cycles'] | undefined,
      modules: latestExtra.modules as PlaneStoreState['modules'] | undefined,
      views: latestExtra.views as PlaneStoreState['views'] | undefined,
      pages: latestExtra.pages as PlaneStoreState['pages'] | undefined,
      intakeItems: latestExtra.intakeItems as PlaneStoreState['intakeItems'] | undefined,
      members: latestExtra.members as PlaneStoreState['members'] | undefined,
      invitations: latestExtra.invitations as PlaneStoreState['invitations'] | undefined,
      emailLogs: latestExtra.emailLogs as PlaneStoreState['emailLogs'] | undefined,
      emailPreferences: latestExtra.emailPreferences as PlaneStoreState['emailPreferences'] | undefined,
    });
  };

  void loadExtraCollections(uid).then((extra) => {
    if (disposed) return;
    latestExtra = extra;
    extraReady = true;
    maybeEmitInitial();
  });

  const reportError = (error: unknown, op: OperationType, path: string) => {
    if (disposed) return;
    try {
      handleFirestoreError(error, op, path);
    } catch {
      // Structured error already logged by handleFirestoreError
    }
    callbacks.onError(error, op, path);
  };

  const wsPath = `workspaces/${uid}`;
  const unsubWs = onSnapshot(
    doc(db, 'workspaces', uid),
    (snap) => {
      if (disposed) return;
      if (emittedInitial && snap.metadata.hasPendingWrites) return;
      latestWorkspace = snap.exists() ? mapWorkspaceDoc(snap.data()) : null;
      if (!wsReady) {
        wsReady = true;
        maybeEmitInitial();
      } else if (emittedInitial) {
        callbacks.onWorkspaceChange(latestWorkspace);
      }
    },
    (error) => {
      if (!wsReady) {
        wsReady = true;
        maybeEmitInitial();
      }
      reportError(error, OperationType.GET, wsPath);
    }
  );

  const projectsPath = `workspaces/${uid}/projects`;
  const pQuery = query(
    collection(db, 'workspaces', uid, 'projects'),
    where('ownerId', '==', uid),
    limit(100)
  );
  const unsubProjects = onSnapshot(
    pQuery,
    (snap) => {
      if (disposed) return;
      if (emittedInitial && snap.metadata.hasPendingWrites) return;
      const next: Project[] = [];
      snap.forEach((docSnap) => {
        next.push(mapProjectDoc(docSnap.id, docSnap.data()));
      });
      latestProjects = next;
      if (!projectsReady) {
        projectsReady = true;
        maybeEmitInitial();
      } else if (emittedInitial) {
        callbacks.onProjectsChange(next);
      }
    },
    (error) => {
      if (!projectsReady) {
        projectsReady = true;
        maybeEmitInitial();
      }
      reportError(error, OperationType.LIST, projectsPath);
    }
  );

  const itemsPath = `workspaces/${uid}/workItems`;
  const wQuery = query(
    collection(db, 'workspaces', uid, 'workItems'),
    where('ownerId', '==', uid),
    limit(200)
  );
  const unsubWorkItems = onSnapshot(
    wQuery,
    (snap) => {
      if (disposed) return;
      if (emittedInitial && snap.metadata.hasPendingWrites) return;
      const next: WorkItem[] = [];
      snap.forEach((docSnap) => {
        next.push(mapWorkItemDoc(docSnap.id, docSnap.data()));
      });
      latestWorkItems = next;
      if (!workItemsReady) {
        workItemsReady = true;
        maybeEmitInitial();
      } else if (emittedInitial) {
        callbacks.onWorkItemsChange(next);
      }
    },
    (error) => {
      if (!workItemsReady) {
        workItemsReady = true;
        maybeEmitInitial();
      }
      reportError(error, OperationType.LIST, itemsPath);
    }
  );

  return () => {
    disposed = true;
    unsubWs();
    unsubProjects();
    unsubWorkItems();
  };
}

export interface SyncFingerprint {
  workspace: string;
  projects: Map<string, string>;
  workItems: Map<string, string>;
  extra?: Partial<Record<ExtraCollectionKey, Map<string, string>>>;
  blockedExtra?: Set<ExtraCollectionKey>;
}

export function buildSyncFingerprint(
  user: User,
  ws: PlaneStoreState['workspace'] | null,
  projects: Project[],
  workItems: WorkItem[],
  extra?: Partial<Pick<PlaneStoreState, ExtraCollectionKey>>
): SyncFingerprint {
  const uid = safeId(user.uid, '');
  const extraMap: Partial<Record<ExtraCollectionKey, Map<string, string>>> = {};
  const fp: SyncFingerprint = {
    workspace: ws ? JSON.stringify(workspacePayload(uid, ws)) : '',
    projects: new Map(),
    workItems: new Map(),
    extra: extraMap,
  };
  if (!uid) return fp;
  for (const p of projects) {
    const pid = safeId(p.id, '');
    if (pid) fp.projects.set(pid, JSON.stringify(projectPayload(uid, p)));
  }
  for (const w of workItems) {
    const wid = safeId(w.id, '');
    if (wid) fp.workItems.set(wid, JSON.stringify(workItemPayload(uid, w)));
  }
  if (extra) {
    for (const key of EXTRA_COLLECTION_KEYS) {
      const list = extra[key];
      if (!Array.isArray(list) || list.length === 0) continue;
      const map = new Map<string, string>();
      for (const rawItem of list) {
        if (!rawItem || typeof rawItem !== 'object' || !('id' in rawItem)) continue;
        const id = safeId(String(rawItem.id), '');
        if (!id) continue;
        map.set(id, JSON.stringify(stripUndefined(rawItem)));
      }
      extraMap[key] = map;
    }
  }
  return fp;
}

function workspacePayload(uid: string, ws: PlaneStoreState['workspace']) {
  const name = clampStr(ws.name.trim() || 'Team Management', 60, 'Team Management') || 'Team Management';
  return {
    ownerId: uid,
    name,
    slug: safeSlug(ws.slug || name),
    theme: VALID_THEMES.has(ws.theme) ? ws.theme : 'dark',
    accentColor: safeHex(ws.accentColor),
    defaultSection: ws.defaultSection && VALID_SECTIONS.has(ws.defaultSection) ? ws.defaultSection : 'home',
    defaultProjectNetwork:
      ws.defaultProjectNetwork && VALID_NETWORKS.has(ws.defaultProjectNetwork)
        ? ws.defaultProjectNetwork
        : 'private',
    compactMode: Boolean(ws.compactMode),
    emailSenderName: clampStr(ws.emailSenderName || '', 80, ''),
    emailReplyTo: clampStr(ws.emailReplyTo || '', 254, ''),
    autoSendInviteEmail: Boolean(ws.autoSendInviteEmail),
    defaultInviteTemplateId: clampStr(ws.defaultInviteTemplateId || '', 128, ''),
  };
}

function projectPayload(uid: string, p: Project) {
  return {
    workspaceId: uid,
    ownerId: uid,
    name: clampStr(p.name.trim() || 'Untitled', 80, 'Untitled') || 'Untitled',
    identifier: safeIdentifier(p.identifier || p.name),
    description: clampStr(p.description || '', 1000, ''),
    icon: clampStr(p.icon || 'layers', 32, 'layers') || 'layers',
    color: safeHex(p.color || '#3f76ff', '#3f76ff'),
    network: VALID_NETWORKS.has(p.network) ? p.network : 'private',
    isFavorite: Boolean(p.isFavorite),
    coverGradient: clampStr(p.coverGradient || '', 80, ''),
  };
}

function workItemPayload(uid: string, w: WorkItem) {
  return {
    workspaceId: uid,
    projectId: safeId(w.projectId, 'proj'),
    ownerId: uid,
    sequenceId: Math.max(1, Math.min(10000000, Math.floor(w.sequenceId || 1))),
    title: clampStr(w.title.trim() || 'Untitled', 200, 'Untitled') || 'Untitled',
    description: clampStr(w.description || '', 5000, ''),
    stateId: clampStr(w.stateId || 'default', 128, 'default') || 'default',
    priority: VALID_PRIORITIES.has(w.priority) ? w.priority : 'none',
    assigneeIds: safeStringList(w.assigneeIds, 20),
    labelIds: safeStringList(w.labelIds, 20),
    cycleId: clampStr(w.cycleId || '', 128, ''),
    moduleIds: safeStringList(w.moduleIds, 20),
    estimatePoint: typeof w.estimatePoint === 'number' && Number.isFinite(w.estimatePoint) ? w.estimatePoint : -1,
    startDate: clampStr(w.startDate || '', 32, ''),
    targetDate: clampStr(w.targetDate || '', 32, ''),
    completedAt: clampStr(w.completedAt || '', 64, ''),
  };
}

export interface SyncResult {
  next: SyncFingerprint;
  errors: Array<{ path: string; code: string; message: string }>;
}

export async function syncStateToFirestore(
  user: User,
  state: PlaneStoreState,
  prev: SyncFingerprint
): Promise<SyncResult> {
  const uid = safeId(user.uid, '');
  if (!db || !uid || !user.emailVerified) {
    return { next: prev, errors: [] };
  }

  const nextExtra: Partial<Record<ExtraCollectionKey, Map<string, string>>> = {};
  for (const key of EXTRA_COLLECTION_KEYS) {
    nextExtra[key] = new Map(prev.extra?.[key]);
  }
  const blockedExtra = new Set(prev.blockedExtra);
  const next: SyncFingerprint = {
    workspace: prev.workspace,
    projects: new Map(prev.projects),
    workItems: new Map(prev.workItems),
    extra: nextExtra,
    blockedExtra,
  };
  const errors: Array<{ path: string; code: string; message: string }> = [];

  const recordCoreError = (error: unknown, op: OperationType, path: string) => {
    const code = extractErrorCode(error);
    const message = describeFirestoreError(error);
    errors.push({ path, code, message });
    try {
      handleFirestoreError(error, op, path);
    } catch {
      // Logged cleanly by handleFirestoreError; continue syncing remaining docs
    }
  };

  // 1. Workspace doc (create or update only when changed)
  const wsData = workspacePayload(uid, state.workspace);
  const wsKey = JSON.stringify(wsData);
  if (wsKey !== prev.workspace) {
    const wsPath = `workspaces/${uid}`;
    const wsRef = doc(db, 'workspaces', uid);
    const wsUpdateFields = {
      name: wsData.name,
      slug: wsData.slug,
      theme: wsData.theme,
      accentColor: wsData.accentColor,
      defaultSection: wsData.defaultSection,
      defaultProjectNetwork: wsData.defaultProjectNetwork,
      compactMode: wsData.compactMode,
      emailSenderName: wsData.emailSenderName,
      emailReplyTo: wsData.emailReplyTo,
      autoSendInviteEmail: wsData.autoSendInviteEmail,
      defaultInviteTemplateId: wsData.defaultInviteTemplateId,
      updatedAt: serverTimestamp(),
    };
    try {
      if (!prev.workspace) {
        const snap = await getDoc(wsRef);
        if (!snap.exists()) {
          await setDoc(wsRef, {
            ...wsData,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          await updateDoc(wsRef, wsUpdateFields);
        }
      } else {
        try {
          await updateDoc(wsRef, wsUpdateFields);
        } catch (err) {
          if (extractErrorCode(err) === 'not-found') {
            await setDoc(wsRef, {
              ...wsData,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          } else {
            throw err;
          }
        }
      }
      next.workspace = wsKey;
    } catch (error) {
      recordCoreError(error, OperationType.WRITE, wsPath);
    }
  }

  // 2. Projects (upsert before work items so parent exists() check succeeds)
  const activeProjectIds = new Set<string>();
  for (const project of state.projects.slice(0, 100)) {
    const pid = safeId(project.id, '');
    if (!pid) continue;
    activeProjectIds.add(pid);
    const pData = projectPayload(uid, project);
    const pKey = JSON.stringify(pData);
    if (prev.projects.get(pid) === pKey) continue;
    const pPath = `workspaces/${uid}/projects/${pid}`;
    const pRef = doc(db, 'workspaces', uid, 'projects', pid);
    try {
      if (!prev.projects.has(pid)) {
        await setDoc(pRef, {
          ...pData,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        try {
          await updateDoc(pRef, {
            name: pData.name,
            identifier: pData.identifier,
            description: pData.description,
            icon: pData.icon,
            color: pData.color,
            network: pData.network,
            isFavorite: pData.isFavorite,
            coverGradient: pData.coverGradient,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          if (extractErrorCode(err) === 'not-found') {
            await setDoc(pRef, {
              ...pData,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          } else {
            throw err;
          }
        }
      }
      next.projects.set(pid, pKey);
    } catch (error) {
      recordCoreError(error, OperationType.WRITE, pPath);
    }
  }

  // 3. Work Items (upsert only when changed and parent project exists)
  const activeItemIds = new Set<string>();
  for (const item of state.workItems.slice(0, 200)) {
    const wid = safeId(item.id, '');
    const pid = safeId(item.projectId, '');
    if (!wid || !pid || !activeProjectIds.has(pid)) continue;
    activeItemIds.add(wid);
    const wData = workItemPayload(uid, item);
    const wKey = JSON.stringify(wData);
    if (prev.workItems.get(wid) === wKey) continue;
    const wPath = `workspaces/${uid}/workItems/${wid}`;
    const wRef = doc(db, 'workspaces', uid, 'workItems', wid);
    try {
      if (!prev.workItems.has(wid)) {
        await setDoc(wRef, {
          ...wData,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        try {
          await updateDoc(wRef, {
            sequenceId: wData.sequenceId,
            title: wData.title,
            description: wData.description,
            stateId: wData.stateId,
            priority: wData.priority,
            assigneeIds: wData.assigneeIds,
            labelIds: wData.labelIds,
            cycleId: wData.cycleId,
            moduleIds: wData.moduleIds,
            estimatePoint: wData.estimatePoint,
            startDate: wData.startDate,
            targetDate: wData.targetDate,
            completedAt: wData.completedAt,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          if (extractErrorCode(err) === 'not-found') {
            await setDoc(wRef, {
              ...wData,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          } else {
            throw err;
          }
        }
      }
      next.workItems.set(wid, wKey);
    } catch (error) {
      recordCoreError(error, OperationType.WRITE, wPath);
    }
  }

  // 4. Delete removed work items before removed projects
  for (const oldWid of prev.workItems.keys()) {
    if (activeItemIds.has(oldWid)) continue;
    const wPath = `workspaces/${uid}/workItems/${oldWid}`;
    try {
      await deleteDoc(doc(db, 'workspaces', uid, 'workItems', oldWid));
      next.workItems.delete(oldWid);
    } catch (error) {
      recordCoreError(error, OperationType.DELETE, wPath);
    }
  }

  for (const oldPid of prev.projects.keys()) {
    if (activeProjectIds.has(oldPid)) continue;
    const pPath = `workspaces/${uid}/projects/${oldPid}`;
    try {
      await deleteDoc(doc(db, 'workspaces', uid, 'projects', oldPid));
      next.projects.delete(oldPid);
    } catch (error) {
      recordCoreError(error, OperationType.DELETE, pPath);
    }
  }

  // 5. Sync extra workspace collections (states, labels, cycles, modules, views, pages, intake, members, invitations, emailLogs).
  // Best-effort: if the user's deployed Firestore rules don't grant access to an optional subcollection, skip it cleanly
  // without breaking core workspace/project/workItem sync.
  for (const key of EXTRA_COLLECTION_KEYS) {
    if (blockedExtra.has(key)) continue;
    const rawList = state[key];
    const items = Array.isArray(rawList) ? rawList.slice(0, EXTRA_COLLECTION_LIMITS[key]) : [];
    const prevMap = prev.extra?.[key] ?? new Map<string, string>();
    const nextMap = nextExtra[key]!;
    const activeIds = new Set<string>();
    let subBlocked = false;

    for (const rawItem of items) {
      if (!rawItem || typeof rawItem !== 'object' || !('id' in rawItem)) continue;
      const id = safeId(String(rawItem.id), '');
      if (!id) continue;
      activeIds.add(id);
      const serialized = JSON.stringify(stripUndefined(rawItem));
      if (prevMap.get(id) === serialized) continue;
      try {
        await setDoc(
          doc(db, 'workspaces', uid, key, id),
          {
            ownerId: uid,
            workspaceId: uid,
            json: serialized.slice(0, 900_000),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        nextMap.set(id, serialized);
      } catch (err) {
        const code = extractErrorCode(err);
        if (code === 'permission-denied') {
          blockedExtra.add(key);
          subBlocked = true;
          break;
        }
        console.warn(`Firestore optional sync skipped for ${key}/${id}:`, code);
      }
    }

    if (!subBlocked) {
      for (const oldId of prevMap.keys()) {
        if (activeIds.has(oldId)) continue;
        try {
          await deleteDoc(doc(db, 'workspaces', uid, key, oldId));
          nextMap.delete(oldId);
        } catch (err) {
          if (extractErrorCode(err) === 'permission-denied') {
            blockedExtra.add(key);
            break;
          }
        }
      }
    }
  }

  return { next, errors };
}
