-- Background runs of the owner-only "test models" page.
--
-- The page starts a run and polls it; the five-minute cron reads the newest running row, tests the
-- next bounded batch of model ids, stores each real result in ai_model_tests and updates the
-- counters until the run is completed, even when the browser is closed.
--
-- Without this table the API keeps the run in audit_logs (action owner.model_test.run), so the
-- feature works before this migration is applied.

create table if not exists public.ai_model_test_runs (
  id uuid primary key default gen_random_uuid(),
  status text not null check (status in ('running', 'completed', 'failed', 'cancelled')),
  total integer not null default 0,
  done integer not null default 0,
  remaining_ids jsonb not null default '[]'::jsonb,
  actor_id uuid references public.profiles(id) on delete set null,
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz null,
  error text null
);

create index if not exists ai_model_test_runs_started_idx
  on public.ai_model_test_runs (started_at desc);
create index if not exists ai_model_test_runs_status_idx
  on public.ai_model_test_runs (status);

alter table public.ai_model_test_runs enable row level security;
revoke all on table public.ai_model_test_runs from anon, authenticated;
