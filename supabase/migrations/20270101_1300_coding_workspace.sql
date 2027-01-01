-- Per-member coding workspace files, immutable version snapshots, and richer agent runs.
create table if not exists public.coding_files (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  path text not null,
  content text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, workspace_id, path)
);

create index if not exists coding_files_owner_workspace_idx
  on public.coding_files (owner_id, workspace_id, path);

create table if not exists public.coding_file_versions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  version integer not null check (version > 0),
  label text not null default '',
  reason text not null default 'save',
  files jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  unique (owner_id, workspace_id, version)
);

create index if not exists coding_file_versions_owner_workspace_idx
  on public.coding_file_versions (owner_id, workspace_id, version desc);

alter table public.coding_files enable row level security;
alter table public.coding_file_versions enable row level security;

drop policy if exists coding_files_own on public.coding_files;
create policy coding_files_own on public.coding_files
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

drop policy if exists coding_file_versions_own on public.coding_file_versions;
create policy coding_file_versions_own on public.coding_file_versions
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

revoke all on table public.coding_files from anon;
revoke all on table public.coding_file_versions from anon;
grant select, insert, update, delete on table public.coding_files to authenticated;
grant select, insert, update, delete on table public.coding_file_versions to authenticated;

-- Agent runs now carry the chosen model, the final summary and the live preview report.
alter table public.coding_agent_runs add column if not exists model text;
alter table public.coding_agent_runs add column if not exists summary text;
alter table public.coding_agent_runs add column if not exists preview jsonb not null default '{}'::jsonb;

-- Stop writes status = 'cancelled'; the first check constraint did not allow it.
alter table public.coding_agent_runs drop constraint if exists coding_agent_runs_status_check;
alter table public.coding_agent_runs add constraint coding_agent_runs_status_check
  check (status in ('running','green','failed','nochange','needs-approval','cancelled'));
