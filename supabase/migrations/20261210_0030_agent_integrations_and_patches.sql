begin;

create table if not exists public.workspace_integrations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  provider text not null check (provider in ('github', 'gitlab', 'supabase', 'turso')),
  label text not null,
  status text not null default 'inactive'
    check (status in ('inactive', 'active', 'invalid', 'error')),
  encrypted_secret text null,
  config jsonb not null default '{}'::jsonb,
  last_tested_at timestamptz null,
  last_error text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, provider, label)
);

create index if not exists workspace_integrations_workspace_idx
  on public.workspace_integrations (workspace_id, provider);

create table if not exists public.agent_patches (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.agent_runs(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  workspace_id uuid null references public.workspaces(id) on delete set null,
  title text not null,
  base_ref text null,
  target_branch text null,
  status text not null default 'proposed'
    check (status in ('proposed', 'approved', 'rejected', 'applied', 'failed')),
  summary text null,
  diff_text text not null,
  file_count integer not null default 0 check (file_count >= 0),
  additions integer not null default 0 check (additions >= 0),
  deletions integer not null default 0 check (deletions >= 0),
  approved_by uuid null references public.profiles(id) on delete set null,
  approved_at timestamptz null,
  applied_at timestamptz null,
  error text null,
  created_at timestamptz not null default now()
);

create index if not exists agent_patches_run_idx
  on public.agent_patches (run_id, created_at);

create table if not exists public.agent_artifacts (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.agent_runs(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  workspace_id uuid null references public.workspaces(id) on delete set null,
  kind text not null
    check (kind in ('analysis', 'patch', 'file', 'report', 'commit', 'pull_request')),
  name text not null,
  mime_type text null,
  storage_path text null,
  content_text text null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists agent_artifacts_run_idx
  on public.agent_artifacts (run_id, created_at);

alter table public.workspace_integrations enable row level security;
alter table public.agent_patches enable row level security;
alter table public.agent_artifacts enable row level security;

drop policy if exists workspace_integrations_owner_select on public.workspace_integrations;
create policy workspace_integrations_owner_select
  on public.workspace_integrations
  for select
  to authenticated
  using (owner_id = (select auth.uid()) or (select private.is_admin()));

drop policy if exists workspace_integrations_owner_insert on public.workspace_integrations;
create policy workspace_integrations_owner_insert
  on public.workspace_integrations
  for insert
  to authenticated
  with check (owner_id = (select auth.uid()) or (select private.is_admin()));

drop policy if exists workspace_integrations_owner_update on public.workspace_integrations;
create policy workspace_integrations_owner_update
  on public.workspace_integrations
  for update
  to authenticated
  using (owner_id = (select auth.uid()) or (select private.is_admin()))
  with check (owner_id = (select auth.uid()) or (select private.is_admin()));

drop policy if exists workspace_integrations_owner_delete on public.workspace_integrations;
create policy workspace_integrations_owner_delete
  on public.workspace_integrations
  for delete
  to authenticated
  using (owner_id = (select auth.uid()) or (select private.is_admin()));

drop policy if exists agent_patches_owner_select on public.agent_patches;
create policy agent_patches_owner_select
  on public.agent_patches
  for select
  to authenticated
  using (owner_id = (select auth.uid()) or (select private.is_admin()));

drop policy if exists agent_patches_owner_update on public.agent_patches;
create policy agent_patches_owner_update
  on public.agent_patches
  for update
  to authenticated
  using (owner_id = (select auth.uid()) or (select private.is_admin()))
  with check (owner_id = (select auth.uid()) or (select private.is_admin()));

drop policy if exists agent_artifacts_owner_select on public.agent_artifacts;
create policy agent_artifacts_owner_select
  on public.agent_artifacts
  for select
  to authenticated
  using (owner_id = (select auth.uid()) or (select private.is_admin()));

revoke all on public.workspace_integrations from anon;
revoke all on public.agent_patches from anon;
revoke all on public.agent_artifacts from anon;

grant select, insert, update, delete on public.workspace_integrations to authenticated;
grant select, update on public.agent_patches to authenticated;
grant select on public.agent_artifacts to authenticated;

commit;
