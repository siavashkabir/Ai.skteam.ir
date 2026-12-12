-- One source of truth for the assistant prompt.
--
-- The old "AI personality" tab wrote to admin_ai_profiles and no longer has any effect. This
-- function copies that content into the admin row of assistant_profiles, but only when the admin
-- row is missing or still holds the default text. It can run many times without duplicating or
-- overwriting a prompt the owner edited by hand.

create or replace function public.seed_assistant_admin_profile()
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  legacy record;
  current_prompt text;
begin
  select assistant_name, system_prompt, response_style, language_policy
    into legacy
    from public.admin_ai_profiles
   where id = true;

  if legacy is null or coalesce(btrim(legacy.system_prompt), '') = '' then
    return false;
  end if;

  select system_prompt into current_prompt
    from public.assistant_profiles
   where kind = 'admin';

  if current_prompt is not null
     and btrim(current_prompt) <> ''
     and btrim(current_prompt) <> 'تو دستیار شخصی و حرفه‌ای مدیر پنل SK Team هستی.' then
    return false;
  end if;

  insert into public.assistant_profiles (
    kind, display_name, system_prompt, tone, response_style, language_policy,
    temperature, top_p, max_tokens, history_mode, updated_at
  ) values (
    'admin',
    coalesce(nullif(btrim(legacy.assistant_name), ''), 'دستیار شخصی مدیر SK Team'),
    legacy.system_prompt,
    'professional',
    coalesce(nullif(btrim(legacy.response_style), ''), 'detailed'),
    coalesce(nullif(btrim(legacy.language_policy), ''), 'user-language'),
    0.9, 0.95, 4096, 'full', now()
  )
  on conflict (kind) do update set
    display_name = excluded.display_name,
    system_prompt = excluded.system_prompt,
    response_style = excluded.response_style,
    language_policy = excluded.language_policy,
    updated_at = now()
  where btrim(public.assistant_profiles.system_prompt) = ''
     or public.assistant_profiles.system_prompt = 'تو دستیار شخصی و حرفه‌ای مدیر پنل SK Team هستی.';

  return true;
end;
$function$;

revoke all on function public.seed_assistant_admin_profile() from public;
grant execute on function public.seed_assistant_admin_profile() to service_role;
