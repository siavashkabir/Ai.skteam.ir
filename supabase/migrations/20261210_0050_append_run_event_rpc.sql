begin;

-- Atomic: takes the next sequence and inserts the event in one transaction.
-- The ownership check runs inside the function, so the member client no longer
-- needs execute rights on next_run_event_sequence.
create or replace function public.append_run_event(
  p_run_id uuid,
  p_event_type text,
  p_payload jsonb default '{}'::jsonb
)
returns public.run_events
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
  v_sequence bigint;
  v_event public.run_events;
begin
  select owner_id into v_owner
  from public.agent_runs
  where id = p_run_id;

  if v_owner is null then
    raise exception 'RUN_NOT_FOUND';
  end if;

  -- Only the run owner or an admin may write events.
  if v_owner <> (select auth.uid()) and not (select private.is_admin()) then
    raise exception 'FORBIDDEN';
  end if;

  -- Lock the run row so two requests cannot take the same sequence.
  perform 1 from public.agent_runs where id = p_run_id for update;

  select coalesce(max(sequence), 0) + 1 into v_sequence
  from public.run_events
  where run_id = p_run_id;

  insert into public.run_events (run_id, owner_id, sequence, event_type, payload)
  values (p_run_id, v_owner, v_sequence, p_event_type, coalesce(p_payload, '{}'::jsonb))
  returning * into v_event;

  return v_event;
end;
$$;

revoke all on function public.append_run_event(uuid, text, jsonb)
  from public, anon;
grant execute on function public.append_run_event(uuid, text, jsonb)
  to authenticated;

commit;
