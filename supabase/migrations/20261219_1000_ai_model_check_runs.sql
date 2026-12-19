-- Background runs of the owner-only "check unrestricted models" operation.
--
-- The run row is the source of truth: the page starts a run, polls it, and can close at any time.
-- The five-minute cron reads the latest running row, checks the next batch of model ids, saves the
-- results and updates the counters until the run is completed.
--
-- Without this table the API keeps the run in audit_logs (action owner.unrestricted_models.run),
-- so the feature works even before this migration is applied.

create table if not exists public.ai_model_check_runs (
  id uuid primary key default gen_random_uuid(),
  status text not null check (status in ('running', 'completed', 'failed', 'cancelled')),
  force boolean not null default true,
  total integer not null default 0,
  done integer not null default 0,
  remaining_ids jsonb not null default '[]'::jsonb,
  actor_id uuid references public.profiles(id) on delete set null,
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz null,
  error text null
);

create index if not exists ai_model_check_runs_started_idx
  on public.ai_model_check_runs (started_at desc);
create index if not exists ai_model_check_runs_status_idx
  on public.ai_model_check_runs (status);

alter table public.ai_model_check_runs enable row level security;
revoke all on table public.ai_model_check_runs from anon, authenticated;
