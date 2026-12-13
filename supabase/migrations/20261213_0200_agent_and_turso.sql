-- Coding agent steps and the per-member Turso connection.
create table if not exists public.coding_agent_runs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid not null,
  repo text not null,
  branch text not null,
  request text not null,
  status text not null default 'running' check (status in ('running','green','failed','nochange','needs-approval')),
  reason text,
  steps jsonb not null default '[]'::jsonb,
  pr_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists coding_agent_runs_owner_idx on public.coding_agent_runs (owner_id, created_at desc);

create table if not exists public.member_turso (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  url text not null,
  encrypted_token text not null,
  token_end text not null,
  status text not null default 'inactive',
  last_tested_at timestamptz,
  last_error text,
  created_at timestamptz not null default now()
);

alter table public.coding_agent_runs enable row level security;
alter table public.member_turso enable row level security;

drop policy if exists coding_agent_runs_own on public.coding_agent_runs;
create policy coding_agent_runs_own on public.coding_agent_runs for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

drop policy if exists member_turso_own on public.member_turso;
create policy member_turso_own on public.member_turso for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
alter table public.coding_agent_runs add column if not exists edits jsonb not null default '[]'::jsonb;
