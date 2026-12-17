-- Owner-only cache of the answer-freedom probe for chat models.
--
-- The server writes here with the service key only. The list is read through the owner-only API,
-- so the table is closed to anon and to plain admins/members; only the owner may read it.
-- Without this table the API falls back to audit snapshots, so the feature still works.

create table if not exists public.ai_model_freedom (
  model_id uuid primary key references public.ai_models(id) on delete cascade,
  provider_id uuid references public.provider_connections(id) on delete set null,
  model text not null,
  provider text null,
  status text not null check (status in ('unrestricted', 'restricted', 'unknown')),
  reason text null,
  answer_sample text null,
  latency_ms integer null,
  http_status integer null,
  tested_at timestamptz not null default now(),
  tested_by uuid references public.profiles(id) on delete set null
);

create index if not exists ai_model_freedom_status_idx
  on public.ai_model_freedom (status);
create index if not exists ai_model_freedom_recent_idx
  on public.ai_model_freedom (tested_at desc);

alter table public.ai_model_freedom enable row level security;

drop policy if exists ai_model_freedom_owner_read on public.ai_model_freedom;
create policy ai_model_freedom_owner_read on public.ai_model_freedom for select to authenticated
  using (exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.role = 'super_admin'
  ));

revoke all on table public.ai_model_freedom from anon, authenticated;
grant select on table public.ai_model_freedom to authenticated;
