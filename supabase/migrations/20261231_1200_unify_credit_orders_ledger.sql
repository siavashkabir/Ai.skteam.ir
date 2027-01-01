begin;

-- A member may create only a pending order at the active package's database price.
drop policy if exists payment_orders_owner_insert on public.payment_orders;
create policy payment_orders_owner_insert
  on public.payment_orders
  for insert
  to authenticated
  with check (
    owner_id = (select auth.uid())
    and status = 'pending'
    and authority is null
    and reference_id is null
    and paid_at is null
    and exists (
      select 1
      from public.credit_packages package
      where package.code = package_code
        and package.active = true
        and package.credits = credits
        and package.amount_minor = payment_orders.amount_minor
        and package.currency = payment_orders.currency
    )
  );

-- A session can start checkout only for its own order. Payment callback data cannot
-- be written as paid by the browser.
drop policy if exists payment_attempts_owner_insert on public.payment_attempts;
create policy payment_attempts_owner_insert
  on public.payment_attempts
  for insert
  to authenticated
  with check (
    owner_id = (select auth.uid())
    and status = 'created'
    and exists (
      select 1 from public.payment_orders order_row
      where order_row.id = order_id
        and order_row.owner_id = (select auth.uid())
        and order_row.status in ('pending', 'redirected')
    )
  );
drop policy if exists payment_attempts_owner_update on public.payment_attempts;
create policy payment_attempts_owner_update
  on public.payment_attempts
  for update
  to authenticated
  using (owner_id = (select auth.uid()))
  with check (
    owner_id = (select auth.uid())
    and status in ('created', 'redirected', 'failed')
    and (status = 'created' or exists (
      select 1 from public.payment_orders order_row
      where order_row.id = order_id
        and order_row.owner_id = (select auth.uid())
        and order_row.authority = payment_attempts.authority
        and order_row.status = 'redirected'
    ))
  );
grant insert on public.payment_attempts to authenticated;
grant update (status, authority, response_payload, error_code, updated_at) on public.payment_attempts to authenticated;

drop policy if exists payment_orders_owner_update_redirect on public.payment_orders;
create policy payment_orders_owner_update_redirect
  on public.payment_orders
  for update
  to authenticated
  using (owner_id = (select auth.uid()) and status in ('pending', 'redirected'))
  with check (owner_id = (select auth.uid()) and status = 'redirected');
grant update (status, gateway, authority, updated_at) on public.payment_orders to authenticated;

drop policy if exists payment_orders_admin_reject on public.payment_orders;
create policy payment_orders_admin_reject
  on public.payment_orders
  for update
  to authenticated
  using ((select private.is_admin()) and status = 'pending')
  with check ((select private.is_admin()) and status = 'rejected');
grant update (status, metadata, updated_at) on public.payment_orders to authenticated;

-- Reconcile the legacy balance cache once, then use credits_ledger for all new purchases.
insert into public.credits_ledger(owner_id, kind, amount, idempotency_key, note)
select
  account.owner_id,
  'admin_adjustment',
  account.balance - coalesce(ledger.balance, 0),
  'credit-account-reconcile:' || account.owner_id::text,
  'Reconciled legacy credit account into credits_ledger'
from public.credit_accounts account
cross join lateral (
  select coalesce(sum(amount), 0)::bigint as balance
  from public.credits_ledger
  where owner_id = account.owner_id
) ledger
where account.balance <> ledger.balance
on conflict (idempotency_key) do nothing;

-- Preserve every legacy card-transfer order in the unified order table.
do $$
begin
  if to_regclass('public.orders') is not null then
    execute $migration$
      insert into public.payment_orders (
        id, owner_id, package_code, credits, amount_minor, currency, gateway, status,
        callback_token, idempotency_key, metadata, paid_at, created_at, updated_at
      )
      select
        old.id,
        old.owner_id,
        old.package_code,
        old.credits,
        old.amount_minor,
        old.currency,
        'manual',
        case
          when old.status in ('paid', 'approved') then 'paid'
          when old.status = 'rejected' then 'rejected'
          when old.status = 'cancelled' then 'cancelled'
          else 'pending'
        end,
        gen_random_uuid()::text,
        'legacy-order:' || old.id::text,
        jsonb_strip_nulls(jsonb_build_object(
          'receipt_object_key', old.receipt_object_key,
          'approved_by', old.approved_by,
          'approved_at', old.approved_at
        )),
        case when old.status in ('paid', 'approved') then coalesce(old.approved_at, old.created_at) else null end,
        old.created_at,
        coalesce(old.approved_at, old.created_at)
      from public.orders old
      on conflict (id) do nothing
    $migration$;

    -- Older approved orders already have this idempotency key; missing ledger entries are
    -- repaired without duplicating credits that were previously granted.
    execute $migration$
      insert into public.credits_ledger(owner_id, kind, amount, idempotency_key, order_id, note)
      select old.owner_id, 'purchase', old.credits, 'order:' || old.id::text, old.id,
             'Legacy card-transfer order'
      from public.orders old
      where old.status in ('paid', 'approved')
      on conflict (idempotency_key) do nothing
    $migration$;
  end if;
end
$$;

create or replace function public.credit_balance(p_owner uuid)
returns bigint
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if coalesce(auth.role(), '') <> 'service_role'
    and auth.uid() is distinct from p_owner then
    raise exception 'not authorized';
  end if;

  return (
    select coalesce(sum(amount), 0)::bigint
    from public.credits_ledger
    where owner_id = p_owner
  );
end;
$$;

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
  v_balance bigint;
begin
  if p_amount <= 0 then raise exception 'INVALID_RESERVATION_AMOUNT'; end if;

  select * into v_existing
  from public.credit_reservations
  where owner_id = p_owner_id and idempotency_key = p_idempotency_key;
  if found then return v_existing; end if;

  insert into public.credit_accounts (owner_id)
  values (p_owner_id)
  on conflict (owner_id) do nothing;
  select * into v_account
  from public.credit_accounts
  where owner_id = p_owner_id
  for update;
  select * into v_existing
  from public.credit_reservations
  where owner_id = p_owner_id and idempotency_key = p_idempotency_key;
  if found then return v_existing; end if;

  select coalesce(sum(amount), 0)::bigint into v_balance
  from public.credits_ledger
  where owner_id = p_owner_id;
  update public.credit_accounts
  set balance = v_balance, updated_at = now()
  where id = v_account.id
  returning * into v_account;

  if v_account.balance - v_account.reserved < p_amount then
    raise exception 'INSUFFICIENT_CREDITS';
  end if;

  update public.credit_accounts
  set reserved = reserved + p_amount, updated_at = now()
  where id = v_account.id
  returning * into v_account;

  insert into public.credit_reservations (
    owner_id, run_id, idempotency_key, amount, status, reason, metadata, expires_at
  ) values (
    p_owner_id, p_run_id, p_idempotency_key, p_amount, 'active', p_reason,
    coalesce(p_metadata, '{}'::jsonb), now() + make_interval(secs => greatest(60, p_ttl_seconds))
  ) returning * into v_reservation;

  insert into public.credit_ledger (
    owner_id, account_id, reservation_id, kind, amount,
    balance_after, reserved_after, description, metadata
  ) values (
    p_owner_id, v_account.id, v_reservation.id, 'reservation', 0,
    v_account.balance, v_account.reserved, p_reason, p_metadata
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
  v_balance bigint;
begin
  select * into v_reservation
  from public.credit_reservations
  where id = p_reservation_id
  for update;
  if not found then raise exception 'RESERVATION_NOT_FOUND'; end if;
  if v_reservation.status <> 'active' then return v_reservation; end if;

  v_capture := greatest(0, least(p_actual_amount, v_reservation.amount));
  select * into v_account
  from public.credit_accounts
  where owner_id = v_reservation.owner_id
  for update;
  select coalesce(sum(amount), 0)::bigint into v_balance
  from public.credits_ledger
  where owner_id = v_reservation.owner_id;
  v_balance := v_balance - v_capture;

  if v_capture > 0 then
    insert into public.credits_ledger(owner_id, kind, amount, idempotency_key, note)
    values (
      v_reservation.owner_id, 'usage', -v_capture,
      'reservation-capture:' || v_reservation.id::text, v_reservation.reason
    )
    on conflict (idempotency_key) do nothing;
  end if;

  update public.credit_accounts
  set balance = v_balance,
      reserved = greatest(0, reserved - v_reservation.amount),
      lifetime_consumed = lifetime_consumed + v_capture,
      updated_at = now()
  where id = v_account.id
  returning * into v_account;
  update public.credit_reservations
  set captured_amount = v_capture, status = 'captured', captured_at = now()
  where id = p_reservation_id
  returning * into v_reservation;
  insert into public.credit_ledger (
    owner_id, account_id, reservation_id, kind, amount,
    balance_after, reserved_after, description
  ) values (
    v_reservation.owner_id, v_account.id, v_reservation.id, 'capture', -v_capture,
    v_account.balance, v_account.reserved, v_reservation.reason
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
  v_balance bigint;
begin
  if coalesce(auth.role(), '') <> 'service_role'
    and not coalesce((select private.is_admin()), false) then
    raise exception 'not authorized';
  end if;

  select * into v_order from public.payment_orders where id = p_order_id for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  if v_order.status = 'paid' then return v_order; end if;
  if v_order.status not in ('pending', 'redirected') then raise exception 'ORDER_NOT_PAYABLE'; end if;

  insert into public.credits_ledger(owner_id, kind, amount, idempotency_key, order_id, note)
  values (
    v_order.owner_id, 'purchase', v_order.credits,
    'order:' || v_order.id::text, v_order.id, 'Payment order credited'
  )
  on conflict (idempotency_key) do nothing;

  select coalesce(sum(amount), 0)::bigint into v_balance
  from public.credits_ledger
  where owner_id = v_order.owner_id;
  insert into public.credit_accounts(owner_id)
  values (v_order.owner_id)
  on conflict (owner_id) do nothing;
  select * into v_account
  from public.credit_accounts
  where owner_id = v_order.owner_id
  for update;
  update public.credit_accounts
  set balance = v_balance,
      lifetime_purchased = lifetime_purchased + v_order.credits,
      updated_at = now()
  where id = v_account.id;

  update public.payment_orders
  set status = 'paid', reference_id = p_reference_id, paid_at = now(), updated_at = now()
  where id = p_order_id
  returning * into v_order;
  return v_order;
end;
$$;

grant execute on function public.credit_balance(uuid) to authenticated;
grant execute on function public.credit_payment_order(uuid, text) to authenticated;

commit;
