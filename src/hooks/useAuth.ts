import { useCallback, useEffect, useState } from 'react';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  avatarUrl: string;
  provider: 'email';
}

export interface AuthState {
  isAuthenticated: boolean;
  user: AuthUser | null;
  loading: boolean;
  loggingIn: boolean;
  sendingOtp: boolean;
  verifyingOtp: boolean;
  error: string | null;
  clearError: () => void;
  loginWithPassword: (email: string, password: string) => Promise<boolean>;
  sendEmailOtp: (email: string) => Promise<boolean>;
  verifyEmailOtp: (email: string, code: string) => Promise<boolean>;
  setPassword: (password: string) => Promise<{ ok: boolean; error?: string }>;
  signOut: () => Promise<void>;
  forceSignOut: () => void;
}

const API_BASE = ((import.meta.env.VITE_API_URL as string | undefined) || '')
  .trim()
  .replace(/\/+$/, '');
const AUTH_TIMEOUT_MS = 15_000;

function apiUrl(endpoint: string): string {
  return API_BASE ? `${API_BASE}${endpoint}` : endpoint;
}

async function fetchWithTimeout(input: string, init: RequestInit = {}): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), AUTH_TIMEOUT_MS);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

export function useAuth(): AuthState {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [loggingIn, setLoggingIn] = useState<boolean>(false);
  const [sendingOtp, setSendingOtp] = useState<boolean>(false);
  const [verifyingOtp, setVerifyingOtp] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetchWithTimeout(apiUrl('/api/auth/session'), {
          credentials: 'include',
          headers: { Accept: 'application/json' },
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          authenticated?: boolean;
          user?: AuthUser | null;
        };
        if (active) {
          setUser(data.authenticated && data.user ? data.user : null);
        }
      } catch {
        // Offline or unreachable backend
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const clearError = useCallback(() => setError(null), []);

  const loginWithPassword = useCallback(async (rawEmail: string, password: string): Promise<boolean> => {
    const email = rawEmail.trim().toLowerCase();
    if (!email || !email.includes('@')) {
      setError('Enter a valid email address.');
      return false;
    }
    if (!password) {
      setError('Enter your password.');
      return false;
    }

    setError(null);
    setLoggingIn(true);
    try {
      const res = await fetchWithTimeout(apiUrl('/api/auth/email/login-password'), {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        user?: AuthUser;
        error?: string;
      };
      if (!res.ok || !data.user) {
        setError(data.error || 'Could not sign in. Check your credentials.');
        return false;
      }
      setUser(data.user);
      return true;
    } catch {
      setError('Network error. Please try again.');
      return false;
    } finally {
      setLoggingIn(false);
    }
  }, []);

  const sendEmailOtp = useCallback(async (rawEmail: string): Promise<boolean> => {
    const email = rawEmail.trim().toLowerCase();
    if (!email || !email.includes('@')) {
      setError('Enter your email address first.');
      return false;
    }

    setError(null);
    setSendingOtp(true);
    try {
      const res = await fetchWithTimeout(apiUrl('/api/auth/email/send-otp'), {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok) {
        setError(data.error || 'Could not send verification code.');
        return false;
      }
      return true;
    } catch {
      setError('Network error sending verification code.');
      return false;
    } finally {
      setSendingOtp(false);
    }
  }, []);

  const verifyEmailOtp = useCallback(async (rawEmail: string, rawCode: string): Promise<boolean> => {
    const email = rawEmail.trim().toLowerCase();
    const code = rawCode.replace(/\D/g, '');
    if (code.length !== 6) {
      setError('Enter all 6 digits.');
      return false;
    }

    setError(null);
    setVerifyingOtp(true);
    try {
      const res = await fetchWithTimeout(apiUrl('/api/auth/email/verify-otp'), {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, code }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        user?: AuthUser;
        error?: string;
      };
      if (!res.ok || !data.user) {
        setError(data.error || 'Invalid or expired code.');
        return false;
      }
      setUser(data.user);
      return true;
    } catch {
      setError('Network error verifying code.');
      return false;
    } finally {
      setVerifyingOtp(false);
    }
  }, []);

  const setPassword = useCallback(
    async (password: string): Promise<{ ok: boolean; error?: string }> => {
      if (password.length < 8) {
        return { ok: false, error: 'Password must be at least 8 characters.' };
      }
      try {
        const res = await fetchWithTimeout(apiUrl('/api/auth/password/set'), {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password }),
        });
        const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
        if (!res.ok) {
          return { ok: false, error: data.error || 'Could not save password.' };
        }
        return { ok: true };
      } catch {
        return { ok: false, error: 'Network error while saving password.' };
      }
    },
    []
  );

  const signOut = useCallback(async () => {
    setError(null);
    try {
      await fetchWithTimeout(apiUrl('/api/auth/logout'), {
        method: 'POST',
        credentials: 'include',
      });
    } catch {
      // Clear local session state even if network drops
    }
    setUser(null);
  }, []);

  const forceSignOut = useCallback(() => {
    setUser(null);
    setError('Your session expired. Please sign in again.');
  }, []);

  return {
    isAuthenticated: Boolean(user),
    user,
    loading,
    loggingIn,
    sendingOtp,
    verifyingOtp,
    error,
    clearError,
    loginWithPassword,
    sendEmailOtp,
    verifyEmailOtp,
    setPassword,
    signOut,
    forceSignOut,
  };
}
