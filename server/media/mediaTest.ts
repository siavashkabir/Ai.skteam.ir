import type { SupabaseClient } from "@supabase/supabase-js";
import { decryptSecret, providerKeyAad } from "../providerSecrets";
import { adapterFor, type MediaConnection, type MediaKind } from "./mediaProviders";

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

/**
 * One request per provider with the stored (encrypted) key:
 *   Workers AI image -> draws one small picture (daily free allocation),
 *   Everypixel       -> one keywording call on a sample image,
 *   MusicAPI         -> an authenticated read of a made-up task (auth check, no credits used).
 */
export async function testMediaConnection(
  svc: SupabaseClient,
  connection: MediaConnection,
  kind: MediaKind,
): Promise<MediaTestResult> {
  const started = Date.now();
  const adapter = adapterFor(connection);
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
    if (adapter.id === "everypixel") {
      const response = await fetch(`${endpoint}/keywords?url=${encodeURIComponent(SAMPLE_IMAGE)}&num_keywords=3`, {
        headers: { Authorization: `Basic ${btoa(apiKey)}` },
        signal: AbortSignal.timeout(20_000),
      });
      await report(response.status, response.ok ? null : `MEDIA_TEST_HTTP_${response.status}`);
      const payload = response.ok ? (await response.json() as { keywords?: unknown[]; status?: string }).keywords ?? [] : [];
      return {
        ok: response.ok,
        status: response.status,
        adapter: adapter.id,
        detail: response.ok ? `کلمات کلیدی نمونه: ${payload.length}` : `پاسخ ${response.status}`,
        latencyMs: Date.now() - started,
      };
    }

    if (adapter.id === "musicapi") {
      const response = await fetch(`${endpoint}/sonic/task/00000000-0000-0000-0000-000000000000`, {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(20_000),
      });
      // A made-up task normally answers 404; 401/403 means the key is not accepted.
      const accepted = response.status !== 401 && response.status !== 403;
      await report(accepted ? 200 : response.status, accepted ? null : `MEDIA_TEST_HTTP_${response.status}`);
      return {
        ok: accepted,
        status: response.status,
        adapter: adapter.id,
        detail: accepted ? "کلید پذیرفته شد (تست بدون ساخت آهنگ)." : "کلید رد شد.",
        latencyMs: Date.now() - started,
      };
    }

    const request = adapter.build({ endpoint, model: connection.default_model, apiKey, prompt: "a red apple on a white table, simple", kind, spec: {} });
    if (!request) return { ok: false, status: 0, adapter: adapter.id, detail: "درخواست ساخته نشد.", latencyMs: Date.now() - started };
    const response = await fetch(request.url, { method: request.method, headers: request.headers, body: request.body, signal: AbortSignal.timeout(90_000) });
    await report(response.status, response.ok ? null : `MEDIA_TEST_HTTP_${response.status}`);
    let bytes = 0;
    let contentType = response.headers.get("content-type");
    if (response.ok) {
      const type = String(contentType ?? "");
      if (type.includes("application/json")) {
        // Workers AI answers JSON with a base64 image; measure the real picture, not the envelope.
        const payload = await response.json().catch(() => null) as { result?: { image?: string }; image?: string } | null;
        const encoded = payload?.result?.image ?? payload?.image ?? "";
        if (typeof encoded === "string" && encoded.length > 100) {
          bytes = Math.round(encoded.length * 0.75);
          contentType = kind === "image" ? "image/png" : "audio/mpeg";
        }
      } else {
        bytes = (await response.arrayBuffer()).byteLength;
      }
    }
    return {
      ok: response.ok && bytes > 1000,
      status: response.status,
      adapter: adapter.id,
      detail: response.ok ? `یک تصویر کوچک ساخته شد (${bytes} بایت).` : `پاسخ ${response.status}`,
      bytes,
      contentType,
      latencyMs: Date.now() - started,
    };
  } catch (error) {
    await report(0, error instanceof Error ? error.message.slice(0, 160) : "MEDIA_TEST_FAILED");
    return { ok: false, status: 0, adapter: adapter.id, detail: error instanceof Error ? error.message.slice(0, 160) : "MEDIA_TEST_FAILED", latencyMs: Date.now() - started };
  }
}
