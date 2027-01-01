import type { SupabaseClient } from "@supabase/supabase-js";
import { generateMedia, mediaChain, mediaErrorFa, type MediaConnection } from "./mediaProviders";
import { hasReadyMediaModel, pickMediaModels, type MediaModelRow } from "./mediaModels";

export type MediaHealthKind = "image" | "video" | "music";

/** Three honest answers for the owner: a real file came back, no key is stored, or it failed. */
export type MediaHealthState = "ok" | "no_key" | "no_provider" | "no_model" | "error";
export type MediaHealth = {
  kind: MediaHealthKind;
  state: MediaHealthState;
  reason?: "DATABASE_ERROR";
  detailFa: string;
  provider?: string | null;
  adapter?: string | null;
  bytes?: number;
  latencyMs: number;
  checkedAt: string;
};

const PROMPT: Record<MediaHealthKind, string> = {
  image: "a single red apple on a white table",
  video: "a red apple slowly turning on a white table",
  music: "a very short gentle piano phrase",
};

/**
 * A real, small request for one media kind. It is only green when a file comes back; a missing
 * key is reported as "no_key", never as healthy. `runner` is injectable for tests.
 */
export async function checkMediaKind(
  svc: SupabaseClient,
  kind: MediaHealthKind,
  opts: { runner?: typeof generateMedia; connections?: MediaConnection[] } = {},
): Promise<MediaHealth> {
  const started = Date.now();
  const base = { kind, checkedAt: new Date().toISOString() };
  let connections = opts.connections;
  if (!connections) {
    const { data, error } = await svc
      .from("provider_connections")
      .select("id,provider_name,display_name,endpoint,default_model,enabled,metadata")
      .eq("enabled", true)
      .limit(100);
    if (error || !data) {
      return { ...base, state: "error", reason: "DATABASE_ERROR", detailFa: "خواندن اتصال‌های رسانه از دیتابیس انجام نشد.", latencyMs: Date.now() - started };
    }
    connections = (data ?? []) as MediaConnection[];
  }
  // Analysis-only and disabled providers never enter a real chain; do not call that "no model".
  const chain = mediaChain(connections, kind);
  if (chain.length === 0) {
    return { ...base, state: "no_provider", detailFa: "هیچ ارائه‌دهندهٔ واقعی برای ساخت این نوع رسانه وصل نیست. در تب رسانه یکی اضافه کن.", latencyMs: Date.now() - started };
  }

  const { data: models, error: modelsError } = await svc
    .from("ai_models")
    .select("provider_connection_id,catalog_key,category,enabled,availability_status,capabilities")
    .in("provider_connection_id", chain.map(row => row.id))
    .eq("enabled", true)
    .limit(2_000);
  if (modelsError || !models) {
    return { ...base, state: "error", reason: "DATABASE_ERROR", detailFa: "خواندن مدل‌های رسانه از دیتابیس انجام نشد.", latencyMs: Date.now() - started };
  }
  const rows = (models ?? []) as MediaModelRow[];
  if (!hasReadyMediaModel(kind, rows)) {
    const label = kind === "image" ? "تصویر" : kind === "video" ? "ویدیو" : "موسیقی";
    return { ...base, state: "no_model", detailFa: `مدل ${label} آماده‌ای روشن نیست. در فهرست مدل‌ها یکی را روشن کن.`, latencyMs: Date.now() - started };
  }

  const { data: keys, error: keysError } = await svc
    .from("ai_provider_keys")
    .select("provider_connection_id")
    .in("provider_connection_id", chain.map(row => row.id))
    .eq("status", "active")
    .limit(500);
  if (keysError || !keys) {
    return { ...base, state: "error", reason: "DATABASE_ERROR", detailFa: "خواندن کلیدهای رسانه از دیتابیس انجام نشد.", latencyMs: Date.now() - started };
  }
  if ((keys ?? []).length === 0) {
    return { ...base, state: "no_key", detailFa: "کلید فعالی برای ارائه‌دهنده‌های رسانه ذخیره نشده است. یک کلید اضافه کن.", latencyMs: Date.now() - started };
  }

  const runner = opts.runner ?? generateMedia;
  const result = await runner(svc, {
    kind,
    prompt: PROMPT[kind],
    spec: { aspect: "1:1", width: 512, height: 512, duration: 5, fps: 24 },
    connections: chain,
    models: pickMediaModels(kind, rows),
  });

  if (!result.ok) {
    return {
      ...base,
      state: "error",
      detailFa: mediaErrorFa(result.attempts, kind === "image" ? "ساخت تصویر" : kind === "video" ? "ساخت ویدیو" : "ساخت موسیقی"),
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
  return [
    await checkMediaKind(svc, "image", opts),
    await checkMediaKind(svc, "video", opts),
    await checkMediaKind(svc, "music", opts),
  ];
}
