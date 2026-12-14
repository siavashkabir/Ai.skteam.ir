-- Results of the model test page: one row per test call.
--
-- The server writes here with the service key only. The page reads it with the admin session, so
-- the table is readable by an authenticated admin and closed to everyone else.

create table if not exists public.ai_model_tests (
  id uuid primary key default gen_random_uuid(),
  model_id uuid references public.ai_models(id) on delete set null,
  provider_id uuid references public.provider_connections(id) on delete set null,
  model text not null,
  provider text null,
  ok boolean not null default false,
  http_status integer null,
  error_code text null,
  latency_ms integer null,
  answer_sample text null,
  tested_at timestamptz not null default now(),
  tested_by uuid references public.profiles(id) on delete set null
);

create index if not exists ai_model_tests_model_recent_idx
  on public.ai_model_tests (model_id, tested_at desc);
create index if not exists ai_model_tests_recent_idx
  on public.ai_model_tests (tested_at desc);

alter table public.ai_model_tests enable row level security;

drop policy if exists ai_model_tests_admin_read on public.ai_model_tests;
create policy ai_model_tests_admin_read on public.ai_model_tests for select to authenticated
  using (exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.role in ('admin', 'super_admin')
  ));

revoke all on table public.ai_model_tests from anon, authenticated;
grant select on table public.ai_model_tests to authenticated;
