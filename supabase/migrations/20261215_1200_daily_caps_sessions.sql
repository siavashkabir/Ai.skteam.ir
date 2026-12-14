-- Daily message cap per member, and the panel session list.
--
-- 1) user_quotas already holds the daily token limit. The owner can now also cap the number of
--    messages per day. NULL means "no cap".
-- 2) member_sessions lists the devices signed in to the panel. A session id travels in the
--    `x-sk-session` header; a revoked id is refused by the server, so "بستن نشست" really closes
--    that device. A new session also closes rows that were idle for more than 30 days.

alter table public.user_quotas
  add column if not exists daily_message_limit bigint
  check (daily_message_limit is null or daily_message_limit >= 0);

create table if not exists public.member_sessions (
  id uuid primary key,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  label text not null default '',
  device text not null default '',
  browser text not null default '',
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  revoked_at timestamptz
);

create index if not exists member_sessions_owner_idx
  on public.member_sessions (owner_id, last_seen_at desc);

alter table public.member_sessions enable row level security;

drop policy if exists member_sessions_owner_read on public.member_sessions;
create policy member_sessions_owner_read on public.member_sessions
  for select to authenticated
  using (owner_id = (select auth.uid()));

-- The server writes and revokes with the service key only.
revoke all on table public.member_sessions from anon, authenticated;
grant select on table public.member_sessions to authenticated;

comment on column public.user_quotas.daily_message_limit is 'Maximum member messages per day. NULL means no cap.';
