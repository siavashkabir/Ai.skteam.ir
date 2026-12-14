-- A short, per-key cooldown.
--
-- Before this, one 5xx cooled a key down for minutes and every model on that key went quiet with
-- it. The router now walks the whole chain inside a 20 s deadline, so the cooldown only has to
-- cover a real rate limit: 15 s for 402/429, and a short 5 s pause after a 5xx. The third failed
-- call in a row still parks the key, and 401/403 still needs three strikes.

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
    update public.ai_provider_keys
    set consecutive_failures = consecutive_failures + 1,
        last_status = p_status, last_error = v_error, updated_at = now()
    where id = p_key_id
    returning consecutive_failures into v_failures;
    if coalesce(v_failures, 0) >= 3 then
      update public.ai_provider_keys set status = 'invalid', updated_at = now() where id = p_key_id and status <> 'disabled';
    end if;
  elsif p_status = 402 or p_status = 429 then
    -- Respect a short Retry-After, but never sleep for hours over one request.
    v_cooldown := least(greatest(coalesce(p_retry_after_seconds, 15), 5), 60);
    update public.ai_provider_keys
    set cooldown_until = now() + make_interval(secs => v_cooldown), consecutive_failures = consecutive_failures + 1,
        last_status = p_status, last_error = v_error, updated_at = now()
    where id = p_key_id;
  elsif p_status = 0 or p_status >= 500 then
    -- One slow or broken model must not take the other models of this key down with it.
    update public.ai_provider_keys
    set consecutive_failures = consecutive_failures + 1, last_status = p_status, last_error = v_error,
        cooldown_until = now() + make_interval(secs => 5), updated_at = now()
    where id = p_key_id
    returning consecutive_failures into v_failures;
    if coalesce(v_failures, 0) >= 5 then
      v_cooldown := least((30 * power(2, least(v_failures - 5, 3)))::integer, 300);
      update public.ai_provider_keys set cooldown_until = now() + make_interval(secs => v_cooldown) where id = p_key_id;
    end if;
  else
    update public.ai_provider_keys set last_status = p_status, last_error = v_error, updated_at = now() where id = p_key_id;
  end if;
end;
$$;

revoke all on function public.report_provider_key_result(uuid, integer, bigint, integer, text) from public, anon, authenticated;
grant execute on function public.report_provider_key_result(uuid, integer, bigint, integer, text) to service_role;
