-- SK Team: the chat chain now follows the admin routing policy.
-- Before this, get_route_chain read only ai_route_targets, so the manual model
-- saved in ai_routing_policies was ignored and an empty target list left the
-- chain empty.

begin;

-- Discovered models arrive disabled; the admin panel could not pick any of them.
update public.ai_models
set enabled = true
where availability_status = 'available'
  and enabled = false;

create or replace function public.get_route_chain(p_category text)
returns table (
  sort_order integer,
  model_id uuid,
  catalog_key text,
  provider_id uuid,
  provider_name text,
  endpoint text
)
language sql
stable
security definer
set search_path = ''
as $$
  with policy as (
    select selection_mode, selected_model_id, fallback_model_id
    from public.ai_routing_policies
    where category = p_category
      and enabled
  ),
  mapped as (
    select case
      when p_category in ('content', 'other') then 'chat'
      else p_category
    end as model_category
  ),
  candidates as (
    select
      m.id as mid,
      m.catalog_key as ckey,
      p.id as pid,
      p.provider_name as pname,
      p.endpoint as pend,
      coalesce(t.sort_order, 1000) as target_order,
      case
        when m.id = (select selected_model_id from policy) then 0
        when m.id = (select fallback_model_id from policy) then 1
        else 2
      end as rank
    from public.ai_models m
    join public.provider_connections p
      on p.id = m.provider_connection_id
      and p.enabled
      and p.endpoint is not null
    left join public.ai_route_targets t
      on t.model_id = m.id
      and t.category = p_category
      and t.enabled
    where m.enabled
      and m.availability_status = 'available'
      and m.category = (select model_category from mapped)
      and exists (
        select 1
        from public.ai_provider_keys k
        where k.provider_connection_id = p.id
          and k.status = 'active'
      )
  )
  select
    (row_number() over (order by rank, target_order, ckey))::int,
    mid,
    ckey,
    pid,
    pname,
    pend
  from candidates;
$$;

revoke all on function public.get_route_chain(text) from public, anon;
grant execute on function public.get_route_chain(text)
  to service_role, authenticated;

commit;
