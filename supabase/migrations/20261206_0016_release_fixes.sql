-- Release fixes for the SK assistant. Safe to run once on top of 0001-0015.
-- Review notes (what each block fixes) are in docs/CHANGES-fa.md.

-- 1) RLS helper must be callable by the signed-in role, otherwise every policy
--    that mentions private.is_admin() can fail with "permission denied".
grant usage on schema private to authenticated;
grant execute on function private.is_admin() to authenticated;

-- 2) Members may only write the columns they own. Status / scan / policy columns
--    are set by the server, never by the browser.
revoke insert, update on table public.jobs from anon, authenticated;
grant insert (owner_id, workspace_id, summary) on table public.jobs to authenticated;

revoke insert, update on table public.files from anon, authenticated;
grant insert (owner_id, workspace_id, conversation_id, object_key, original_name, mime_type, size_bytes, sha256) on table public.files to authenticated;
grant update (original_name, workspace_id, conversation_id) on table public.files to authenticated;

revoke insert, update on table public.workspaces from anon, authenticated;
grant insert (owner_id, name, slug, description) on table public.workspaces to authenticated;
grant update (name, description, archived_at) on table public.workspaces to authenticated;
alter table public.workspaces alter column owner_id set default auth.uid();

revoke insert, update, delete on table public.service_connections from anon, authenticated;

-- 3) Orders are created and decided by the server only (price comes from a package).
drop policy if exists orders_member_insert on public.orders;
drop policy if exists orders_admin_update on public.orders;
revoke insert, update, delete on table public.orders from anon, authenticated;

create table if not exists public.credit_packages (
  code text primary key check (code ~ '^[a-z0-9_-]{2,40}$'),
  title text not null,
  credits bigint not null check (credits > 0),
  amount_minor bigint not null check (amount_minor >= 0),
  currency text not null default 'IRR',
  active boolean not null default true,
  sort_order integer not null default 0,
  updated_at timestamptz not null default now()
);
alter table public.credit_packages enable row level security;
drop policy if exists credit_packages_read on public.credit_packages;
drop policy if exists credit_packages_admin_write on public.credit_packages;
create policy credit_packages_read on public.credit_packages for select to authenticated
  using (active or (select private.is_admin()));
create policy credit_packages_admin_write on public.credit_packages for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
grant select, insert, update, delete on public.credit_packages to authenticated;

-- 4) Billing settings (singleton). Credits are charged per 1000 model tokens.
create table if not exists public.billing_settings (
  id boolean primary key default true check (id),
  credits_per_1k_tokens numeric(12,4) not null default 1 check (credits_per_1k_tokens >= 0),
  free_grant_credits bigint not null default 0 check (free_grant_credits >= 0),
  min_balance_to_chat bigint not null default 1,
  updated_at timestamptz not null default now()
);
alter table public.billing_settings enable row level security;
drop policy if exists billing_settings_admin_only on public.billing_settings;
create policy billing_settings_admin_only on public.billing_settings for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
grant select, insert, update, delete on public.billing_settings to authenticated;
insert into public.billing_settings(id) values (true) on conflict (id) do nothing;

-- 5) Order approval: one atomic function, callable only by the server (service role).
--    The server verifies the caller is an admin and passes the admin id.
drop function if exists public.approve_order(uuid, uuid);
create or replace function public.approve_order(p_order_id uuid, p_admin_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_ledger_id uuid;
begin
  if not exists (select 1 from public.profiles where id = p_admin_id and role = 'admin' and suspended_at is null) then
    raise exception 'not authorized';
  end if;
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'order not found'; end if;
  if v_order.status <> 'pending' then raise exception 'order already processed'; end if;
  insert into public.credits_ledger(owner_id, kind, amount, idempotency_key, order_id, created_by, note)
  values (v_order.owner_id, 'purchase', v_order.credits, 'order:' || v_order.id::text, v_order.id, p_admin_id, 'تأیید سفارش توسط مدیر')
  returning id into v_ledger_id;
  update public.orders set status = 'paid', approved_by = p_admin_id, approved_at = now() where id = v_order.id;
  insert into public.audit_logs(actor_id, subject_user_id, action, metadata)
  values (p_admin_id, v_order.owner_id, 'admin.order.approve', jsonb_build_object('order_id', v_order.id, 'ledger_id', v_ledger_id));
  return jsonb_build_object('order_id', v_order.id, 'status', 'paid', 'ledger_id', v_ledger_id);
end;
$$;
revoke all on function public.approve_order(uuid, uuid) from public, anon, authenticated;
grant execute on function public.approve_order(uuid, uuid) to service_role;

-- 6) Atomic helpers used by the chat path (service role only).
create or replace function public.add_provider_usage(p_provider_id uuid, p_tokens bigint)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.provider_connections
  set usage_tokens = usage_tokens + greatest(p_tokens, 0),
      last_usage_at = now(), health_status = 'healthy', last_error = null
  where id = p_provider_id;
$$;
revoke all on function public.add_provider_usage(uuid, bigint) from public, anon, authenticated;
grant execute on function public.add_provider_usage(uuid, bigint) to service_role;

create or replace function public.credit_balance(p_owner uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(amount), 0)::bigint from public.credits_ledger where owner_id = p_owner;
$$;
revoke all on function public.credit_balance(uuid) from public, anon, authenticated;
grant execute on function public.credit_balance(uuid) to service_role;

-- 7) Keep profiles.email_verified_at in step with Supabase Auth, and grant the
--    optional free credits to new members.
create or replace function private.sync_email_confirmed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.email_confirmed_at is not null and old.email_confirmed_at is distinct from new.email_confirmed_at then
    update public.profiles set email_verified_at = new.email_confirmed_at where id = new.id;
  end if;
  return new;
end;
$$;
revoke all on function private.sync_email_confirmed() from public, anon, authenticated;
drop trigger if exists on_auth_user_email_confirmed on auth.users;
create trigger on_auth_user_email_confirmed
after update of email_confirmed_at on auth.users
for each row execute procedure private.sync_email_confirmed();

create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_grant bigint;
begin
  insert into public.profiles (id, display_name, email_verified_at)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'name', split_part(coalesce(new.email, ''), '@', 1)), new.email_confirmed_at)
  on conflict (id) do nothing;
  select free_grant_credits into v_grant from public.billing_settings where id = true;
  if coalesce(v_grant, 0) > 0 then
    insert into public.credits_ledger(owner_id, kind, amount, idempotency_key, note)
    values (new.id, 'free_grant', v_grant, 'free-grant:' || new.id::text, 'اعتبار اولیهٔ عضویت')
    on conflict (idempotency_key) do nothing;
  end if;
  return new;
end;
$$;
revoke all on function private.handle_new_user() from public, anon, authenticated;

-- 8) Suspended members cannot write chat messages, even through the API directly.
create or replace function private.is_active_member()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()) and suspended_at is null);
$$;
revoke all on function private.is_active_member() from public, anon;
grant execute on function private.is_active_member() to authenticated;

drop policy if exists messages_member_insert on public.messages;
create policy messages_member_insert on public.messages for insert to authenticated
with check (
  author_id = (select auth.uid()) and actor = 'member' and (select private.is_active_member())
  and exists (select 1 from public.conversations c where c.id = conversation_id and c.owner_id = (select auth.uid()))
);

-- 9) Search across a member's own conversations (RLS applies: SECURITY INVOKER).
create or replace function public.search_conversations(p_query text, p_limit integer default 30)
returns table (id uuid, title text, updated_at timestamptz, snippet text)
language sql
stable
security invoker
set search_path = ''
as $$
  select c.id, c.title, c.updated_at,
         (select left(m.body, 160) from public.messages m
           where m.conversation_id = c.id and m.body ilike '%' || p_query || '%'
           order by m.created_at desc limit 1) as snippet
  from public.conversations c
  where c.archived_at is null
    and (c.title ilike '%' || p_query || '%'
         or exists (select 1 from public.messages m where m.conversation_id = c.id and m.body ilike '%' || p_query || '%'))
  order by c.updated_at desc
  limit least(greatest(p_limit, 1), 100);
$$;
revoke all on function public.search_conversations(text, integer) from public, anon;
grant execute on function public.search_conversations(text, integer) to authenticated;

-- 10) Helpful index for the chat history window.
create index if not exists messages_conversation_created_desc_idx on public.messages(conversation_id, created_at desc);
