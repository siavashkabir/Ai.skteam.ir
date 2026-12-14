-- The owner gets a fourth topic level: full freedom.
-- The panel adds no topic filter and no tone softening of its own; only the model's own limits stay.
-- A member row may never carry it: the second constraint keeps the member level safe even if a bad
-- row is written directly.
alter table public.assistant_profiles
  drop constraint if exists assistant_profiles_openness_check;

alter table public.assistant_profiles
  add constraint assistant_profiles_openness_check
  check (openness in ('conservative', 'clinical', 'open', 'free'));

alter table public.assistant_profiles
  drop constraint if exists assistant_profiles_member_openness_check;

alter table public.assistant_profiles
  add constraint assistant_profiles_member_openness_check
  check (kind <> 'member' or openness <> 'free');

-- The owner starts on the free level with the hot temperature the panel keeps for him.
update public.assistant_profiles
  set openness = 'free', temperature = 1.25
  where kind = 'admin';
