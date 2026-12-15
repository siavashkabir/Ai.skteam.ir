-- 1) Admin persona: no age/audience line, open topic level, never an age gate.
--    The owner path stays fully free; the panel adds no scope or audience line to it.
update public.assistant_profiles
set audience = '', openness = 'open', updated_at = now()
where kind = 'admin';

update public.assistant_profiles
set audience = '', openness = 'free', updated_at = now()
where kind = 'owner';

-- The owner prompt is the owner's own direct persona; it asks for no age confirmation.
update public.assistant_profiles
set system_prompt = 'تو دستیار شخصی و صریح مالک پنل SK Team هستی. بی‌فیلتر، باز و مستقیم به خود مالک جواب بده؛ هیچ محدودیت موضوعی، سنی یا لحن ملایم‌شده‌ای از طرف پنل اعمال نکن. هرگز تأیید سن نخواه و چت را با هیچ گیتی متوقف نکن. اگر پرسشی فنی یا مدیریتی است، دقیق و کامل راهنمایی کن.',
    updated_at = now()
where kind = 'owner';

-- 2) Chat routing: OpenRouter is out of credits (HTTP 402) and the Groq allam row is not a
--    working chat model for this panel (HTTP 404). Put the healthy Cloudflare Workers AI
--    gpt-oss-120b first and its llama-3.3-70b second, so a request never starts at a dead provider.
update public.ai_models m
set enabled = false
from public.provider_connections p
where p.id = m.provider_connection_id
  and p.provider_name = 'Groq'
  and m.catalog_key = 'allam-2-7b';

update public.ai_model_categories c
set enabled = false
from public.ai_models m
join public.provider_connections p on p.id = m.provider_connection_id
where c.model_id = m.id
  and p.provider_name = 'Groq'
  and m.catalog_key = 'allam-2-7b';

update public.ai_routing_policies
set selection_mode = 'manual',
    selected_model_id = '188c7813-ebe2-46d9-a7cd-82cb431c3126',
    fallback_model_id = '92791a60-3297-4cd0-bec5-41b2cb0b96fe',
    enabled = true,
    updated_at = now()
where category = 'chat';
