-- SK Team: provider categories, user quotas, super-admin bypass.
-- Safe to run after 20261207_0018_personas_and_signed_uploads.sql.

begin;

-- ---------------------------------------------------------------------------
-- A) Roles
-- ---------------------------------------------------------------------------
-- Some older profiles tables use a different role constraint.
-- Find the role constraint and replace it with the new one.

do $$
declare
  constraint_row record;
begin
  for constraint_row in
    select conname
    from pg_constraint
    where conrelid = 'public.profiles'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%role%'
  loop
    execute format(
      'alter table public.profiles drop constraint if exists %I',
      constraint_row.conname
    );
  end loop;
end
$$;

alter table public.profiles
  add constraint profiles_role_check
  check (role in ('member', 'admin', 'super_admin'));

create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles
    where id = (select auth.uid())
      and role in ('admin', 'super_admin')
      and suspended_at is null
  );
$$;

revoke all on function private.is_admin() from public, anon;
grant execute on function private.is_admin() to authenticated;

create or replace function private.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles
    where id = (select auth.uid())
      and role = 'super_admin'
      and suspended_at is null
  );
$$;

revoke all on function private.is_super_admin() from public, anon;
grant execute on function private.is_super_admin() to authenticated;

-- ---------------------------------------------------------------------------
-- B) Normalise previously discovered categories
-- ---------------------------------------------------------------------------

update public.ai_models
set category = case
  when category = 'image-media' then 'image'
  when category = 'voice-music' then 'voice'
  else category
end
where category in ('image-media', 'voice-music');

-- ---------------------------------------------------------------------------
-- C) Per-member quota
-- ---------------------------------------------------------------------------

create table if not exists public.user_quotas (
  owner_id uuid primary key references public.profiles(id) on delete cascade,
  daily_token_limit bigint
    check (daily_token_limit is null or daily_token_limit >= 0),
  monthly_token_limit bigint
    check (monthly_token_limit is null or monthly_token_limit >= 0),
  daily_credit_limit numeric(18,4)
    check (daily_credit_limit is null or daily_credit_limit >= 0),
  monthly_credit_limit numeric(18,4)
    check (monthly_credit_limit is null or monthly_credit_limit >= 0),
  reset_hour smallint not null default 0
    check (reset_hour between 0 and 23),
  timezone text not null default 'Asia/Tehran',
  usage_day date,
  usage_month date,
  tokens_used_today bigint not null default 0,
  tokens_used_month bigint not null default 0,
  credits_used_today numeric(18,4) not null default 0,
  credits_used_month numeric(18,4) not null default 0,
  bypass boolean not null default false,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

create index if not exists user_quotas_bypass_idx
  on public.user_quotas (bypass)
  where bypass = true;

alter table public.user_quotas enable row level security;

drop policy if exists user_quotas_self_read on public.user_quotas;
create policy user_quotas_self_read
  on public.user_quotas
  for select
  to authenticated
  using (
    owner_id = (select auth.uid())
    or (select private.is_admin())
  );

drop policy if exists user_quotas_admin_write on public.user_quotas;
create policy user_quotas_admin_write
  on public.user_quotas
  for all
  to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

revoke all on table public.user_quotas from anon;
grant select, insert, update, delete
  on table public.user_quotas
  to authenticated;

-- ---------------------------------------------------------------------------
-- D) Read quota status without consuming it
-- ---------------------------------------------------------------------------

create or replace function public.check_user_quota(p_owner uuid)
returns table (
  allowed boolean,
  reason text,
  bypass boolean,
  tokens_today bigint,
  tokens_month bigint,
  credits_today numeric,
  credits_month numeric
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  q public.user_quotas%rowtype;
  profile_role text;
  local_day date;
  local_month date;
begin
  select role
  into profile_role
  from public.profiles
  where id = p_owner
    and suspended_at is null;

  if profile_role = 'super_admin' then
    return query
      select true, 'super_admin'::text, true,
        0::bigint, 0::bigint, 0::numeric, 0::numeric;
    return;
  end if;

  select *
  into q
  from public.user_quotas
  where owner_id = p_owner;

  if not found then
    return query
      select true, 'not_configured'::text, false,
        0::bigint, 0::bigint, 0::numeric, 0::numeric;
    return;
  end if;

  if q.bypass then
    return query
      select true, 'bypass'::text, true,
        q.tokens_used_today,
        q.tokens_used_month,
        q.credits_used_today,
        q.credits_used_month;
    return;
  end if;

  begin
    local_day :=
      (
        (now() at time zone q.timezone)
        - make_interval(hours => q.reset_hour)
      )::date;
  exception
    when invalid_parameter_value then
      local_day :=
        (
          (now() at time zone 'Asia/Tehran')
          - make_interval(hours => q.reset_hour)
        )::date;
  end;

  local_month := date_trunc('month', local_day)::date;

  if q.usage_day is distinct from local_day then
    q.tokens_used_today := 0;
    q.credits_used_today := 0;
  end if;

  if q.usage_month is distinct from local_month then
    q.tokens_used_month := 0;
    q.credits_used_month := 0;
  end if;

  if q.daily_token_limit is not null
    and q.tokens_used_today >= q.daily_token_limit then
    return query
      select false, 'daily_token_limit'::text, false,
        q.tokens_used_today,
        q.tokens_used_month,
        q.credits_used_today,
        q.credits_used_month;
    return;
  end if;

  if q.monthly_token_limit is not null
    and q.tokens_used_month >= q.monthly_token_limit then
    return query
      select false, 'monthly_token_limit'::text, false,
        q.tokens_used_today,
        q.tokens_used_month,
        q.credits_used_today,
        q.credits_used_month;
    return;
  end if;

  if q.daily_credit_limit is not null
    and q.credits_used_today >= q.daily_credit_limit then
    return query
      select false, 'daily_credit_limit'::text, false,
        q.tokens_used_today,
        q.tokens_used_month,
        q.credits_used_today,
        q.credits_used_month;
    return;
  end if;

  if q.monthly_credit_limit is not null
    and q.credits_used_month >= q.monthly_credit_limit then
    return query
      select false, 'monthly_credit_limit'::text, false,
        q.tokens_used_today,
        q.tokens_used_month,
        q.credits_used_today,
        q.credits_used_month;
    return;
  end if;

  return query
    select true, 'ok'::text, false,
      q.tokens_used_today,
      q.tokens_used_month,
      q.credits_used_today,
      q.credits_used_month;
end;
$$;

revoke all on function public.check_user_quota(uuid)
  from public, anon, authenticated;
grant execute on function public.check_user_quota(uuid)
  to service_role;

-- ---------------------------------------------------------------------------
-- E) Atomic quota settlement
-- ---------------------------------------------------------------------------

create or replace function public.consume_user_quota(
  p_owner uuid,
  p_tokens bigint,
  p_credits numeric
)
returns table (
  allowed boolean,
  reason text,
  bypass boolean
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  q public.user_quotas%rowtype;
  profile_role text;
  local_day date;
  local_month date;
  next_daily_tokens bigint;
  next_monthly_tokens bigint;
  next_daily_credits numeric;
  next_monthly_credits numeric;
begin
  select role
  into profile_role
  from public.profiles
  where id = p_owner
    and suspended_at is null;

  if profile_role = 'super_admin' then
    return query select true, 'super_admin'::text, true;
    return;
  end if;

  select *
  into q
  from public.user_quotas
  where owner_id = p_owner
  for update;

  if not found then
    return query select true, 'not_configured'::text, false;
    return;
  end if;

  if q.bypass then
    return query select true, 'bypass'::text, true;
    return;
  end if;

  begin
    local_day :=
      (
        (now() at time zone q.timezone)
        - make_interval(hours => q.reset_hour)
      )::date;
  exception
    when invalid_parameter_value then
      local_day :=
        (
          (now() at time zone 'Asia/Tehran')
          - make_interval(hours => q.reset_hour)
        )::date;
  end;

  local_month := date_trunc('month', local_day)::date;

  if q.usage_day is distinct from local_day then
    q.tokens_used_today := 0;
    q.credits_used_today := 0;
  end if;

  if q.usage_month is distinct from local_month then
    q.tokens_used_month := 0;
    q.credits_used_month := 0;
  end if;

  next_daily_tokens :=
    q.tokens_used_today + greatest(coalesce(p_tokens, 0), 0);
  next_monthly_tokens :=
    q.tokens_used_month + greatest(coalesce(p_tokens, 0), 0);
  next_daily_credits :=
    q.credits_used_today + greatest(coalesce(p_credits, 0), 0);
  next_monthly_credits :=
    q.credits_used_month + greatest(coalesce(p_credits, 0), 0);

  if q.daily_token_limit is not null
    and next_daily_tokens > q.daily_token_limit then
    return query select false, 'daily_token_limit'::text, false;
    return;
  end if;

  if q.monthly_token_limit is not null
    and next_monthly_tokens > q.monthly_token_limit then
    return query select false, 'monthly_token_limit'::text, false;
    return;
  end if;

  if q.daily_credit_limit is not null
    and next_daily_credits > q.daily_credit_limit then
    return query select false, 'daily_credit_limit'::text, false;
    return;
  end if;

  if q.monthly_credit_limit is not null
    and next_monthly_credits > q.monthly_credit_limit then
    return query select false, 'monthly_credit_limit'::text, false;
    return;
  end if;

  update public.user_quotas
  set
    usage_day = local_day,
    usage_month = local_month,
    tokens_used_today = next_daily_tokens,
    tokens_used_month = next_monthly_tokens,
    credits_used_today = next_daily_credits,
    credits_used_month = next_monthly_credits,
    updated_at = now()
  where owner_id = p_owner;

  return query select true, 'ok'::text, false;
end;
$$;

revoke all on function public.consume_user_quota(uuid, bigint, numeric)
  from public, anon, authenticated;
grant execute on function public.consume_user_quota(uuid, bigint, numeric)
  to service_role;

commit;
