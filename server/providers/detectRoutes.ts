import type { Hono } from "hono";
import type { AppEnv } from "../env";
import { allow, readBody, requireAdmin } from "../lib/api";
import { validateEndpoint } from "../lib/providers";
import { classifyModel } from "../providerDiscovery";
import { keyHint, presetBySlug, presetsForKey, publicPreset, PROVIDER_PRESETS, type ProviderPreset } from "./presets";

const PROBE_TIMEOUT_MS = 8_000;
const MAX_MODELS = 200;

type ModelRow = { id: string; category: string };

function authHeaders(preset: ProviderPreset, apiKey: string): Record<string, string> {
  const headers: Record<string, string> = { Accept: "application/json", ...(preset.extraHeaders ?? {}) };
  if (preset.authType === "bearer") headers.Authorization = `Bearer ${apiKey}`;
  else if (preset.authType === "x-api-key") headers["x-api-key"] = apiKey;
  return headers;
}

function modelsUrl(preset: ProviderPreset, apiKey: string): string {
  const base = preset.endpoint.replace(/\/+$/, "");
  const url = `${base}${preset.modelsPath}`;
  if (preset.authType !== "query-key") return url;
  const separator = url.includes("?") ? "&" : "?";
  return `${url}${separator}key=${encodeURIComponent(apiKey)}`;
}

/** Reads a vendor model list. Only the HTTP status is reported; response bodies are not echoed. */
async function readModels(
  preset: ProviderPreset,
  apiKey: string,
): Promise<{ ok: boolean; status: number; models: ModelRow[] }> {
  if (!preset.endpoint) return { ok: false, status: 0, models: [] };
  try {
    const response = await fetch(modelsUrl(preset, apiKey), {
      headers: authHeaders(preset, apiKey),
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    if (!response.ok) return { ok: false, status: response.status, models: [] };
    const payload = (await response.json().catch(() => null)) as
      | { data?: Array<{ id?: string; name?: string }>; models?: Array<{ id?: string; name?: string }> }
      | null;
    const source = Array.isArray(payload?.data) ? payload.data : Array.isArray(payload?.models) ? payload.models : [];
    const seen = new Set<string>();
    const models: ModelRow[] = [];
    for (const item of source) {
      const id = typeof item?.id === "string" ? item.id : typeof item?.name === "string" ? item.name : "";
      if (!id || seen.has(id) || id.length > 120) continue;
      seen.add(id);
      models.push({ id, category: classifyModel(id) });
      if (models.length >= MAX_MODELS) break;
    }
    // A 200 without any model is a wrong host, not a working provider.
    return { ok: models.length > 0, status: response.status, models };
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    return { ok: false, status: name === "TimeoutError" ? 408 : 0, models: [] };
  }
}

/** Best default chat model: a chat/coding model, not an embedding or media model. */
function pickDefaultModel(models: ModelRow[]): string | null {
  const chat = models.filter(model => model.category === "chat" || model.category === "coding");
  const pool = chat.length ? chat : models;
  const preferred = pool.find(model => /(gpt-4o|gpt-4\.1|claude-3|sonnet|llama-3\.3|deepseek-chat|qwen|gemini-1\.5|gemini-2)/i.test(model.id));
  return (preferred ?? pool[0])?.id ?? null;
}

/**
 * Auto-detection from a pasted key.
 *
 * 1. Match an unambiguous key prefix.
 * 2. Probe only those providers, never a guess.
 * 3. Return the first valid model list, or an honest "not detected".
 */
export function registerProviderDetectRoutes(app: Hono<AppEnv>): void {
  app.get("/api/admin/providers/presets", async c => {
    await requireAdmin(c);
    c.header("Cache-Control", "private, max-age=300");
    return c.json({ presets: PROVIDER_PRESETS.map(publicPreset) });
  });

  app.post("/api/admin/providers/detect", async c => {
    const auth = await requireAdmin(c);
    allow(c, `provider-detect:${auth.user.id}`, { limit: 20, windowMs: 60_000 });
    const body = await readBody(c);
    const apiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
    if (apiKey.length < 8 || apiKey.length > 4000) return c.json({ error: "INVALID_API_KEY" }, 400);

    const candidates = presetsForKey(apiKey);
    if (!candidates.length) {
      // Key shape is unknown or shared by several vendors: do NOT spray it at random hosts.
      return c.json({
        detected: false,
        reason: keyHint(apiKey),
        hint:
          keyHint(apiKey) === "ambiguous"
            ? "شکل این کلید میان چند ارائه‌دهنده مشترک است. ارائه‌دهنده را از فهرست انتخاب کنید تا کلید فقط به همان جا برود."
            : "شکل این کلید شناخته‌شده نیست. ارائه‌دهنده را از فهرست انتخاب کنید یا حالت دستی را باز کنید.",
        presets: PROVIDER_PRESETS.map(publicPreset),
      });
    }

    const tried: Array<{ slug: string; status: number }> = [];
    for (const preset of candidates.slice(0, 4)) {
      const result = await readModels(preset, apiKey);
      tried.push({ slug: preset.slug, status: result.status });
      if (result.ok) {
        return c.json({
          detected: true,
          reason: "PREFIX_AND_PROBE",
          provider: publicPreset(preset),
          models: result.models,
          defaultModel: pickDefaultModel(result.models),
          tried,
        });
      }
    }

    return c.json({
      detected: false,
      reason: "PROBE_FAILED",
      hint: "کلید با هیچ‌یک از ارائه‌دهنده‌های هم‌شکل کار نکرد. کلید را بررسی کنید یا ارائه‌دهنده را از فهرست انتخاب کنید.",
      candidates: candidates.map(publicPreset),
      tried,
      presets: PROVIDER_PRESETS.map(publicPreset),
    });
  });

  // Tests a key BEFORE it is saved. Only the chosen host receives the key.
  app.post("/api/admin/providers/test-key", async c => {
    const auth = await requireAdmin(c);
    allow(c, `provider-test:${auth.user.id}`, { limit: 40, windowMs: 60_000 });
    const body = await readBody(c);
    const apiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
    if (apiKey.length < 8 || apiKey.length > 4000) return c.json({ error: "INVALID_API_KEY" }, 400);

    const slug = typeof body.slug === "string" ? body.slug.trim() : "";
    let preset = slug ? presetBySlug(slug) : null;
    if (slug && !preset) return c.json({ error: "UNKNOWN_PROVIDER" }, 400);

    if (!preset) {
      // Manual mode: a custom OpenAI-compatible endpoint. https on a public host only.
      const endpoint = typeof body.endpoint === "string" ? validateEndpoint(body.endpoint) : null;
      if (!endpoint) return c.json({ error: "INVALID_ENDPOINT" }, 400);
      preset = {
        slug: "custom", name: "Custom", displayName: "Custom provider", endpoint,
        apiType: "openai-compatible", modelsPath: "/models", authType: "bearer",
        keyPrefixes: [], docsUrl: "", chatCompatible: true,
      };
    }

    const result = await readModels(preset, apiKey);
    if (!result.ok) {
      return c.json(
        {
          ok: false,
          provider: publicPreset(preset),
          status: result.status,
          message:
            result.status === 401 || result.status === 403
              ? "کلید یا دسترسی این کلید درست نیست."
              : result.status === 408
                ? "پاسخ ارائه‌دهنده دیر آمد. دوباره تلاش کنید."
                : result.status === 0
                  ? "ارتباط با ارائه‌دهنده برقرار نشد."
                  : "ارائه‌دهنده فهرست مدل‌ها را برنگرداند. آدرس یا کلید را بررسی کنید.",
        },
        200,
      );
    }

    return c.json({
      ok: true,
      provider: publicPreset(preset),
      status: result.status,
      models: result.models,
      defaultModel: pickDefaultModel(result.models),
      message: `کلید سالم است؛ ${result.models.length} مدل پیدا شد.`,
    });
  });
}
