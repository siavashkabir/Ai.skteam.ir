begin;

create table if not exists public.media_job_outputs (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.media_jobs(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('image', 'video', 'music', 'lyrics', 'project')),
  storage_path text not null,
  mime_type text not null,
  size_bytes bigint null check (size_bytes is null or size_bytes >= 0),
  duration_seconds numeric null check (duration_seconds is null or duration_seconds >= 0),
  width integer null check (width is null or width > 0),
  height integer null check (height is null or height > 0),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists media_job_outputs_job_idx
  on public.media_job_outputs(job_id, created_at);

create table if not exists public.media_job_events (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.media_jobs(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  sequence bigint not null,
  event_type text not null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique(job_id, sequence)
);

create index if not exists media_job_events_job_idx
  on public.media_job_events(job_id, sequence);

alter table public.media_job_outputs enable row level security;
alter table public.media_job_events enable row level security;

drop policy if exists media_outputs_owner_read on public.media_job_outputs;
create policy media_outputs_owner_read on public.media_job_outputs
  for select to authenticated
  using (owner_id = (select auth.uid()) or (select private.is_admin()));

drop policy if exists media_events_owner_read on public.media_job_events;
create policy media_events_owner_read on public.media_job_events
  for select to authenticated
  using (owner_id = (select auth.uid()) or (select private.is_admin()));

revoke all on public.media_job_outputs from anon;
revoke all on public.media_job_events from anon;
grant select on public.media_job_outputs to authenticated;
grant select on public.media_job_events to authenticated;

create or replace function public.append_media_job_event(
  p_job_id uuid,
  p_event_type text,
  p_payload jsonb default '{}'::jsonb
)
returns public.media_job_events
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
  v_sequence bigint;
  v_event public.media_job_events;
begin
  select owner_id into v_owner
  from public.media_jobs
  where id = p_job_id
  for update;

  if v_owner is null then
    raise exception 'MEDIA_JOB_NOT_FOUND';
  end if;

  select coalesce(max(sequence), 0) + 1 into v_sequence
  from public.media_job_events
  where job_id = p_job_id;

  insert into public.media_job_events(job_id, owner_id, sequence, event_type, payload)
  values (p_job_id, v_owner, v_sequence, p_event_type, coalesce(p_payload, '{}'::jsonb))
  returning * into v_event;

  return v_event;
end;
$$;

revoke all on function public.append_media_job_event(uuid, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.append_media_job_event(uuid, text, jsonb)
  to service_role;

commit;
