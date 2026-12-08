-- 0018: personas (saved prompts / AI personalities) and server-controlled file uploads.
-- Run after 0017. Idempotent.

-- =============================================================================
-- A) PERSONAS
-- =============================================================================
create table if not exists public.personas (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  description text check (description is null or char_length(description) <= 300),
  system_prompt text not null check (char_length(system_prompt) between 1 and 8000),
  language text check (language is null or language ~ '^[a-z]{2,3}(-[a-z0-9]{2,8})?$'),
  visibility text not null default 'private' check (visibility in ('private', 'public')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists personas_owner_idx on public.personas (owner_id, updated_at desc);
create index if not exists personas_public_idx on public.personas (visibility) where visibility = 'public';

alter table public.personas enable row level security;
drop policy if exists personas_read on public.personas;
create policy personas_read on public.personas for select to authenticated
  using (owner_id = (select auth.uid()) or visibility = 'public');
-- Members read through RLS; every write goes through the Worker (validation, limits, admin-only publishing).
revoke all on table public.personas from anon, authenticated;
grant select on public.personas to authenticated;

-- A conversation remembers its persona; deleting the persona keeps the conversation.
alter table public.conversations add column if not exists persona_id uuid references public.personas(id) on delete set null;
create index if not exists conversations_persona_idx on public.conversations (persona_id);

-- =============================================================================
-- B) FILES: uploads use one-time signed URLs issued by the Worker
-- =============================================================================
-- The bucket already limits size (50 MB) and types (migration 0004). Direct browser uploads with the
-- member's own session are closed; the Worker records the metadata after checking the stored object.
drop policy if exists sk_private_files_insert on storage.objects;
drop policy if exists sk_private_files_update on storage.objects;
revoke insert, update on table public.files from anon, authenticated;
-- Reading and deleting files stay as they are (select / delete policies from 0004 and 0016).

-- Provider rows no longer carry the key (keys live in ai_provider_keys); keep the legacy column but make it optional.
alter table public.provider_connections alter column secret_ref drop not null;
