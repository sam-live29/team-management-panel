import React, { Component, createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { auth, googleProvider, isFirebaseConfigured } from '../lib/firebase';

export interface FirebaseContextValue {
  isConfigured: boolean;
  authReady: boolean;
  user: User | null;
  signingIn: boolean;
  error: string | null;
  clearError: () => void;
  signInWithGoogle: () => Promise<boolean>;
  signOutFirebase: () => Promise<void>;
}

const FirebaseContext = createContext<FirebaseContextValue>({
  isConfigured: false,
  authReady: false,
  user: null,
  signingIn: false,
  error: null,
  clearError: () => {},
  signInWithGoogle: async () => false,
  signOutFirebase: async () => {},
});

export function useFirebase(): FirebaseContextValue {
  return useContext(FirebaseContext);
}

function formatGoogleAuthError(code: string): string {
  const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
  switch (code) {
    case 'auth/unauthorized-domain':
      return `Google Sign-In is not authorized for ${host}. Add it under Firebase Console → Authentication → Settings → Authorized domains.`;
    case 'auth/operation-not-allowed':
      return 'Google Sign-In is disabled in Firebase Console. Enable the Google provider under Authentication → Sign-in method.';
    case 'auth/popup-blocked':
      return 'Sign-in popup was blocked by your browser. Allow pop-ups for this site and try again.';
    case 'auth/invalid-api-key':
    case 'auth/configuration-not-found':
    case 'auth/app-not-authorized':
    case 'auth/invalid-project-id':
      return 'Firebase Authentication configuration is invalid. Verify your VITE_FIREBASE_* environment variables.';
    case 'auth/network-request-failed':
      return 'Network error while connecting to Google. Check your connection and try again.';
    case 'auth/user-disabled':
      return 'This account has been disabled in Firebase Authentication.';
    case 'auth/account-exists-with-different-credential':
      return 'An account already exists with this email using a different sign-in method.';
    case 'auth/too-many-requests':
      return 'Too many sign-in attempts. Please wait a moment and try again.';
    default:
      return code
        ? `Could not sign in with Google (${code.replace(/^auth\//, '')}). Please try again.`
        : 'Could not sign in with Google. Please try again.';
  }
}

export function FirebaseProvider({ children }: { children: React.ReactNode }) {
  const [authReady, setAuthReady] = useState(!isFirebaseConfigured);
  const [user, setUser] = useState<User | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!auth) {
      setAuthReady(true);
      return;
    }
    const unsubscribe = onAuthStateChanged(
      auth,
      (nextUser) => {
        setUser(nextUser);
        setAuthReady(true);
      },
      () => {
        setAuthReady(true);
      }
    );
    return unsubscribe;
  }, []);

  const clearError = useCallback(() => setError(null), []);

  const signInWithGoogle = useCallback(async (): Promise<boolean> => {
    if (!auth || !googleProvider) {
      setError('Firebase is not configured.');
      return false;
    }
    setError(null);
    setSigningIn(true);
    try {
      await signInWithPopup(auth, googleProvider);
      return true;
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return false;
      }
      console.error('[firebase-auth] Google sign-in failed:', code || 'unknown');
      setError(formatGoogleAuthError(code));
      return false;
    } finally {
      setSigningIn(false);
    }
  }, []);

  const signOutFirebase = useCallback(async (): Promise<void> => {
    setError(null);
    if (!auth) return;
    try {
      await signOut(auth);
    } catch {
      // Ignore network sign-out errors
    }
  }, []);

  return (
    <FirebaseContext.Provider
      value={{
        isConfigured: isFirebaseConfigured,
        authReady,
        user,
        signingIn,
        error,
        clearError,
        signInWithGoogle,
        signOutFirebase,
      }}
    >
      {children}
    </FirebaseContext.Provider>
  );
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class FirebaseErrorBoundary extends Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected error occurred.',
    };
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen w-screen flex-col items-center justify-center bg-[var(--bg-canvas)] px-6 text-center text-[var(--fg-primary)]">
          <div className="max-w-md space-y-3 rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] p-6">
            <h1 className="font-display text-[16px] font-semibold">Something went wrong</h1>
            <p className="text-[12.5px] text-[var(--fg-secondary)]">
              A database or rendering error occurred. Refresh the page to continue.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-2 inline-flex h-8 items-center justify-center rounded-md bg-[var(--btn-primary-bg)] px-3 text-[12px] font-medium text-[var(--btn-primary-fg)] hover:bg-[var(--btn-primary-hover)]"
            >
              Reload
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
