-- The admin chat has three extra settings that a member profile never uses:
-- who the reader is, how open the topic may be, and a higher temperature for a freer voice.
alter table public.assistant_profiles
  add column if not exists audience text not null default '',
  add column if not exists openness text not null default 'conservative';

alter table public.assistant_profiles
  drop constraint if exists assistant_profiles_openness_check;

alter table public.assistant_profiles
  add constraint assistant_profiles_openness_check
  check (openness in ('conservative', 'clinical', 'open'));

-- A member row may not carry admin-only text: clear it and keep the conservative level.
update public.assistant_profiles
  set audience = '', openness = 'conservative'
  where kind = 'member' and (audience <> '' or openness <> 'conservative');
