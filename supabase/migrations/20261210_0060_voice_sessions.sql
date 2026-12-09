begin;

create table if not exists public.voice_sessions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  workspace_id uuid null references public.workspaces(id) on delete set null,
  persona_id uuid null,
  mode text not null default 'conversation'
    check (mode in ('conversation', 'transcribe', 'tts')),
  status text not null default 'created'
    check (status in ('created', 'active', 'ended', 'failed')),
  stt_model text null,
  tts_model text null,
  reservation_id uuid null references public.credit_reservations(id) on delete set null,
  metadata jsonb not null default '{}'::jsonb,
  started_at timestamptz null,
  ended_at timestamptz null,
  created_at timestamptz not null default now()
);

create index if not exists voice_sessions_owner_idx
  on public.voice_sessions (owner_id, created_at desc);

create table if not exists public.voice_turns (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.voice_sessions(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  transcript text null,
  audio_path text null,
  tokens integer not null default 0 check (tokens >= 0),
  created_at timestamptz not null default now()
);

create index if not exists voice_turns_session_idx
  on public.voice_turns (session_id, created_at);

alter table public.voice_sessions enable row level security;
alter table public.voice_turns enable row level security;

drop policy if exists voice_sessions_owner_all on public.voice_sessions;
create policy voice_sessions_owner_all on public.voice_sessions
  for all to authenticated
  using (owner_id = (select auth.uid()) or (select private.is_admin()))
  with check (owner_id = (select auth.uid()) or (select private.is_admin()));

drop policy if exists voice_turns_owner_read on public.voice_turns;
create policy voice_turns_owner_read on public.voice_turns
  for select to authenticated
  using (owner_id = (select auth.uid()) or (select private.is_admin()));

revoke all on public.voice_sessions from anon;
revoke all on public.voice_turns from anon;

grant select, insert, update on public.voice_sessions to authenticated;
grant select on public.voice_turns to authenticated;

commit;
