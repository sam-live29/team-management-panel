-- Run once in your Supabase Dashboard -> SQL Editor.
-- Both tables enable Row Level Security with no public anon policies:
-- only your server-side Vercel/Express API using SUPABASE_SECRET_KEY accesses them.

create table if not exists public.workspace_store (
  id text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.workspace_store enable row level security;

create table if not exists public.app_users (
  id text primary key,
  email text not null unique,
  name text not null default '',
  avatar_url text not null default '',
  provider text not null,
  password_hash text,
  last_login_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

alter table public.app_users add column if not exists password_hash text;
alter table public.app_users enable row level security;

revoke all on table public.workspace_store from anon, authenticated;
revoke all on table public.app_users from anon, authenticated;

