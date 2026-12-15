import type { SupabaseClient } from "@supabase/supabase-js";
import { generateMedia, mediaErrorFa, type MediaConnection, type MediaKind } from "./mediaProviders";
import { hasReadyMediaModel, pickMediaModels, type MediaModelRow } from "./mediaModels";

/** Three honest answers for the owner: a real file came back, no key is stored, or it failed. */
export type MediaHealthState = "ok" | "no_key" | "no_provider" | "no_model" | "error";
export type MediaHealth = {
  kind: MediaKind;
  state: MediaHealthState;
  detailFa: string;
  provider?: string | null;
  adapter?: string | null;
  bytes?: number;
  latencyMs: number;
  checkedAt: string;
};

const PROMPT: Record<"image" | "video", string> = {
  image: "a single red apple on a white table",
  video: "a red apple slowly turning on a white table",
};

/**
 * A real, small request for one media kind. It is only green when a file comes back; a missing
 * key is reported as "no_key", never as healthy. `runner` is injectable for tests.
 */
export async function checkMediaKind(
  svc: SupabaseClient,
  kind: "image" | "video",
  opts: { runner?: typeof generateMedia; connections?: MediaConnection[] } = {},
): Promise<MediaHealth> {
  const started = Date.now();
  const base = { kind, checkedAt: new Date().toISOString() };
  let connections = opts.connections;
  if (!connections) {
    const { data } = await svc
      .from("provider_connections")
      .select("id,provider_name,display_name,endpoint,default_model,enabled,metadata")
      .eq("enabled", true)
      .limit(100);
    connections = (data ?? []) as MediaConnection[];
  }
  if (connections.length === 0) {
    return { ...base, state: "no_provider", detailFa: "هیچ ارائه‌دهندهٔ رسانه‌ای وصل نیست. در تب رسانه یکی اضافه کن.", latencyMs: Date.now() - started };
  }

  const { data: models } = await svc
    .from("ai_models")
    .select("provider_connection_id,catalog_key,category,categories,enabled,availability_status")
    .in("provider_connection_id", connections.map(row => row.id))
    .eq("enabled", true)
    .limit(2_000);
  const rows = (models ?? []) as MediaModelRow[];
  if (!hasReadyMediaModel(kind, rows)) {
    return { ...base, state: "no_model", detailFa: `مدل ${kind === "image" ? "تصویر" : "ویدیو"} آماده‌ای روشن نیست. در فهرست مدل‌ها یکی را روشن کن.`, latencyMs: Date.now() - started };
  }

  const { data: keys } = await svc
    .from("ai_provider_keys")
    .select("provider_connection_id")
    .in("provider_connection_id", connections.map(row => row.id))
    .eq("status", "active")
    .limit(500);
  if ((keys ?? []).length === 0) {
    return { ...base, state: "no_key", detailFa: "کلید فعالی برای ارائه‌دهنده‌های رسانه ذخیره نشده است. یک کلید اضافه کن.", latencyMs: Date.now() - started };
  }

  const runner = opts.runner ?? generateMedia;
  const result = await runner(svc, {
    kind,
    prompt: PROMPT[kind],
    spec: { aspect: "1:1", width: 512, height: 512, duration: 5, fps: 24 },
    connections,
    models: pickMediaModels(kind, rows),
  });

  if (!result.ok) {
    return {
      ...base,
      state: "error",
      detailFa: mediaErrorFa(result.attempts, kind === "image" ? "ساخت تصویر" : "ساخت ویدیو"),
      latencyMs: Date.now() - started,
    };
  }
  return {
    ...base,
    state: "ok",
    provider: result.provider,
    adapter: result.adapter,
    bytes: result.output.bytes.byteLength,
    detailFa: `${result.provider} یک فایل واقعی برگرداند (${Math.round(result.output.bytes.byteLength / 1024)} کیلوبایت).`,
    latencyMs: Date.now() - started,
  };
}

const CACHE_KEY = "https://sk-media-health.internal/latest";

/** The last real media check, for `/api/health`. Null until one has run. */
export async function readMediaHealthCache(): Promise<{ state: string; detailFa: string; checkedAt: string; kinds: MediaHealth[] } | null> {
  try {
    if (typeof caches === "undefined") return null;
    const hit = await caches.default.match(new Request(CACHE_KEY));
    if (!hit) return null;
    return (await hit.json()) as { state: string; detailFa: string; checkedAt: string; kinds: MediaHealth[] };
  } catch {
    return null;
  }
}

export async function writeMediaHealthCache(body: { state: string; detailFa: string; checkedAt: string; kinds: MediaHealth[] }): Promise<void> {
  try {
    if (typeof caches === "undefined") return;
    await caches.default.put(new Request(CACHE_KEY), new Response(JSON.stringify(body), {
      headers: { "content-type": "application/json", "cache-control": "max-age=900" },
    }));
  } catch {
    // A cache miss is not an error; the panel still shows the fresh answer it just got.
  }
}

/** One word for the public health line: ok, no_key, no_model, no_provider or error. */
export function summarizeMediaHealth(kinds: MediaHealth[]): { state: string; detailFa: string } {
  if (kinds.length === 0) return { state: "unknown", detailFa: "تست رسانه هنوز اجرا نشده است." };
  const priority: MediaHealthState[] = ["error", "no_key", "no_model", "no_provider", "ok"];
  for (const state of priority) {
    const found = kinds.find(item => item.state === state);
    if (found) return { state: found.state, detailFa: found.detailFa };
  }
  return { state: "unknown", detailFa: "وضعیت رسانه روشن نیست." };
}

/** Image and video together: the number the health page shows. */
export async function checkMediaHealth(svc: SupabaseClient, opts: { runner?: typeof generateMedia; connections?: MediaConnection[] } = {}): Promise<MediaHealth[]> {
  return [await checkMediaKind(svc, "image", opts), await checkMediaKind(svc, "video", opts)];
}
