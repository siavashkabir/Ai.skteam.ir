-- One source of truth for categories, a calmer key health rule, member invites and system alerts.

-- ---------------------------------------------------------------------------------------------
-- 1) Key health
--    401/403 only invalidates a key after 3 failed calls in a row (a proxy or a quota page can
--    answer 401 by mistake). 402/429/5xx and network errors only cool the key down.
-- ---------------------------------------------------------------------------------------------
create or replace function public.report_provider_key_result(
  p_key_id uuid,
  p_status integer,
  p_tokens bigint default 0,
  p_retry_after_seconds integer default null,
  p_error text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_failures integer;
  v_cooldown integer;
  v_error text := left(coalesce(p_error, 'HTTP ' || p_status::text), 240);
begin
  if p_status between 200 and 299 then
    update public.ai_provider_keys
    set status = case when status = 'disabled' then status else 'active' end,
        consecutive_failures = 0, cooldown_until = null, last_status = p_status, last_error = null,
        tokens_today = tokens_today + greatest(coalesce(p_tokens, 0), 0),
        tokens_total = tokens_total + greatest(coalesce(p_tokens, 0), 0),
        updated_at = now()
    where id = p_key_id;
  elsif p_status in (401, 403) then
    -- Count the strike first, then decide: the third one in a row marks the key invalid.
    update public.ai_provider_keys
    set consecutive_failures = consecutive_failures + 1,
        last_status = p_status, last_error = v_error, updated_at = now()
    where id = p_key_id
    returning consecutive_failures into v_failures;
    if coalesce(v_failures, 0) >= 3 then
      update public.ai_provider_keys set status = 'invalid', updated_at = now() where id = p_key_id and status <> 'disabled';
    end if;
  elsif p_status = 402 or p_status = 429 then
    v_cooldown := least(greatest(coalesce(p_retry_after_seconds, 60), 5), 3600);
    update public.ai_provider_keys
    set cooldown_until = now() + make_interval(secs => v_cooldown), consecutive_failures = consecutive_failures + 1,
        last_status = p_status, last_error = v_error, updated_at = now()
    where id = p_key_id;
  elsif p_status = 0 or p_status >= 500 then
    update public.ai_provider_keys
    set consecutive_failures = consecutive_failures + 1, last_status = p_status, last_error = v_error, updated_at = now()
    where id = p_key_id
    returning consecutive_failures into v_failures;
    if v_failures >= 3 then
      v_cooldown := least((300 * power(2, least(v_failures - 3, 4)))::integer, 3600);
      update public.ai_provider_keys set cooldown_until = now() + make_interval(secs => v_cooldown) where id = p_key_id;
    end if;
  else
    update public.ai_provider_keys set last_status = p_status, last_error = v_error, updated_at = now() where id = p_key_id;
  end if;
end;
$$;
revoke all on function public.report_provider_key_result(uuid, integer, bigint, integer, text) from public, anon, authenticated;
grant execute on function public.report_provider_key_result(uuid, integer, bigint, integer, text) to service_role;

-- A provider with no active key still gets one try: an invalid key is reset once and used again,
-- so a wrong 401 verdict can never lock a connection for good.
create or replace function public.claim_provider_key(p_provider_id uuid, p_exclude uuid[] default '{}')
returns table (r_id uuid, r_ciphertext text, r_key_version smallint, r_label text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key public.ai_provider_keys%rowtype;
  v_today date := (now() at time zone 'utc')::date;
  v_found boolean := false;
begin
  select k.* into v_key
  from public.ai_provider_keys k
  where k.provider_connection_id = p_provider_id
    and k.status = 'active'
    and (k.cooldown_until is null or k.cooldown_until <= now())
    and not (k.id = any(p_exclude))
    and (k.daily_request_limit is null
         or (case when k.usage_day < v_today then 0 else k.requests_today end) < k.daily_request_limit)
  order by k.priority asc, k.last_used_at asc nulls first, k.created_at asc
  limit 1
  for update skip locked;
  v_found := found;

  if not v_found then
    -- Fallback: nothing active. Take an invalid key, clear the verdict and try it again.
    select k.* into v_key
    from public.ai_provider_keys k
    where k.provider_connection_id = p_provider_id
      and k.status = 'invalid'
      and not (k.id = any(p_exclude))
    order by k.priority asc, k.last_used_at asc nulls first, k.created_at asc
    limit 1
    for update skip locked;
    v_found := found;
    if v_found then
      update public.ai_provider_keys
      set status = 'active', consecutive_failures = 0, cooldown_until = null, last_error = null, updated_at = now()
      where id = v_key.id;
    end if;
  end if;

  if not v_found then
    return;
  end if;

  update public.ai_provider_keys
  set requests_today = case when usage_day < v_today then 1 else requests_today + 1 end,
      tokens_today = case when usage_day < v_today then 0 else tokens_today end,
      usage_day = v_today,
      requests_total = requests_total + 1,
      last_used_at = now(),
      updated_at = now()
  where id = v_key.id;
  return query select v_key.id, v_key.ciphertext, v_key.key_version, v_key.label;
end;
$$;
revoke all on function public.claim_provider_key(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.claim_provider_key(uuid, uuid[]) to service_role;

-- ---------------------------------------------------------------------------------------------
-- 2) Invites: one code per member, one record per invited member, reward after first real use.
-- ---------------------------------------------------------------------------------------------
create table if not exists public.invite_codes (
  owner_id uuid primary key references public.profiles(id) on delete cascade,
  code text not null unique check (char_length(code) between 4 and 24),
  created_at timestamptz not null default now()
);

create table if not exists public.invites (
  id uuid primary key default gen_random_uuid(),
  inviter_id uuid not null references public.profiles(id) on delete cascade,
  invitee_id uuid not null unique references public.profiles(id) on delete cascade,
  code text not null,
  status text not null default 'pending' check (status in ('pending', 'rewarded', 'void')),
  reward_credits integer not null default 50,
  created_at timestamptz not null default now(),
  rewarded_at timestamptz
);
create index if not exists invites_inviter_idx on public.invites(inviter_id, created_at desc);

alter table public.invite_codes enable row level security;
alter table public.invites enable row level security;

drop policy if exists invite_codes_owner_read on public.invite_codes;
create policy invite_codes_owner_read on public.invite_codes for select to authenticated
  using (owner_id = auth.uid());

drop policy if exists invites_inviter_read on public.invites;
create policy invites_inviter_read on public.invites for select to authenticated
  using (inviter_id = auth.uid() or invitee_id = auth.uid());

-- ---------------------------------------------------------------------------------------------
-- 3) System alerts: the five-minute health check writes one row per problem, not one per run.
-- ---------------------------------------------------------------------------------------------
create table if not exists public.system_alerts (
  id bigserial primary key,
  kind text not null,
  severity text not null default 'fail' check (severity in ('warn', 'fail')),
  summary text not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index if not exists system_alerts_open_idx on public.system_alerts(kind) where resolved_at is null;
alter table public.system_alerts enable row level security;
