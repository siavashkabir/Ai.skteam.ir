-- Additive migration: Instagram assistant inside the existing Worker.
-- Platform-neutral table names (`platform`) let WhatsApp / Facebook / YouTube reuse the same
-- history, assistant memory, cost log and scheduler without a rewrite.
-- No secret is readable with the anon/authenticated key; session ciphertext lives in a table with
-- RLS enabled and no grants to client roles.

create extension if not exists pgcrypto;

-- 1) Subscription entitlement with token balance (active plan required for the Instagram section).
create table if not exists public.instagram_entitlements (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  plan_code text not null default 'instagram_subscription',
  status text not null default 'active' check (status in ('active', 'inactive', 'expired')),
  token_limit bigint not null default 0 check (token_limit >= 0),
  tokens_used bigint not null default 0 check (tokens_used >= 0),
  starts_at timestamptz not null default now(),
  expires_at timestamptz,
  activated_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.instagram_entitlements enable row level security;
revoke all on table public.instagram_entitlements from anon;
grant select on table public.instagram_entitlements to authenticated;
drop policy if exists instagram_entitlements_owner_read on public.instagram_entitlements;
create policy instagram_entitlements_owner_read on public.instagram_entitlements
  for select to authenticated using (auth.uid() = owner_id);

-- 2) Stored unofficial-use warning consent (accepted text + exact time).
create table if not exists public.instagram_consents (
  owner_id uuid not null references auth.users(id) on delete cascade,
  platform text not null default 'instagram' check (platform in ('instagram', 'whatsapp', 'facebook', 'youtube')),
  warning_version text not null,
  accepted_at timestamptz not null default now(),
  primary key (owner_id, platform)
);
alter table public.instagram_consents enable row level security;
revoke all on table public.instagram_consents from anon;
grant select on table public.instagram_consents to authenticated;
drop policy if exists instagram_consents_owner_read on public.instagram_consents;
create policy instagram_consents_owner_read on public.instagram_consents
  for select to authenticated using (auth.uid() = owner_id);

-- 3) One active page per member per platform. To change a page: disconnect, then connect again.
create table if not exists public.instagram_accounts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  platform text not null default 'instagram' check (platform in ('instagram', 'whatsapp', 'facebook', 'youtube')),
  external_id text,
  username text,
  display_name text,
  avatar_url text,
  status text not null default 'connected' check (status in ('connected', 'disconnected', 'session_expired')),
  active boolean not null default true,
  consent_accepted_at timestamptz not null,
  connected_at timestamptz not null default now(),
  last_checked_at timestamptz,
  last_error text,
  session_expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists instagram_accounts_one_active_idx
  on public.instagram_accounts (owner_id, platform) where active = true;
create index if not exists instagram_accounts_owner_idx on public.instagram_accounts (owner_id, platform, active);
alter table public.instagram_accounts enable row level security;
revoke all on table public.instagram_accounts from anon;
grant select on table public.instagram_accounts to authenticated;
drop policy if exists instagram_accounts_owner_read on public.instagram_accounts;
create policy instagram_accounts_owner_read on public.instagram_accounts
  for select to authenticated using (auth.uid() = owner_id);

-- 4) Encrypted session material. Never granted to authenticated/anon, never returned by APIs.
create table if not exists public.instagram_sessions (
  account_id uuid primary key references public.instagram_accounts(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  platform text not null default 'instagram' check (platform in ('instagram', 'whatsapp', 'facebook', 'youtube')),
  secret_cipher text not null,
  secret_kind text not null default 'sessionid' check (secret_kind in ('sessionid', 'cookie', 'web_login')),
  csrf_cipher text,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.instagram_sessions enable row level security;
revoke all on table public.instagram_sessions from anon, authenticated;
-- Intentionally no RLS policy: only the service role (Worker) touches ciphertext.

-- 5) Pending web login / two-factor challenge state (encrypted, short-lived).
create table if not exists public.instagram_pending_logins (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  platform text not null default 'instagram' check (platform in ('instagram', 'whatsapp', 'facebook', 'youtube')),
  username text,
  challenge_url text,
  pending_cipher text not null,
  status text not null default 'pending' check (status in ('pending', 'consumed', 'expired')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
alter table public.instagram_pending_logins enable row level security;
revoke all on table public.instagram_pending_logins from anon, authenticated;
-- No client policy: challenge cookies stay on the server.

-- 6) Durable action history: posts, stories, profile edits, comments, DMs, likes, follows.
create table if not exists public.instagram_actions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  account_id uuid not null references public.instagram_accounts(id) on delete cascade,
  platform text not null default 'instagram' check (platform in ('instagram', 'whatsapp', 'facebook', 'youtube')),
  action_type text not null check (action_type in ('post', 'story', 'profile_update', 'comment', 'dm', 'like', 'follow')),
  status text not null default 'draft' check (status in ('draft', 'queued', 'scheduled', 'publishing', 'published', 'failed', 'needs_review')),
  title text,
  caption text,
  media_path text,
  media_type text,
  target_ref text,
  params jsonb not null default '{}'::jsonb,
  result jsonb,
  scheduled_at timestamptz,
  timezone text not null default 'Asia/Tehran',
  idempotency_key text,
  attempt_count integer not null default 0,
  started_at timestamptz,
  published_at timestamptz,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists instagram_actions_idempotency_idx
  on public.instagram_actions (owner_id, idempotency_key) where idempotency_key is not null;
create index if not exists instagram_actions_account_created_idx
  on public.instagram_actions (owner_id, account_id, created_at desc);
create index if not exists instagram_actions_due_idx
  on public.instagram_actions (status, scheduled_at) where scheduled_at is not null;
alter table public.instagram_actions enable row level security;
revoke all on table public.instagram_actions from anon;
grant select on table public.instagram_actions to authenticated;
drop policy if exists instagram_actions_owner_read on public.instagram_actions;
create policy instagram_actions_owner_read on public.instagram_actions
  for select to authenticated using (auth.uid() = owner_id);

-- 7) Real per-call usage attached to the action it helped create (prices are added later by owner).
create table if not exists public.instagram_action_usage (
  id uuid primary key default gen_random_uuid(),
  action_id uuid references public.instagram_actions(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  platform text not null default 'instagram' check (platform in ('instagram', 'whatsapp', 'facebook', 'youtube')),
  kind text not null check (kind in ('text', 'image')),
  provider text,
  model text,
  prompt_tokens integer not null default 0,
  completion_tokens integer not null default 0,
  total_tokens integer not null default 0,
  images integer not null default 0,
  usage_log_id text,
  created_at timestamptz not null default now()
);
create index if not exists instagram_action_usage_action_idx on public.instagram_action_usage (action_id, created_at);
create index if not exists instagram_action_usage_owner_idx on public.instagram_action_usage (owner_id, created_at desc);
alter table public.instagram_action_usage enable row level security;
revoke all on table public.instagram_action_usage from anon;
grant select on table public.instagram_action_usage to authenticated;
drop policy if exists instagram_action_usage_owner_read on public.instagram_action_usage;
create policy instagram_action_usage_owner_read on public.instagram_action_usage
  for select to authenticated using (auth.uid() = owner_id);

-- 8) Persistent assistant history (survives model changes and reconnects).
create table if not exists public.instagram_assistant_messages (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  account_id uuid references public.instagram_accounts(id) on delete cascade,
  platform text not null default 'instagram' check (platform in ('instagram', 'whatsapp', 'facebook', 'youtube')),
  role text not null check (role in ('user', 'assistant', 'tool', 'system')),
  content text not null default '',
  tool_name text,
  tool_payload jsonb,
  action_id uuid references public.instagram_actions(id) on delete set null,
  model text,
  prompt_tokens integer not null default 0,
  completion_tokens integer not null default 0,
  total_tokens integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists instagram_assistant_messages_account_idx
  on public.instagram_assistant_messages (owner_id, account_id, created_at);
alter table public.instagram_assistant_messages enable row level security;
revoke all on table public.instagram_assistant_messages from anon;
grant select on table public.instagram_assistant_messages to authenticated;
drop policy if exists instagram_assistant_messages_owner_read on public.instagram_assistant_messages;
create policy instagram_assistant_messages_owner_read on public.instagram_assistant_messages
  for select to authenticated using (auth.uid() = owner_id);

-- 9) One durable status summary per page; read in one step by the assistant tool.
create table if not exists public.instagram_account_status (
  account_id uuid primary key references public.instagram_accounts(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  platform text not null default 'instagram' check (platform in ('instagram', 'whatsapp', 'facebook', 'youtube')),
  summary jsonb not null default '{}'::jsonb,
  generated_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.instagram_account_status enable row level security;
revoke all on table public.instagram_account_status from anon;
grant select on table public.instagram_account_status to authenticated;
drop policy if exists instagram_account_status_owner_read on public.instagram_account_status;
create policy instagram_account_status_owner_read on public.instagram_account_status
  for select to authenticated using (auth.uid() = owner_id);

-- 10) Atomic claim for due scheduled actions. A claimed row cannot be claimed again.
create or replace function public.instagram_claim_due_actions(p_limit integer default 10)
returns setof public.instagram_actions
language sql
security definer
set search_path = public
as $$
  update public.instagram_actions a
     set status = 'publishing',
         started_at = now(),
         attempt_count = coalesce(a.attempt_count, 0) + 1,
         updated_at = now()
   where a.id in (
     select id
       from public.instagram_actions
      where status in ('scheduled', 'queued')
        and scheduled_at is not null
        and scheduled_at <= now()
      order by scheduled_at asc
      for update skip locked
      limit greatest(1, least(coalesce(p_limit, 10), 50))
   )
  returning a.*;
$$;
revoke all on function public.instagram_claim_due_actions(integer) from public, anon, authenticated;
grant execute on function public.instagram_claim_due_actions(integer) to service_role;

-- 11) Atomic token deduction against the active subscription. Returns a JSON verdict.
create or replace function public.consume_instagram_tokens(p_owner uuid, p_tokens bigint)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  ent public.instagram_entitlements%rowtype;
  cost bigint := greatest(coalesce(p_tokens, 0), 0);
begin
  select * into ent from public.instagram_entitlements where owner_id = p_owner for update;
  if not found or ent.status <> 'active' or ent.token_limit <= 0 then
    return jsonb_build_object('allowed', false, 'reason', 'SUBSCRIPTION_REQUIRED');
  end if;
  if ent.expires_at is not null and ent.expires_at <= now() then
    return jsonb_build_object('allowed', false, 'reason', 'EXPIRED');
  end if;
  if ent.tokens_used + cost > ent.token_limit then
    return jsonb_build_object('allowed', false, 'reason', 'TOKEN_LIMIT_REACHED', 'tokens_used', ent.tokens_used, 'token_limit', ent.token_limit);
  end if;
  update public.instagram_entitlements
     set tokens_used = tokens_used + cost,
         updated_at = now()
   where owner_id = p_owner
   returning * into ent;
  return jsonb_build_object('allowed', true, 'tokens_used', ent.tokens_used, 'token_limit', ent.token_limit, 'remaining', ent.token_limit - ent.tokens_used);
end;
$$;
revoke all on function public.consume_instagram_tokens(uuid, bigint) from public, anon, authenticated;
grant execute on function public.consume_instagram_tokens(uuid, bigint) to service_role;

-- 12) Admin audit helper is not needed: admin changes go through the existing audit_logs table.
