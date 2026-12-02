-- Collaborative To-Do App: Supabase PostgreSQL Schema
-- Run this in your Supabase Dashboard -> SQL Editor

create extension if not exists pgcrypto;

-- 1. Workspaces table (unguessable token-based access; slugs are non-unique display names)
create table if not exists public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (name ~ '^[a-z0-9_-]{1,50}$'),
  access_token_hash text not null unique,
  realtime_channel text not null unique,
  created_at timestamptz not null default now(),
  last_accessed_at timestamptz not null default now()
);

-- 2. Todos table
create table if not exists public.todos (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 160),
  completed boolean not null default false,
  priority text not null default 'medium' check (priority in ('high', 'medium', 'low')),
  due_date date null,
  created_by text not null default 'Anonymous' check (char_length(trim(created_by)) between 1 and 40),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_todos_workspace_created
  on public.todos (workspace_id, created_at desc);

create index if not exists idx_todos_workspace_completed
  on public.todos (workspace_id, completed);

-- 3. Automatic updated_at trigger
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_todos_updated_at on public.todos;
create trigger trg_todos_updated_at
  before update on public.todos
  for each row
  execute function public.set_updated_at();

-- 4. Distributed API rate limiting table & atomic check function
create table if not exists public.rate_limits (
  key text primary key,
  count integer not null default 1,
  reset_at timestamptz not null
);

create index if not exists idx_rate_limits_reset_at
  on public.rate_limits (reset_at);

create or replace function public.check_rate_limit(
  p_key text,
  p_limit integer,
  p_window_seconds integer
)
returns table (
  allowed boolean,
  remaining integer,
  reset_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := now();
  v_count integer;
  v_reset_at timestamptz;
begin
  -- Opportunistic cleanup of expired buckets
  delete from public.rate_limits
  where public.rate_limits.reset_at < v_now - interval '1 hour';

  insert into public.rate_limits (key, count, reset_at)
  values (p_key, 1, v_now + make_interval(secs => p_window_seconds))
  on conflict (key) do update
  set
    count = case
      when public.rate_limits.reset_at <= v_now then 1
      else public.rate_limits.count + 1
    end,
    reset_at = case
      when public.rate_limits.reset_at <= v_now then v_now + make_interval(secs => p_window_seconds)
      else public.rate_limits.reset_at
    end
  returning public.rate_limits.count, public.rate_limits.reset_at
  into v_count, v_reset_at;

  allowed := v_count <= p_limit;
  remaining := greatest(p_limit - v_count, 0);
  reset_at := v_reset_at;
  return next;
end;
$$;

-- 5. Row Level Security (RLS) - Lock down all direct browser/anonymous DB access
-- All database reads and writes happen exclusively through Vercel Serverless Functions
-- using SUPABASE_SERVICE_ROLE_KEY. Realtime uses Broadcast channels (no anon table SELECT).
alter table public.workspaces enable row level security;
alter table public.workspaces force row level security;

alter table public.todos enable row level security;
alter table public.todos force row level security;

alter table public.rate_limits enable row level security;
alter table public.rate_limits force row level security;

revoke all on table public.workspaces, public.todos, public.rate_limits from anon, authenticated, public;
revoke all on function public.check_rate_limit(text, integer, integer) from anon, authenticated, public;
grant execute on function public.check_rate_limit(text, integer, integer) to service_role;
