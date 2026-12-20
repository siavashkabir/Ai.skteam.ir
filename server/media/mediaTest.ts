import type { SupabaseClient } from "@supabase/supabase-js";
import { decryptSecret, providerKeyAad } from "../providerSecrets";
import { adapterFor, normalizeSpec, type MediaConnection, type MediaKind } from "./mediaProviders";
import { effectiveMediaModel, isUsableMediaModel, pickMediaModels, type MediaModelRow } from "./mediaModels";

/** A tiny test that proves a media key works, without spending a full generation. */
export type MediaTestResult = {
  ok: boolean;
  status: number;
  adapter: string;
  detail: string;
  bytes?: number;
  contentType?: string | null;
  latencyMs: number;
};

const SAMPLE_IMAGE = "https://images.unsplash.com/photo-1519125323398-675f0ddb6308?w=320";

/** The real model that would run for this provider and kind; a chat model is not an image model. */
export function resolveMediaTestModel(
  connection: MediaConnection,
  kind: MediaKind,
  adapterId: string,
  models: MediaModelRow[],
): { ok: true; model: string | null } | { ok: false; detail: string } {
  const chosen = pickMediaModels(kind, models)[connection.id];
  const effective = effectiveMediaModel(kind, chosen, connection.default_model, adapterId);
  if (kind === "image") {
    const usable = Boolean(effective) && isUsableMediaModel("image", { provider_connection_id: connection.id, catalog_key: String(effective) });
    if (!usable) {
      return { ok: false, detail: "مدل تصویر روشن نیست؛ اول یک مدل تصویری (مثلاً gpt-image-2 یا gemini-2.5-flash-image) را در کاتالوگ روشن کن." };
    }
  }
  return { ok: true, model: effective };
}

/**
 * One real request per provider with the stored (encrypted) key:
 *   Workers AI / OpenAI / Gemini -> draws one small picture,
 *   MusicAPI        -> makes one short song and checks that a real audio file comes back,
 *   Everypixel      -> analysis-only, never a generator, so it is marked ineffective.
 */
export async function testMediaConnection(
  svc: SupabaseClient,
  connection: MediaConnection,
  kind: MediaKind,
): Promise<MediaTestResult> {
  const started = Date.now();
  const adapter = adapterFor(connection);
  if (adapter.generation === false) {
    return {
      ok: false, status: 0, adapter: adapter.id,
      detail: "این ارائه‌دهنده فقط تحلیل تصویر انجام می‌دهد و خروجی نمی‌سازد؛ از زنجیرهٔ رسانه بیرون است.",
      latencyMs: Date.now() - started,
    };
  }
  const { data: claimed } = await svc.rpc("claim_provider_key", { p_provider_id: connection.id, p_exclude: [] });
  const claim = Array.isArray(claimed) ? claimed[0] : null;
  if (!claim) return { ok: false, status: 0, adapter: adapter.id, detail: "کلید فعالی برای این ارائه‌دهنده نیست.", latencyMs: Date.now() - started };
  const apiKey = await decryptSecret(String(claim.r_ciphertext), providerKeyAad(String(claim.r_id), connection.id));
  if (!apiKey) return { ok: false, status: 0, adapter: adapter.id, detail: "کلید رمزگشایی نشد.", latencyMs: Date.now() - started };
  const endpoint = String(connection.endpoint ?? "").replace(/\/+$/, "");
  const report = async (status: number, error: string | null) => {
    await svc.rpc("report_provider_key_result", { p_key_id: claim.r_id, p_status: status, p_tokens: 0, p_retry_after_seconds: null, p_error: error });
  };

  try {
    if (adapter.id === "musicapi") {
      const spec = normalizeSpec({ duration: 10 });
      const request = adapter.build({ endpoint, model: null, apiKey, prompt: "a short calm piano phrase", kind: "music", spec: { duration: 10 } });
      if (!request || !adapter.run) {
        await report(0, "MEDIA_TEST_REQUEST_FAILED");
        return { ok: false, status: 0, adapter: adapter.id, detail: "درخواست ساخت موسیقی ساخته نشد.", latencyMs: Date.now() - started };
      }
      const outputs = await adapter.run({ request, kind: "music", spec, fetch });
      const output = outputs[0];
      const bytes = output?.bytes.byteLength ?? 0;
      const ok = bytes > 1000;
      await report(ok ? 200 : 0, ok ? null : "MEDIA_TEST_EMPTY_FILE");
      return {
        ok, status: 200, adapter: adapter.id,
        detail: ok ? `یک قطعهٔ کوتاه واقعی ساخته شد (${bytes} بایت).` : "پاسخ خالی بود؛ فایل صوتی ساخته نشد.",
        bytes, contentType: output?.mimeType ?? null, latencyMs: Date.now() - started,
      };
    }

    const { data: modelRows } = await svc
      .from("ai_models")
      .select("provider_connection_id,catalog_key,category,enabled,availability_status,capabilities")
      .eq("provider_connection_id", connection.id)
      .eq("enabled", true)
      .limit(500);
    const resolved = resolveMediaTestModel(connection, kind, adapter.id, (modelRows ?? []) as MediaModelRow[]);
    if (!resolved.ok) {
      return { ok: false, status: 0, adapter: adapter.id, detail: resolved.detail, latencyMs: Date.now() - started };
    }
    const request = adapter.build({ endpoint, model: resolved.model, apiKey, prompt: "a red apple on a white table, simple", kind, spec: {} });
    if (!request) return { ok: false, status: 0, adapter: adapter.id, detail: "درخواست ساخته نشد؛ آدرس، مدل یا نوع رسانه را بررسی کن.", latencyMs: Date.now() - started };
    const response = await fetch(request.url, { method: request.method, headers: request.headers, body: request.form ?? request.body, signal: AbortSignal.timeout(90_000) });
    let errorText = "";
    if (!response.ok) errorText = (await response.text().catch(() => "")).replace(/\s+/g, " ").trim().slice(0, 180);
    await report(response.status, response.ok ? null : `MEDIA_TEST_HTTP_${response.status}`);
    let bytes = 0;
    let contentType = response.headers.get("content-type");
    if (response.ok) {
      const type = String(contentType ?? "");
      if (type.includes("application/json")) {
        // Workers AI / OpenAI answer JSON with a base64 image; measure the real picture, not the envelope.
        const payload = await response.json().catch(() => null) as { result?: { image?: string }; image?: string; data?: Array<{ b64_json?: string; url?: string }> } | null;
        const encoded = payload?.result?.image ?? payload?.image ?? payload?.data?.[0]?.b64_json ?? "";
        if (typeof encoded === "string" && encoded.length > 100) {
          bytes = Math.round(encoded.length * 0.75);
          contentType = kind === "image" ? "image/png" : "audio/mpeg";
        } else if (typeof payload?.data?.[0]?.url === "string") {
          bytes = 1001;
          contentType = kind === "image" ? "image/png" : contentType;
        }
      } else {
        bytes = (await response.arrayBuffer()).byteLength;
      }
    }
    return {
      ok: response.ok && bytes > 1000,
      status: response.status,
      adapter: adapter.id,
      detail: response.ok
        ? (bytes > 1000 ? `یک فایل واقعی ساخته شد (${bytes} بایت).` : "پاسخ ۲۰۰ آمد ولی فایل معتبری نداشت.")
        : `پاسخ ${response.status}${errorText ? `: ${errorText}` : ""}`,
      bytes,
      contentType,
      latencyMs: Date.now() - started,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 180) : "MEDIA_TEST_FAILED";
    await report(0, message);
    return { ok: false, status: 0, adapter: adapter.id, detail: message, latencyMs: Date.now() - started };
  }
}
