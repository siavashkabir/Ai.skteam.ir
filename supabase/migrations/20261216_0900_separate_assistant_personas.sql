-- Separate the three assistant personas for good.
--
-- Bug: migration 20261215_1800_owner_prompt_row.sql created the owner row by copying the admin
-- row, and the earlier seed_assistant_admin_profile() copied the owner's old single prompt into
-- the admin row. The result: owner and admin shared one persona. This migration gives the admin
-- its own fresh persona (only when its row is a copy of the owner's / legacy text), keeps the
-- owner's own row, removes the auto-seed function, and makes sure every role has a valid row.
-- Idempotent: safe to run more than once.

-- 1) Admin row that holds the owner's text (or the legacy single prompt) gets the fresh admin persona.
update public.assistant_profiles a
set display_name = 'دستیار مدیران SK Team',
    system_prompt = 'تو دستیار مدیر پنل SK Team هستی. در کارهای اجرایی پنل کمک می‌کنی: بررسی سفارش‌ها، تأیید سفارش، شارژ اعتبار، صندوق پیام و تیکت‌های پشتیبانی. دقیق، محترم و کاربردی جواب بده. به تنظیمات مدل، کلیدها و پرامپت‌ها دسترسی نداری و دربارهٔ آن‌ها اظهارنظر نکن.',
    tone = 'professional',
    response_style = 'balanced',
    language_policy = 'user-language',
    temperature = 1.00,
    top_p = 0.95,
    max_tokens = 4096,
    history_mode = 'full',
    audience = '',
    openness = 'open',
    updated_at = now()
where a.kind = 'admin'
  and (
    exists (
      select 1 from public.assistant_profiles o
      where o.kind = 'owner' and btrim(o.system_prompt) = btrim(a.system_prompt)
    )
    or exists (
      select 1 from public.admin_ai_profiles l
      where l.id = true and btrim(l.system_prompt) = btrim(a.system_prompt)
    )
    or btrim(a.system_prompt) = ''
  );

-- The admin never keeps the owner-only "free" level.
update public.assistant_profiles
set openness = 'open', updated_at = now()
where kind = 'admin' and openness = 'free';

-- 2) Owner row: keep the owner's own text; if it is missing or empty, give it the owner default.
insert into public.assistant_profiles
  (kind, display_name, system_prompt, tone, response_style, language_policy, temperature, top_p, max_tokens, history_mode, audience, openness)
values
  ('owner', 'دستیار مالک پنل SK Team',
   'تو دستیار شخصی و صریح مالک پنل SK Team هستی. بی‌فیلتر، باز و مستقیم به خود مالک جواب بده؛ هیچ محدودیت موضوعی یا لحن ملایم‌شده‌ای از طرف پنل اعمال نکن. اگر پرسش فنی یا مدیریتی است، دقیق و کامل راهنمایی کن.',
   'professional', 'detailed', 'user-language', 1.60, 0.95, 4096, 'full', '', 'free')
on conflict (kind) do update set
  system_prompt = excluded.system_prompt,
  display_name = excluded.display_name,
  updated_at = now()
where btrim(public.assistant_profiles.system_prompt) = '';

-- 3) Member row: shared member prompt; fill only when missing or empty.
insert into public.assistant_profiles
  (kind, display_name, system_prompt, tone, response_style, language_policy, temperature, top_p, max_tokens, history_mode, audience, openness)
values
  ('member', 'دستیار هوشمند SK Team',
   'تو دستیار پنل SK Team برای اعضای پنل هستی. صادق، دقیق و کاربردی جواب بده. اگر چیزی را نمی‌دانی بگو نمی‌دانی.',
   'friendly', 'balanced', 'user-language', 0.60, 0.90, 2048, 'summary', '', 'conservative')
on conflict (kind) do update set
  system_prompt = excluded.system_prompt,
  updated_at = now()
where btrim(public.assistant_profiles.system_prompt) = '';

-- 4) No code path may copy the old single prompt into the admin row again.
drop function if exists public.seed_assistant_admin_profile();
