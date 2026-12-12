-- The routing policy must reach the chat chain.
--
-- Before this, get_route_chain ordered models only by category sort_order, so a manual model choice
-- in the admin panel (ai_routing_policies) never changed the model that answered a chat. Now the
-- selected model comes first, the fallback second, and every other ready model follows.

create or replace function public.get_route_chain(p_category text)
returns table(sort_order integer, model_id uuid, catalog_key text, provider_id uuid, provider_name text, endpoint text, free_remaining bigint)
language sql
stable security definer
set search_path to ''
as $function$
  with mapped as (
    select case when p_category in ('content', 'other') then 'chat' when p_category = 'media' then 'video' else p_category end as category
  ),
  policy as (
    select r.selection_mode, r.selected_model_id, r.fallback_model_id
    from public.ai_routing_policies r
    where r.category = (select category from mapped)
    limit 1
  ),
  ready as (
    select m.id, m.catalog_key, p.id as provider_id, p.provider_name, p.endpoint,
      greatest(coalesce(m.free_daily_units, 0) - coalesce(u.units, 0), 0)::bigint as free_remaining,
      c.sort_order, c.is_default
    from public.ai_model_categories c
    join public.ai_models m on m.id = c.model_id and m.enabled
    join public.provider_connections p on p.id = m.provider_connection_id and p.enabled and p.endpoint is not null
    left join public.ai_model_daily_usage u on u.model_id = m.id and u.day = current_date
    where c.category = (select category from mapped)
      and c.enabled and m.availability_status = 'available'
      and exists (select 1 from public.ai_provider_keys k where k.provider_connection_id = p.id and k.status = 'active')
  )
  select (row_number() over (
      order by
        case
          when ready.id = (select selected_model_id from policy) then 0
          when ready.id = (select fallback_model_id from policy) then 1
          else 2
        end,
        ready.sort_order, ready.is_default desc, ready.catalog_key
    ))::int,
    ready.id, ready.catalog_key, ready.provider_id, ready.provider_name, ready.endpoint, ready.free_remaining
  from ready;
$function$;

grant execute on function public.get_route_chain(text) to authenticated, service_role;
