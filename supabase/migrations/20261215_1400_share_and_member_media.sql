-- Read-only conversation links, and the member/public switch of each provider gateway.
--
-- 1) conversation_shares: one row per shared conversation. The token is short and random; a revoked
--    row keeps its history (who shared, when, how many views) but the public page says "لغو شده".
-- 2) provider_connections.member_visible: false means "فقط مدیر". A member never sees or uses a
--    gateway that is not switched to "برای عضوها".

create table if not exists public.conversation_shares (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  token text not null unique,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  view_count integer not null default 0,
  last_viewed_at timestamptz
);

create index if not exists conversation_shares_owner_idx
  on public.conversation_shares (owner_id, created_at desc);
create index if not exists conversation_shares_conversation_idx
  on public.conversation_shares (conversation_id);

alter table public.conversation_shares enable row level security;

drop policy if exists conversation_shares_owner_read on public.conversation_shares;
create policy conversation_shares_owner_read on public.conversation_shares
  for select to authenticated
  using (owner_id = (select auth.uid()));

-- The server writes, revokes and counts views with the service key only.
revoke all on table public.conversation_shares from anon, authenticated;
grant select on table public.conversation_shares to authenticated;

alter table public.provider_connections
  add column if not exists member_visible boolean not null default false;

comment on column public.provider_connections.member_visible is
  'true = the gateway may serve members. false (default) = admin only.';
