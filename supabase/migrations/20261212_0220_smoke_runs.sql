-- Result of one smoke run of the panel buttons. The owner sees the last runs in the health tab.
create table if not exists public.smoke_runs (
  id uuid primary key default gen_random_uuid(),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  target text not null default 'web',
  passed integer not null default 0,
  failed integer not null default 0,
  results jsonb not null default '[]'::jsonb,
  actor_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists smoke_runs_created_idx on public.smoke_runs (created_at desc);

alter table public.smoke_runs enable row level security;

drop policy if exists "smoke_runs_admin_read" on public.smoke_runs;
create policy "smoke_runs_admin_read" on public.smoke_runs
  for select to authenticated
  using ((select private.is_admin()));
