-- Small conversation memory for each member.
--
-- Each row is one remembered item: the name, something the member said matters, or a preference.
-- The member owns the rows; the server reads them for their own turns only, so one member's memory
-- can never reach another member. A member can switch memory off and forget one item.

create table if not exists public.member_memories (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('name', 'fact', 'preference')),
  body text not null check (char_length(body) between 1 and 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, kind, body)
);

create index if not exists member_memories_owner_idx
  on public.member_memories (owner_id, updated_at desc);

alter table public.member_memories enable row level security;

drop policy if exists member_memories_owner_read on public.member_memories;
create policy member_memories_owner_read on public.member_memories
  for select to authenticated
  using (owner_id = (select auth.uid()));

-- The server writes and deletes with the service key only.
revoke all on table public.member_memories from anon, authenticated;
grant select on table public.member_memories to authenticated;

alter table public.profiles
  add column if not exists memory_enabled boolean not null default true;

comment on column public.profiles.memory_enabled is
  'true = the member allows a small memory for personal answers.';
