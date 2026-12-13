-- Coding runs use GitHub Actions as the runner; approvals guard sensitive actions.
create table if not exists public.coding_runs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid not null,
  repo text not null,
  branch text not null,
  command text not null,
  gh_run_id bigint,
  status text not null default 'queued',
  conclusion text,
  lines jsonb not null default '[]'::jsonb,
  changed_files jsonb not null default '[]'::jsonb,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists coding_runs_owner_idx on public.coding_runs (owner_id, created_at desc);

create table if not exists public.coding_approvals (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid not null,
  repo text not null,
  action text not null,
  path text,
  branch text,
  reason text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create index if not exists coding_approvals_owner_idx on public.coding_approvals (owner_id, status, created_at desc);

alter table public.coding_runs enable row level security;
alter table public.coding_approvals enable row level security;

drop policy if exists coding_runs_own on public.coding_runs;
create policy coding_runs_own on public.coding_runs for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

drop policy if exists coding_approvals_own on public.coding_approvals;
create policy coding_approvals_own on public.coding_approvals for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
