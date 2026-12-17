-- The owner chat model choice is stored in ai_routing_policies under the dedicated category
-- "owner_chat", so it never changes the model a member or an admin gets. The original category
-- check constraint did not list it and rejected every save. The server also stores the choice in
-- audit_logs as a durable fallback, so the feature works even before this migration is run.

do $$
declare
  constraint_row record;
begin
  for constraint_row in
    select conname
    from pg_constraint
    where conrelid = 'public.ai_routing_policies'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%category%'
  loop
    execute format('alter table public.ai_routing_policies drop constraint %I', constraint_row.conname);
  end loop;
end $$;

alter table public.ai_routing_policies
  add constraint ai_routing_policies_category_check
  check (category in ('content', 'chat', 'coding', 'image', 'media', 'voice', 'music', 'other', 'owner_chat'));
