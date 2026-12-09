begin;

create table if not exists public.payment_attempts (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.payment_orders(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  gateway text not null,
  status text not null default 'created'
    check (status in ('created', 'redirected', 'verifying', 'succeeded', 'failed', 'cancelled')),
  authority text null,
  reference_id text null,
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null,
  request_payload jsonb not null default '{}'::jsonb,
  response_payload jsonb not null default '{}'::jsonb,
  error_code text null,
  error_message text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  verified_at timestamptz null
);

create index if not exists payment_attempts_order_idx
  on public.payment_attempts(order_id, created_at desc);

create unique index if not exists payment_attempts_authority_unique
  on public.payment_attempts(gateway, authority)
  where authority is not null;

create table if not exists public.payment_webhook_events (
  id uuid primary key default gen_random_uuid(),
  gateway text not null,
  external_event_id text not null,
  signature_hash text null,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'received'
    check (status in ('received', 'processed', 'ignored', 'failed')),
  error text null,
  received_at timestamptz not null default now(),
  processed_at timestamptz null,
  unique(gateway, external_event_id)
);

create index if not exists payment_webhook_events_received_idx
  on public.payment_webhook_events(received_at desc);

alter table public.payment_attempts enable row level security;
alter table public.payment_webhook_events enable row level security;

drop policy if exists payment_attempts_owner_read on public.payment_attempts;
create policy payment_attempts_owner_read on public.payment_attempts
  for select to authenticated
  using (owner_id = (select auth.uid()) or (select private.is_admin()));

drop policy if exists payment_webhooks_admin_read on public.payment_webhook_events;
create policy payment_webhooks_admin_read on public.payment_webhook_events
  for select to authenticated
  using ((select private.is_admin()));

revoke all on public.payment_attempts from anon;
revoke all on public.payment_webhook_events from anon;

grant select on public.payment_attempts to authenticated;
grant select on public.payment_webhook_events to authenticated;

commit;
