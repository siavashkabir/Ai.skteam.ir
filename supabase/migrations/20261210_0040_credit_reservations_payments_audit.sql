begin;

create table if not exists public.credit_accounts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique references public.profiles(id) on delete cascade,
  balance bigint not null default 0 check (balance >= 0),
  reserved bigint not null default 0 check (reserved >= 0),
  lifetime_purchased bigint not null default 0 check (lifetime_purchased >= 0),
  lifetime_consumed bigint not null default 0 check (lifetime_consumed >= 0),
  currency text not null default 'CREDIT',
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  check (reserved <= balance)
);

create table if not exists public.credit_reservations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  run_id uuid null references public.agent_runs(id) on delete set null,
  idempotency_key text not null,
  amount bigint not null check (amount > 0),
  captured_amount bigint not null default 0 check (captured_amount >= 0),
  status text not null default 'active'
    check (status in ('active', 'captured', 'released', 'expired', 'failed')),
  reason text not null,
  metadata jsonb not null default '{}'::jsonb,
  expires_at timestamptz not null,
  captured_at timestamptz null,
  released_at timestamptz null,
  created_at timestamptz not null default now(),
  unique (owner_id, idempotency_key),
  check (captured_amount <= amount)
);

create index if not exists credit_reservations_owner_status_idx
  on public.credit_reservations (owner_id, status, created_at desc);

create index if not exists credit_reservations_expiry_idx
  on public.credit_reservations (expires_at)
  where status = 'active';

create table if not exists public.credit_ledger (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  account_id uuid not null references public.credit_accounts(id) on delete cascade,
  reservation_id uuid null references public.credit_reservations(id) on delete set null,
  order_id uuid null,
  kind text not null
    check (kind in ('purchase', 'admin_adjustment', 'reservation', 'capture', 'release', 'refund', 'expiry')),
  amount bigint not null,
  balance_after bigint not null check (balance_after >= 0),
  reserved_after bigint not null check (reserved_after >= 0),
  description text null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists credit_ledger_owner_created_idx
  on public.credit_ledger (owner_id, created_at desc);

create table if not exists public.payment_orders (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  package_code text not null,
  credits bigint not null check (credits > 0),
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null default 'IRR',
  gateway text not null default 'manual',
  status text not null default 'pending'
    check (status in ('pending', 'redirected', 'paid', 'rejected', 'cancelled', 'refunded')),
  authority text null,
  reference_id text null,
  callback_token text not null unique,
  idempotency_key text not null,
  metadata jsonb not null default '{}'::jsonb,
  paid_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, idempotency_key)
);

create index if not exists payment_orders_owner_created_idx
  on public.payment_orders (owner_id, created_at desc);

create unique index if not exists payment_orders_gateway_reference_idx
  on public.payment_orders (gateway, reference_id)
  where reference_id is not null;

create table if not exists public.audit_events (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid null references public.profiles(id) on delete set null,
  owner_id uuid null references public.profiles(id) on delete set null,
  workspace_id uuid null references public.workspaces(id) on delete set null,
  event_type text not null,
  resource_type text not null,
  resource_id text null,
  request_id text null,
  ip_hash text null,
  user_agent text null,
  outcome text not null default 'success'
    check (outcome in ('success', 'denied', 'failure')),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists audit_events_created_idx
  on public.audit_events (created_at desc);

create index if not exists audit_events_actor_created_idx
  on public.audit_events (actor_id, created_at desc);

create index if not exists audit_events_type_created_idx
  on public.audit_events (event_type, created_at desc);

alter table public.credit_accounts enable row level security;
alter table public.credit_reservations enable row level security;
alter table public.credit_ledger enable row level security;
alter table public.payment_orders enable row level security;
alter table public.audit_events enable row level security;

drop policy if exists credit_accounts_owner_read on public.credit_accounts;
create policy credit_accounts_owner_read
  on public.credit_accounts
  for select
  to authenticated
  using (owner_id = (select auth.uid()) or (select private.is_admin()));

drop policy if exists reservations_owner_read on public.credit_reservations;
create policy reservations_owner_read
  on public.credit_reservations
  for select
  to authenticated
  using (owner_id = (select auth.uid()) or (select private.is_admin()));

drop policy if exists ledger_owner_read on public.credit_ledger;
create policy ledger_owner_read
  on public.credit_ledger
  for select
  to authenticated
  using (owner_id = (select auth.uid()) or (select private.is_admin()));

drop policy if exists payment_orders_owner_read on public.payment_orders;
create policy payment_orders_owner_read
  on public.payment_orders
  for select
  to authenticated
  using (owner_id = (select auth.uid()) or (select private.is_admin()));

drop policy if exists payment_orders_owner_insert on public.payment_orders;
create policy payment_orders_owner_insert
  on public.payment_orders
  for insert
  to authenticated
  with check (owner_id = (select auth.uid()) or (select private.is_admin()));

drop policy if exists audit_events_admin_read on public.audit_events;
create policy audit_events_admin_read
  on public.audit_events
  for select
  to authenticated
  using ((select private.is_admin()));

revoke all on public.credit_accounts from anon;
revoke all on public.credit_reservations from anon;
revoke all on public.credit_ledger from anon;
revoke all on public.payment_orders from anon;
revoke all on public.audit_events from anon;

grant select on public.credit_accounts to authenticated;
grant select on public.credit_reservations to authenticated;
grant select on public.credit_ledger to authenticated;
grant select, insert on public.payment_orders to authenticated;
grant select on public.audit_events to authenticated;

create or replace function public.reserve_credits(
  p_owner_id uuid,
  p_run_id uuid,
  p_idempotency_key text,
  p_amount bigint,
  p_reason text,
  p_ttl_seconds integer default 1800,
  p_metadata jsonb default '{}'::jsonb
)
returns public.credit_reservations
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account public.credit_accounts;
  v_existing public.credit_reservations;
  v_reservation public.credit_reservations;
begin
  if p_amount <= 0 then
    raise exception 'INVALID_RESERVATION_AMOUNT';
  end if;

  select *
  into v_existing
  from public.credit_reservations
  where owner_id = p_owner_id
    and idempotency_key = p_idempotency_key;

  if found then
    return v_existing;
  end if;

  insert into public.credit_accounts (owner_id)
  values (p_owner_id)
  on conflict (owner_id) do nothing;

  select *
  into v_account
  from public.credit_accounts
  where owner_id = p_owner_id
  for update;

  if (v_account.balance - v_account.reserved) < p_amount then
    raise exception 'INSUFFICIENT_CREDITS';
  end if;

  update public.credit_accounts
  set reserved = reserved + p_amount,
      updated_at = now()
  where id = v_account.id
  returning * into v_account;

  insert into public.credit_reservations (
    owner_id, run_id, idempotency_key, amount, status, reason, metadata, expires_at
  )
  values (
    p_owner_id,
    p_run_id,
    p_idempotency_key,
    p_amount,
    'active',
    p_reason,
    coalesce(p_metadata, '{}'::jsonb),
    now() + make_interval(secs => greatest(60, p_ttl_seconds))
  )
  returning * into v_reservation;

  insert into public.credit_ledger (
    owner_id, account_id, reservation_id, kind, amount,
    balance_after, reserved_after, description, metadata
  )
  values (
    p_owner_id,
    v_account.id,
    v_reservation.id,
    'reservation',
    0,
    v_account.balance,
    v_account.reserved,
    p_reason,
    p_metadata
  );

  return v_reservation;
end;
$$;

create or replace function public.capture_credit_reservation(
  p_reservation_id uuid,
  p_actual_amount bigint
)
returns public.credit_reservations
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reservation public.credit_reservations;
  v_account public.credit_accounts;
  v_capture bigint;
begin
  select *
  into v_reservation
  from public.credit_reservations
  where id = p_reservation_id
  for update;

  if not found then
    raise exception 'RESERVATION_NOT_FOUND';
  end if;

  if v_reservation.status <> 'active' then
    return v_reservation;
  end if;

  v_capture := greatest(0, least(p_actual_amount, v_reservation.amount));

  select *
  into v_account
  from public.credit_accounts
  where owner_id = v_reservation.owner_id
  for update;

  update public.credit_accounts
  set balance = balance - v_capture,
      reserved = reserved - v_reservation.amount,
      lifetime_consumed = lifetime_consumed + v_capture,
      updated_at = now()
  where id = v_account.id
  returning * into v_account;

  update public.credit_reservations
  set captured_amount = v_capture,
      status = 'captured',
      captured_at = now()
  where id = p_reservation_id
  returning * into v_reservation;

  insert into public.credit_ledger (
    owner_id, account_id, reservation_id, kind, amount,
    balance_after, reserved_after, description
  )
  values (
    v_reservation.owner_id,
    v_account.id,
    v_reservation.id,
    'capture',
    -v_capture,
    v_account.balance,
    v_account.reserved,
    v_reservation.reason
  );

  return v_reservation;
end;
$$;

create or replace function public.release_credit_reservation(
  p_reservation_id uuid,
  p_reason text default 'released'
)
returns public.credit_reservations
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reservation public.credit_reservations;
  v_account public.credit_accounts;
begin
  select *
  into v_reservation
  from public.credit_reservations
  where id = p_reservation_id
  for update;

  if not found then
    raise exception 'RESERVATION_NOT_FOUND';
  end if;

  if v_reservation.status <> 'active' then
    return v_reservation;
  end if;

  select *
  into v_account
  from public.credit_accounts
  where owner_id = v_reservation.owner_id
  for update;

  update public.credit_accounts
  set reserved = reserved - v_reservation.amount,
      updated_at = now()
  where id = v_account.id
  returning * into v_account;

  update public.credit_reservations
  set status = 'released',
      released_at = now()
  where id = p_reservation_id
  returning * into v_reservation;

  insert into public.credit_ledger (
    owner_id, account_id, reservation_id, kind, amount,
    balance_after, reserved_after, description
  )
  values (
    v_reservation.owner_id,
    v_account.id,
    v_reservation.id,
    'release',
    0,
    v_account.balance,
    v_account.reserved,
    p_reason
  );

  return v_reservation;
end;
$$;

create or replace function public.credit_payment_order(
  p_order_id uuid,
  p_reference_id text
)
returns public.payment_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.payment_orders;
  v_account public.credit_accounts;
begin
  select *
  into v_order
  from public.payment_orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'ORDER_NOT_FOUND';
  end if;

  if v_order.status = 'paid' then
    return v_order;
  end if;

  if v_order.status not in ('pending', 'redirected') then
    raise exception 'ORDER_NOT_PAYABLE';
  end if;

  insert into public.credit_accounts (owner_id)
  values (v_order.owner_id)
  on conflict (owner_id) do nothing;

  select *
  into v_account
  from public.credit_accounts
  where owner_id = v_order.owner_id
  for update;

  update public.credit_accounts
  set balance = balance + v_order.credits,
      lifetime_purchased = lifetime_purchased + v_order.credits,
      updated_at = now()
  where id = v_account.id
  returning * into v_account;

  update public.payment_orders
  set status = 'paid',
      reference_id = p_reference_id,
      paid_at = now(),
      updated_at = now()
  where id = p_order_id
  returning * into v_order;

  insert into public.credit_ledger (
    owner_id, account_id, order_id, kind, amount,
    balance_after, reserved_after, description, metadata
  )
  values (
    v_order.owner_id,
    v_account.id,
    v_order.id,
    'purchase',
    v_order.credits,
    v_account.balance,
    v_account.reserved,
    'payment order credited',
    jsonb_build_object(
      'gateway', v_order.gateway,
      'packageCode', v_order.package_code,
      'referenceId', p_reference_id
    )
  );

  return v_order;
end;
$$;

revoke all on function public.reserve_credits(uuid, uuid, text, bigint, text, integer, jsonb)
  from public, anon, authenticated;
revoke all on function public.capture_credit_reservation(uuid, bigint)
  from public, anon, authenticated;
revoke all on function public.release_credit_reservation(uuid, text)
  from public, anon, authenticated;
revoke all on function public.credit_payment_order(uuid, text)
  from public, anon, authenticated;

grant execute on function public.reserve_credits(uuid, uuid, text, bigint, text, integer, jsonb)
  to service_role;
grant execute on function public.capture_credit_reservation(uuid, bigint)
  to service_role;
grant execute on function public.release_credit_reservation(uuid, text)
  to service_role;
grant execute on function public.credit_payment_order(uuid, text)
  to service_role;

commit;
