-- A third assistant profile: the owner's own prompt.
--
-- Until now one "admin" profile served both the panel owner and every admin, so an admin answered
-- with the owner's behavior. The owner now has its own row; the admin row stays the admin's own.
-- The owner row starts as a copy of the current admin row, so nothing changes until the owner edits it.

alter table public.assistant_profiles
  drop constraint if exists assistant_profiles_kind_check;
alter table public.assistant_profiles
  add constraint assistant_profiles_kind_check check (kind in ('member', 'admin', 'owner'));

insert into public.assistant_profiles
  (kind, display_name, system_prompt, tone, response_style, language_policy, temperature, top_p, max_tokens, history_mode, audience, openness)
select
  'owner', display_name, system_prompt, tone, response_style, language_policy,
  temperature, top_p, max_tokens, history_mode, audience, openness
from public.assistant_profiles
where kind = 'admin'
on conflict (kind) do nothing;

-- If the database had no admin row at all, the owner still gets a valid row.
insert into public.assistant_profiles (kind)
select 'owner'
where not exists (select 1 from public.assistant_profiles where kind = 'owner')
on conflict (kind) do nothing;

comment on column public.assistant_profiles.kind is
  'member = كل اعضا، admin = مديران (نه مالک)، owner = مالک پنل.';
