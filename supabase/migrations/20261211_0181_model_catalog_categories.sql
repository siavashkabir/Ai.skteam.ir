-- SK Team: one model catalog with many categories, an exact admin order, and per-model price/quota.
-- A model may sit in several categories (chat + coding, voice + music, ...). The owner sets the
-- order per category in the panel and the server follows exactly that order.

begin;

-- ---- Categories per model (many to many) -----------------------------------------------------------
create table if not exists public.ai_model_categories (
  id uuid primary key default gen_random_uuid(),
  model_id uuid not null references public.ai_models(id) on delete cascade,
  category text not null check (category in ('chat', 'coding', 'image', 'video', 'music', 'voice')),
  sort_order integer not null default 100,
  enabled boolean not null default true,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (category, model_id)
);
create index if not exists ai_model_categories_order_idx
  on public.ai_model_categories (category, enabled, sort_order);
create index if not exists ai_model_categories_model_idx on public.ai_model_categories (model_id);
-- At most one default model per category.
create unique index if not exists ai_model_categories_default_idx
  on public.ai_model_categories (category) where is_default;

alter table public.ai_model_categories enable row level security;
drop policy if exists ai_model_categories_admin on public.ai_model_categories;
create policy ai_model_categories_admin on public.ai_model_categories for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
revoke all on table public.ai_model_categories from anon;
grant select, insert, update, delete on public.ai_model_categories to authenticated;

-- Carry over the old explicit chain (keeps the current chat order) ...
insert into public.ai_model_categories (category, model_id, sort_order, enabled)
select case
         when t.category in ('content', 'other') then 'chat'
         when t.category = 'media' then 'video'
         else t.category
       end,
       t.model_id,
       t.sort_order,
       t.enabled
from public.ai_route_targets t
where t.category in ('content', 'chat', 'coding', 'image', 'media', 'voice', 'music', 'other')
on conflict (category, model_id) do nothing;

-- ... then every catalog row keeps its single legacy category.
insert into public.ai_model_categories (category, model_id)
select case
         when m.category in ('content', 'other') then 'chat'
         when m.category = 'media' then 'video'
         when m.category = 'image-media' then 'image'
         when m.category = 'voice-music' then 'voice'
         else m.category
       end,
       m.id
from public.ai_models m
where m.category in ('content', 'chat', 'coding', 'image', 'media', 'voice', 'music', 'other',
                     'image-media', 'voice-music')
on conflict (category, model_id) do nothing;

-- ---- Price and free quota per model ---------------------------------------------------------------
alter table public.ai_models
  add column if not exists cost_per_1k_tokens numeric(12, 4) not null default 0,
  add column if not exists fixed_unit text not null default 'none',
  add column if not exists fixed_unit_cost numeric(12, 4) not null default 0,
  add column if not exists free_daily_units integer not null default 0;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'ai_models_fixed_unit_check') then
    alter table public.ai_models
      add constraint ai_models_fixed_unit_check
      check (fixed_unit in ('none', 'image', 'video_second', 'music_track', 'audio_minute'));
  end if;
end;
$$;

-- Units used today per model (images, video seconds, tracks, audio minutes or tokens).
create table if not exists public.ai_model_daily_usage (
  model_id uuid not null references public.ai_models(id) on delete cascade,
  day date not null default current_date,
  units bigint not null default 0,
  requests bigint not null default 0,
  credits bigint not null default 0,
  updated_at timestamptz not null default now(),
  primary key (model_id, day)
);
alter table public.ai_model_daily_usage enable row level security;
drop policy if exists ai_model_daily_usage_admin_read on public.ai_model_daily_usage;
create policy ai_model_daily_usage_admin_read on public.ai_model_daily_usage for select to authenticated
  using ((select private.is_admin()));
revoke all on table public.ai_model_daily_usage from anon;
grant select on public.ai_model_daily_usage to authenticated;

-- Adds usage and reports how much free quota is left (0 when none is configured).
create or replace function public.consume_model_units(
  p_model_id uuid,
  p_units bigint default 0,
  p_credits bigint default 0
)
returns table (free_units integer, used_today bigint, free_remaining bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_free integer;
begin
  select coalesce(m.free_daily_units, 0) into v_free from public.ai_models m where m.id = p_model_id;

  insert into public.ai_model_daily_usage (model_id, day, units, requests, credits)
  values (p_model_id, current_date, greatest(p_units, 0), 1, greatest(p_credits, 0))
  on conflict (model_id, day) do update
    set units = public.ai_model_daily_usage.units + greatest(excluded.units, 0),
        requests = public.ai_model_daily_usage.requests + 1,
        credits = public.ai_model_daily_usage.credits + greatest(excluded.credits, 0),
        updated_at = now()
  returning ai_model_daily_usage.units into used_today;

  return query select v_free, used_today, greatest(v_free - used_today, 0);
end;
$$;
revoke all on function public.consume_model_units(uuid, bigint, bigint) from public, anon, authenticated;
grant execute on function public.consume_model_units(uuid, bigint, bigint) to service_role;

-- ---- Route chain: exactly the admin order of the category ------------------------------------------
-- Return type changed (free quota is reported), so the old function must go first.
drop function if exists public.get_route_chain(text);

create function public.get_route_chain(p_category text)
returns table (
  sort_order integer,
  model_id uuid,
  catalog_key text,
  provider_id uuid,
  provider_name text,
  endpoint text,
  free_remaining bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  with mapped as (
    select case
             when p_category in ('content', 'other') then 'chat'
             when p_category = 'media' then 'video'
             else p_category
           end as category
  )
  select
    (row_number() over (order by c.sort_order, c.is_default desc, m.catalog_key))::int,
    m.id,
    m.catalog_key,
    p.id,
    p.provider_name,
    p.endpoint,
    greatest(
      coalesce(m.free_daily_units, 0) - coalesce(u.units, 0),
      0
    )::bigint as free_remaining
  from public.ai_model_categories c
  join public.ai_models m on m.id = c.model_id and m.enabled
  join public.provider_connections p
    on p.id = m.provider_connection_id
    and p.enabled
    and p.endpoint is not null
  left join public.ai_model_daily_usage u
    on u.model_id = m.id
    and u.day = current_date
  where c.category = (select category from mapped)
    and c.enabled
    and m.availability_status = 'available'
    and exists (
      select 1
      from public.ai_provider_keys k
      where k.provider_connection_id = p.id
        and k.status = 'active'
    )
  order by c.sort_order, c.is_default desc, m.catalog_key;
$$;

revoke all on function public.get_route_chain(text) from public, anon;
grant execute on function public.get_route_chain(text) to service_role, authenticated;

commit;
