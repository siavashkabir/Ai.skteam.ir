begin;

create table if not exists public.teams (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  slug text not null unique,
  status text not null default 'active'
    check (status in ('active', 'suspended', 'archived')),
  monthly_credit_limit bigint null
    check (monthly_credit_limit is null or monthly_credit_limit >= 0),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists teams_owner_idx
  on public.teams(owner_id, created_at desc);

create table if not exists public.team_members (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'member'
    check (role in ('owner', 'admin', 'member', 'viewer')),
  status text not null default 'active'
    check (status in ('invited', 'active', 'suspended')),
  daily_credit_limit bigint null
    check (daily_credit_limit is null or daily_credit_limit >= 0),
  joined_at timestamptz null,
  created_at timestamptz not null default now(),
  unique(team_id, user_id)
);

create index if not exists team_members_user_idx
  on public.team_members(user_id, status);

create table if not exists public.team_invitations (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  invited_by uuid not null references public.profiles(id) on delete cascade,
  email text not null,
  role text not null default 'member'
    check (role in ('admin', 'member', 'viewer')),
  token_hash text not null unique,
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'revoked', 'expired')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists team_invitations_team_idx
  on public.team_invitations(team_id, created_at desc);

create table if not exists public.usage_alert_rules (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  team_id uuid null references public.teams(id) on delete cascade,
  metric text not null
    check (metric in ('daily_credits', 'monthly_credits', 'provider_errors', 'job_failures')),
  threshold bigint not null check (threshold >= 0),
  enabled boolean not null default true,
  last_triggered_at timestamptz null,
  created_at timestamptz not null default now()
);

create table if not exists public.system_incidents (
  id uuid primary key default gen_random_uuid(),
  severity text not null check (severity in ('info', 'warning', 'critical')),
  source text not null,
  title text not null,
  details jsonb not null default '{}'::jsonb,
  status text not null default 'open'
    check (status in ('open', 'investigating', 'resolved')),
  opened_at timestamptz not null default now(),
  resolved_at timestamptz null
);

create index if not exists system_incidents_status_idx
  on public.system_incidents(status, opened_at desc);

alter table public.teams enable row level security;
alter table public.team_members enable row level security;
alter table public.team_invitations enable row level security;
alter table public.usage_alert_rules enable row level security;
alter table public.system_incidents enable row level security;

drop policy if exists teams_member_read on public.teams;
create policy teams_member_read on public.teams
  for select to authenticated
  using (
    owner_id = (select auth.uid())
    or exists (
      select 1 from public.team_members tm
      where tm.team_id = teams.id
        and tm.user_id = (select auth.uid())
        and tm.status = 'active'
    )
    or (select private.is_admin())
  );

drop policy if exists teams_owner_insert on public.teams;
create policy teams_owner_insert on public.teams
  for insert to authenticated
  with check (owner_id = (select auth.uid()) or (select private.is_admin()));

drop policy if exists teams_owner_update on public.teams;
create policy teams_owner_update on public.teams
  for update to authenticated
  using (owner_id = (select auth.uid()) or (select private.is_admin()))
  with check (owner_id = (select auth.uid()) or (select private.is_admin()));

drop policy if exists team_members_visible on public.team_members;
create policy team_members_visible on public.team_members
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or exists (
      select 1 from public.teams t
      where t.id = team_members.team_id
        and t.owner_id = (select auth.uid())
    )
    or (select private.is_admin())
  );

drop policy if exists alert_owner_all on public.usage_alert_rules;
create policy alert_owner_all on public.usage_alert_rules
  for all to authenticated
  using (owner_id = (select auth.uid()) or (select private.is_admin()))
  with check (owner_id = (select auth.uid()) or (select private.is_admin()));

drop policy if exists incidents_admin_read on public.system_incidents;
create policy incidents_admin_read on public.system_incidents
  for select to authenticated
  using ((select private.is_admin()));

revoke all on public.teams from anon;
revoke all on public.team_members from anon;
revoke all on public.team_invitations from anon;
revoke all on public.usage_alert_rules from anon;
revoke all on public.system_incidents from anon;

grant select, insert, update on public.teams to authenticated;
grant select on public.team_members to authenticated;
grant select on public.team_invitations to authenticated;
grant select, insert, update, delete on public.usage_alert_rules to authenticated;
grant select on public.system_incidents to authenticated;

commit;
