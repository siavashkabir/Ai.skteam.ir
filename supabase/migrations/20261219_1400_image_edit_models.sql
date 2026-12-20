-- Image editing without paid credit: Cloudflare Workers AI FLUX.2 [klein] 4B edits two uploaded
-- photos (person + garment) with the existing Cloudflare key and the free Workers AI allowance.
-- The two older stable-diffusion models are in the catalog as editable, but live tests showed
-- runway img2img answers 403 (removed) and SDXL base 1.0 answers 410 (deprecated 2026-11-20).
-- Gemini 2.5 flash image is marked ineffective after its live 429 (no image output on free tier).

insert into public.ai_models (provider_connection_id, catalog_key, category, capabilities, enabled, visible_to_member, availability_status, source)
select p.id, m.catalog_key, 'image', m.capabilities, false, false, 'available', 'provider-catalog'
from public.provider_connections p
join (values
  ('@cf/runwayml/stable-diffusion-v1-5-img2img', '{"image_edit": true, "ineffective": true, "ineffectiveReason": "تست واقعی img2img روی Cloudflare: HTTP 403؛ این مدل از Workers AI حذف شده است."}'::jsonb),
  ('@cf/stabilityai/stable-diffusion-xl-base-1.0', '{"image_edit": true, "ineffective": true, "ineffectiveReason": "تست واقعی img2img روی Cloudflare: HTTP 410؛ این مدل در ۲۰۲۶-۱۱-۲۰ بازنشسته شده است."}'::jsonb)
) as m(catalog_key, capabilities) on true
where p.provider_name = 'Cloudflare Workers AI'
  and lower(coalesce(p.endpoint, '')) like '%api.cloudflare.com%'
on conflict (provider_connection_id, catalog_key) do update
  set capabilities = public.ai_models.capabilities || excluded.capabilities;

insert into public.ai_model_categories (category, model_id, sort_order, enabled)
select 'image', m.id, 100, true
from public.ai_models m
join public.provider_connections p on p.id = m.provider_connection_id
where p.provider_name = 'Cloudflare Workers AI'
  and m.catalog_key in ('@cf/runwayml/stable-diffusion-v1-5-img2img', '@cf/stabilityai/stable-diffusion-xl-base-1.0')
on conflict (category, model_id) do nothing;

-- Real editable models: mark them so the panel can show "قابل ویرایش عکس".
update public.ai_models
set capabilities = coalesce(capabilities, '{}'::jsonb) || '{"image_edit": true}'::jsonb
where catalog_key in (
  '@cf/black-forest-labs/flux-2-klein-4b',
  '@cf/black-forest-labs/flux-2-klein-9b',
  '@cf/black-forest-labs/flux-2-dev',
  '@cf/runwayml/stable-diffusion-v1-5-img2img',
  '@cf/stabilityai/stable-diffusion-xl-base-1.0',
  'models/gemini-2.5-flash-image',
  'models/gemini-3-pro-image',
  'models/gemini-3-pro-image-preview',
  'models/gemini-3.1-flash-image',
  'models/gemini-3.1-flash-image-preview',
  'models/gemini-3.1-flash-lite-image',
  'gpt-image-1', 'gpt-image-2', 'dall-e-3'
);

-- The one edit model the live test proved working: default editor (ready + enabled).
update public.ai_models
set enabled = true,
    availability_status = 'ready',
    capabilities = (coalesce(capabilities, '{}'::jsonb) || '{"image_edit": true}'::jsonb) - 'ineffective' - 'ineffectiveReason'
where catalog_key = '@cf/black-forest-labs/flux-2-klein-4b';

-- Tested and failed: switch off and keep the exact reason for the panel.
update public.ai_models
set enabled = false,
    capabilities = coalesce(capabilities, '{}'::jsonb) || '{"ineffective": true, "ineffectiveReason": "تست واقعی ویرایش با دو عکس روی Cloudflare: HTTP 410؛ مدل Stable Diffusion XL بازنشسته شده است."}'::jsonb
where catalog_key = '@cf/stabilityai/stable-diffusion-xl-base-1.0';

update public.ai_models
set enabled = false,
    capabilities = coalesce(capabilities, '{}'::jsonb) || '{"ineffective": true, "ineffectiveReason": "تست واقعی ویرایش با دو عکس روی Cloudflare: HTTP 403؛ مدل Runway img2img از Workers AI حذف شده است."}'::jsonb
where catalog_key = '@cf/runwayml/stable-diffusion-v1-5-img2img';

update public.ai_models
set enabled = false,
    capabilities = coalesce(capabilities, '{}'::jsonb) || '{"ineffective": true, "ineffectiveReason": "تست واقعی ویرایش با دو عکس روی Gemini: HTTP 429؛ سهمیه/اعتبار خروجی تصویر برای این کلید کافی نیست."}'::jsonb
where provider_connection_id = '344ccf77-63b0-4b64-b7f9-5b7b45a7b3ac'
  and catalog_key = 'models/gemini-2.5-flash-image';

update public.ai_models
set enabled = false,
    capabilities = coalesce(capabilities, '{}'::jsonb) || '{"ineffective": true, "ineffectiveReason": "تست واقعی OpenAI: HTTP 429؛ اعتبار حساب OpenAI برای خروجی تصویر تمام شده است."}'::jsonb
where provider_connection_id = '81e31f0e-e476-46c9-a92e-2d55905632c7'
  and catalog_key = 'gpt-image-2';
