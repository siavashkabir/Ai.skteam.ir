begin;

create table if not exists public.media_jobs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  workspace_id uuid null references public.workspaces(id) on delete set null,
  kind text not null
    check (kind in ('image.generate', 'image.edit', 'video.generate', 'music.generate')),
  status text not null default 'queued'
    check (status in ('queued', 'reserved', 'running', 'succeeded', 'failed', 'cancelled')),
  idempotency_key text not null,
  prompt text null,
  params jsonb not null default '{}'::jsonb,
  reservation_id uuid null references public.credit_reservations(id) on delete set null,
  estimated_credits bigint not null default 0 check (estimated_credits >= 0),
  actual_credits bigint not null default 0 check (actual_credits >= 0),
  progress integer not null default 0 check (progress between 0 and 100),
  output_paths jsonb not null default '[]'::jsonb,
  error text null,
  started_at timestamptz null,
  completed_at timestamptz null,
  created_at timestamptz not null default now(),
  unique (owner_id, idempotency_key)
);

create index if not exists media_jobs_owner_idx
  on public.media_jobs (owner_id, created_at desc);

create index if not exists media_jobs_status_idx
  on public.media_jobs (status, created_at)
  where status in ('queued', 'reserved', 'running');

alter table public.media_jobs enable row level security;

drop policy if exists media_jobs_owner_read on public.media_jobs;
create policy media_jobs_owner_read on public.media_jobs
  for select to authenticated
  using (owner_id = (select auth.uid()) or (select private.is_admin()));

drop policy if exists media_jobs_owner_insert on public.media_jobs;
create policy media_jobs_owner_insert on public.media_jobs
  for insert to authenticated
  with check (owner_id = (select auth.uid()));

revoke all on public.media_jobs from anon;
grant select, insert on public.media_jobs to authenticated;

commit;
