begin;

create table if not exists public.agent_runs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  workspace_id uuid null references public.workspaces(id) on delete set null,
  conversation_id uuid null,
  mode text not null default 'coding'
    check (mode in ('coding', 'research', 'automation')),
  title text null,
  instruction text not null,
  status text not null default 'queued'
    check (status in ('queued', 'running', 'waiting_approval', 'completed', 'failed', 'cancelled')),
  progress smallint not null default 0
    check (progress between 0 and 100),
  error text null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  started_at timestamptz null,
  completed_at timestamptz null,
  updated_at timestamptz not null default now()
);

create index if not exists agent_runs_owner_created_idx
  on public.agent_runs (owner_id, created_at desc);

create index if not exists agent_runs_workspace_created_idx
  on public.agent_runs (workspace_id, created_at desc)
  where workspace_id is not null;

create index if not exists agent_runs_active_idx
  on public.agent_runs (status, created_at)
  where status in ('queued', 'running', 'waiting_approval');

create table if not exists public.tool_calls (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.agent_runs(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  sequence integer not null check (sequence >= 0),
  tool_name text not null,
  status text not null default 'pending'
    check (status in ('pending', 'running', 'waiting_approval', 'completed', 'failed', 'cancelled')),
  requires_approval boolean not null default false,
  approval_status text null
    check (approval_status is null or approval_status in ('pending', 'approved', 'rejected')),
  approval_actor_id uuid null references public.profiles(id) on delete set null,
  approval_resolved_at timestamptz null,
  input jsonb not null default '{}'::jsonb,
  input_preview text null,
  output jsonb null,
  output_preview text null,
  error text null,
  started_at timestamptz null,
  completed_at timestamptz null,
  created_at timestamptz not null default now(),
  unique (run_id, sequence)
);

create index if not exists tool_calls_run_sequence_idx
  on public.tool_calls (run_id, sequence);

create index if not exists tool_calls_waiting_approval_idx
  on public.tool_calls (run_id, created_at)
  where status = 'waiting_approval';

create table if not exists public.run_events (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.agent_runs(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  sequence bigint not null,
  event_type text not null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (run_id, sequence)
);

create index if not exists run_events_run_sequence_idx
  on public.run_events (run_id, sequence);

alter table public.agent_runs enable row level security;
alter table public.tool_calls enable row level security;
alter table public.run_events enable row level security;

drop policy if exists agent_runs_owner_read on public.agent_runs;
create policy agent_runs_owner_read
  on public.agent_runs
  for select
  to authenticated
  using (owner_id = (select auth.uid()) or (select private.is_admin()));

drop policy if exists agent_runs_owner_insert on public.agent_runs;
create policy agent_runs_owner_insert
  on public.agent_runs
  for insert
  to authenticated
  with check (owner_id = (select auth.uid()) or (select private.is_admin()));

drop policy if exists agent_runs_owner_cancel on public.agent_runs;
create policy agent_runs_owner_cancel
  on public.agent_runs
  for update
  to authenticated
  using (owner_id = (select auth.uid()) or (select private.is_admin()))
  with check (owner_id = (select auth.uid()) or (select private.is_admin()));

drop policy if exists tool_calls_owner_read on public.tool_calls;
create policy tool_calls_owner_read
  on public.tool_calls
  for select
  to authenticated
  using (owner_id = (select auth.uid()) or (select private.is_admin()));

drop policy if exists run_events_owner_read on public.run_events;
create policy run_events_owner_read
  on public.run_events
  for select
  to authenticated
  using (owner_id = (select auth.uid()) or (select private.is_admin()));

revoke all on public.agent_runs from anon;
revoke all on public.tool_calls from anon;
revoke all on public.run_events from anon;

grant select, insert, update on public.agent_runs to authenticated;
grant select on public.tool_calls to authenticated;
grant select on public.run_events to authenticated;

create or replace function public.next_run_event_sequence(p_run_id uuid)
returns bigint
language sql
security definer
set search_path = ''
as $$
  select coalesce(max(sequence), 0) + 1
  from public.run_events
  where run_id = p_run_id;
$$;

revoke all on function public.next_run_event_sequence(uuid)
  from public, anon, authenticated;
grant execute on function public.next_run_event_sequence(uuid)
  to service_role;

commit;
