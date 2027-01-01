-- Persistent browser module for the panel: one real browser per member and per site.
--
-- Every table is owner-scoped with RLS: a signed-in member can only ever read or change rows whose
-- owner_id is auth.uid(). Site cookies are stored only as AES-256-GCM ciphertext
-- (`state_cipher`), bound with AAD to the row id, the owner and the site, so a ciphertext copied to
-- another member or another site never decrypts. Login cards never have a password, 2FA code,
-- cookie or token column: the member logs in themselves in the remote browser.

create table if not exists public.browser_sessions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  site text not null check (char_length(site) between 1 and 255),
  status text not null default 'active' check (status in ('active', 'login_required', 'expired', 'closed')),
  engine_session_id text not null default '',
  current_url text,
  current_title text,
  tabs jsonb not null default '[]'::jsonb,
  active_tab_id text,
  live_view_url text,
  last_error text,
  last_used_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  expires_at timestamptz,
  unique (owner_id, site)
);

create index if not exists browser_sessions_owner_last_used_idx
  on public.browser_sessions (owner_id, last_used_at desc);

create table if not exists public.browser_site_sessions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  site text not null check (char_length(site) between 1 and 255),
  state_cipher text not null,
  key_version integer not null default 1 check (key_version >= 1),
  cookie_count integer not null default 0 check (cookie_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, site)
);

create index if not exists browser_site_sessions_owner_idx
  on public.browser_site_sessions (owner_id, updated_at desc);

create table if not exists public.browser_login_cards (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  session_id uuid not null references public.browser_sessions(id) on delete cascade,
  site text not null check (char_length(site) between 1 and 255),
  login_url text not null,
  live_view_url text,
  status text not null default 'pending' check (status in ('pending', 'completed', 'cancelled', 'expired')),
  message text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '15 minutes'),
  resolved_at timestamptz
);

create index if not exists browser_login_cards_owner_status_idx
  on public.browser_login_cards (owner_id, status, created_at desc);
create index if not exists browser_login_cards_session_idx
  on public.browser_login_cards (session_id);

alter table public.browser_sessions enable row level security;
alter table public.browser_site_sessions enable row level security;
alter table public.browser_login_cards enable row level security;

drop policy if exists browser_sessions_owner_all on public.browser_sessions;
create policy browser_sessions_owner_all on public.browser_sessions
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

drop policy if exists browser_site_sessions_owner_all on public.browser_site_sessions;
create policy browser_site_sessions_owner_all on public.browser_site_sessions
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

drop policy if exists browser_login_cards_owner_all on public.browser_login_cards;
create policy browser_login_cards_owner_all on public.browser_login_cards
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

revoke all on table public.browser_sessions from anon;
revoke all on table public.browser_site_sessions from anon;
revoke all on table public.browser_login_cards from anon;

grant select, insert, update, delete on table public.browser_sessions to authenticated;
grant select, insert, update, delete on table public.browser_site_sessions to authenticated;
grant select, insert, update, delete on table public.browser_login_cards to authenticated;

grant all on table public.browser_sessions to service_role;
grant all on table public.browser_site_sessions to service_role;
grant all on table public.browser_login_cards to service_role;

comment on table public.browser_sessions is
  'One persistent browser session per member and site (owner-only RLS). Tabs are kept as ordered jsonb.';
comment on table public.browser_site_sessions is
  'Encrypted cookie/storage state per member and site. state_cipher is AES-256-GCM with AAD = row id + owner + site.';
comment on table public.browser_login_cards is
  'Login confirmation cards shown to the member in the panel. Never stores a password, a 2FA code, a cookie or a token.';
