import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app';
import {
  browserLocalPersistence,
  getAuth,
  GoogleAuthProvider,
  setPersistence,
  type Auth,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore, type Firestore } from 'firebase/firestore';
import fileConfigRaw from 'virtual:firebase-config';

interface FirebaseConfigFile {
  projectId?: string;
  appId?: string;
  apiKey?: string;
  authDomain?: string;
  firestoreDatabaseId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
}

// Loads optional local Firebase web config via Vite virtual module (never served over HTTP),
// and falls back to VITE_FIREBASE_* env vars for Vercel / mirrored builds.
const fileConfig: FirebaseConfigFile = (fileConfigRaw ?? {}) as FirebaseConfigFile;

function readEnv(key: string): string {
  const value = import.meta.env[key];
  return typeof value === 'string' ? value.trim() : '';
}

const projectId = readEnv('VITE_FIREBASE_PROJECT_ID') || fileConfig.projectId || '';
const resolvedConfig = {
  apiKey: readEnv('VITE_FIREBASE_API_KEY') || fileConfig.apiKey || '',
  authDomain:
    readEnv('VITE_FIREBASE_AUTH_DOMAIN') ||
    fileConfig.authDomain ||
    (projectId ? `${projectId}.firebaseapp.com` : ''),
  projectId,
  storageBucket: readEnv('VITE_FIREBASE_STORAGE_BUCKET') || fileConfig.storageBucket || '',
  messagingSenderId:
    readEnv('VITE_FIREBASE_MESSAGING_SENDER_ID') || fileConfig.messagingSenderId || '',
  appId: readEnv('VITE_FIREBASE_APP_ID') || fileConfig.appId || '',
};

export const FIREBASE_PROJECT_ID = resolvedConfig.projectId;
export const FIRESTORE_DATABASE_ID =
  readEnv('VITE_FIREBASE_DATABASE_ID') || fileConfig.firestoreDatabaseId || '(default)';

export const isFirebaseConfigured = Boolean(
  resolvedConfig.apiKey && resolvedConfig.projectId && resolvedConfig.appId
);

let app: FirebaseApp | null = null;
let firestoreDb: Firestore | null = null;
let firebaseAuth: Auth | null = null;
let provider: GoogleAuthProvider | null = null;

if (isFirebaseConfigured) {
  app = getApps().length > 0 ? getApp() : initializeApp(resolvedConfig);
  firestoreDb = getFirestore(app, FIRESTORE_DATABASE_ID);
  firebaseAuth = getAuth(app);
  void setPersistence(firebaseAuth, browserLocalPersistence).catch(() => {
    // Fallback to Firebase default persistence when storage is restricted
  });
  provider = new GoogleAuthProvider();
  provider.addScope('email');
  provider.addScope('profile');
  provider.setCustomParameters({ prompt: 'select_account' });
}

export const db = firestoreDb;
export const auth = firebaseAuth;
export const googleProvider = provider;

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth?.currentUser?.uid,
      email: auth?.currentUser?.email,
      emailVerified: auth?.currentUser?.emailVerified,
      isAnonymous: auth?.currentUser?.isAnonymous,
      tenantId: auth?.currentUser?.tenantId,
      providerInfo:
        auth?.currentUser?.providerData?.map((p) => ({
          providerId: p.providerId,
          email: p.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection(): Promise<void> {
  if (!db) return;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();
