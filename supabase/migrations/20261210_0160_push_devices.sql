-- SK Team: FCM device tokens. Sending a push is not part of this package;
-- this table only stores the token an app sends after login.

begin;

create table if not exists public.push_devices (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  platform text not null check (platform in ('android', 'ios', 'web')),
  token text not null,
  device_id text not null,
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, device_id)
);

create index if not exists push_devices_owner_idx
  on public.push_devices (owner_id, updated_at desc);

alter table public.push_devices enable row level security;

drop policy if exists push_devices_owner on public.push_devices;
create policy push_devices_owner
  on public.push_devices
  for all
  to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

revoke all on table public.push_devices from anon;
grant select, insert, update, delete on table public.push_devices to authenticated;

commit;
