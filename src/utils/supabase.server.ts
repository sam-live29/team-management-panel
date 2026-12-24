import {
  createServerClient,
  parseCookieHeader,
  serializeCookieHeader,
} from '@supabase/ssr';
import {
  createAdminClient,
  createContextClient,
  resolveEnv,
  verifyAuth,
} from '@supabase/server/core';
import type { Request, Response } from 'express';

function getSupabaseUrl(): string {
  return (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
}

function getSupabasePublishableKey(): string {
  return (
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    ''
  ).trim();
}

export function isSupabaseConfigured(): boolean {
  return Boolean(getSupabaseUrl() && getSupabasePublishableKey());
}

export function getSupabaseServerEnvStatus() {
  const { data: env, error } = resolveEnv();
  return {
    configured: isSupabaseConfigured(),
    serverEnvResolved: !error && Boolean(env),
    secretKeyConfigured: Boolean(process.env.SUPABASE_SECRET_KEY?.trim()),
    jwksConfigured: Boolean(
      process.env.SUPABASE_JWKS_URL?.trim() || getSupabaseUrl()
    ),
  };
}

/**
 * Converts an Express request's headers into a Web API Request for @supabase/server/core helpers.
 */
export function toWebRequest(req: Request): globalThis.Request {
  const protocol = req.protocol || 'http';
  const host = req.headers.host || 'localhost:3000';
  const url = `${protocol}://${host}${req.originalUrl || req.url}`;
  const headers = new Headers();

  for (const [key, value] of Object.entries(req.headers)) {
    if (Array.isArray(value)) {
      value.forEach((v) => headers.append(key, v));
    } else if (typeof value === 'string') {
      headers.set(key, value);
    }
  }

  return new Request(url, { method: req.method, headers });
}

/**
 * Verifies an incoming Express request using @supabase/server/core and SUPABASE_JWKS_URL.
 */
export async function verifySupabaseRequestAuth(req: Request) {
  return verifyAuth(toWebRequest(req), { auth: 'user' });
}

/**
 * Creates a request-scoped Supabase client enforcing Row-Level Security via @supabase/server/core.
 */
export function createSupabaseContextClient(token?: string) {
  return createContextClient(token ? { auth: { token } } : undefined);
}

/**
 * Creates a server-only admin Supabase client bypassing RLS. Requires SUPABASE_SECRET_KEY.
 */
export function createSupabaseAdminClient() {
  if (!process.env.SUPABASE_SECRET_KEY?.trim()) {
    throw new Error(
      'Missing SUPABASE_SECRET_KEY. Set the unmasked secret key in your server environment.'
    );
  }
  return createAdminClient();
}

/**
 * Creates a per-request Supabase SSR client wired to Express request/response cookies.
 */
export function createSupabaseServerClient(req: Request, res: Response) {
  const supabaseUrl = getSupabaseUrl();
  const supabaseKey = getSupabasePublishableKey();

  if (!supabaseUrl || !supabaseKey) {
    throw new Error(
      'Missing SUPABASE_URL / VITE_SUPABASE_URL or publishable key environment variables.'
    );
  }

  return createServerClient(supabaseUrl, supabaseKey, {
    cookies: {
      getAll() {
        return parseCookieHeader(req.headers.cookie ?? '').map(({ name, value }) => ({
          name,
          value: value ?? '',
        }));
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value, options }) => {
          res.append('Set-Cookie', serializeCookieHeader(name, value, options));
        });
      },
    },
  });
}
