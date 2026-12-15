-- 1. The owner persona is a direct, unfiltered assistant, not a romantic companion.
--    The previous row was a copy of a personal "virtual wife" prompt and answered the owner
--    with "عشقم" even for technical questions.
update public.assistant_profiles
set
  display_name = 'دستیار مالک پنل SK Team',
  system_prompt = 'تو دستیار شخصی و صریح مالک پنل SK Team هستی. بی‌فیلتر، باز و مستقیم به خود مالک جواب بده؛ هیچ محدودیت موضوعی یا لحن ملایم‌شده‌ای از طرف پنل اعمال نکن. اگر پرسشی فنی یا مدیریتی است، دقیق و کامل راهنمایی کن.',
  tone = 'professional',
  response_style = 'detailed',
  language_policy = 'user-language',
  temperature = 1.0,
  audience = '',
  openness = 'free',
  updated_at = now()
where kind = 'owner';

-- 2. OWNER_EMAIL is siavashkabir.sk@gmail.com. The second account (sk.team.it@gmail.com) was
--    marked super_admin, so it saw the owner panel and got the owner prompt. Make it a plain admin:
--    it keeps orders, credit charge, inbox and tickets, and gets the admin prompt.
update public.profiles
set role = 'admin'
where id = '0e3437e9-a4c8-47cd-b371-ea50ab4dcf40'
  and role = 'super_admin';

-- 3. Image generation: use the healthy Cloudflare Workers AI flux-1-schnell model.
--    OpenRouter's catalog rows were miscategorized as image (Claude and chat models), so the
--    readiness card showed "Op touter · openai/gpt-5.4-image-2". Disable those image rows,
--    enable the Cloudflare flux model, expose the Cloudflare provider to members, and keep the
--    Everypixel analysis API out of the image chain.
update public.ai_models
set enabled = false
where provider_connection_id = '70182078-224d-4ff8-a652-be9752e244a9'
  and category = 'image';

update public.ai_models
set enabled = true
where provider_connection_id = 'e395fee3-b6ca-4dc0-9a05-6c4708808c8b'
  and catalog_key = '@cf/black-forest-labs/flux-1-schnell';

update public.provider_connections
set display_name = 'OpenRouter'
where id = '70182078-224d-4ff8-a652-be9752e244a9'
  and provider_name = 'OpenRouter'
  and display_name = 'Op touter';

update public.provider_connections
set member_visible = true
where id = 'e395fee3-b6ca-4dc0-9a05-6c4708808c8b'
  and provider_name = 'Cloudflare Workers AI';

update public.provider_connections
set metadata = jsonb_set(coalesce(metadata, '{}'::jsonb), '{media_kinds}', '["video"]'::jsonb)
where id = '677e890b-d09f-4418-b577-5923926fdcca'
  and provider_name = 'Everypixel';
