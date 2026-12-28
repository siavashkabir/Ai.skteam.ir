import { classifyModelName, type RoutingCategory } from "../lib/categories";
import { providerAuthHeaders } from "../lib/keyless";

/** One model as a provider lists it, with the groups it can serve. */
export type ListedModel = {
  key: string;
  description: string | null;
  categories: RoutingCategory[];
  capabilities: Record<string, unknown>;
};

export type ProviderListing = {
  ok: boolean;
  status: number;
  models: ListedModel[];
  error: string | null;
};

const CLOUDFLARE = /cloudflare|workers[ -]?ai/i;

/** True for the Cloudflare Workers AI connection (its `/models` path answers 405). */
export function isCloudflareAi(provider: { provider_name?: string | null; endpoint?: string | null }): boolean {
  const name = String(provider.provider_name ?? "");
  const endpoint = String(provider.endpoint ?? "");
  return CLOUDFLARE.test(name) || endpoint.includes("api.cloudflare.com");
}

/** `https://api.cloudflare.com/client/v4/accounts/<id>/ai/v1` -> `.../accounts/<id>` */
export function cloudflareAccountBase(endpoint: string): string | null {
  const match = endpoint.match(/^(https:\/\/api\.cloudflare\.com\/client\/v4\/accounts\/[^/]+)/i);
  return match ? match[1] : null;
}

const TASK_CATEGORY: Record<string, RoutingCategory[]> = {
  "Text Generation": ["chat", "coding"],
  "Text-to-Image": ["image"],
  "Image-to-Image": ["image"],
  "Text-to-Video": ["video"],
  "Text-to-Speech": ["voice"],
  "Automatic Speech Recognition": ["voice"],
};

/**
 * Lists the models of a provider. Cloudflare Workers AI has no `/v1/models`: its search endpoint is
 * used instead. Every other provider is OpenAI-compatible and answers `GET /models`.
 */
export async function listProviderModels(
  provider: { provider_name?: string | null; endpoint?: string | null; api_type?: string | null },
  apiKey: string,
  timeoutMs = 20_000,
): Promise<ProviderListing> {
  const endpoint = String(provider.endpoint ?? "").replace(/\/+$/, "");
  if (isCloudflareAi(provider)) {
    const base = cloudflareAccountBase(endpoint);
    if (!base) return { ok: false, status: 0, models: [], error: "INVALID_CLOUDFLARE_ENDPOINT" };
    const tasks = ["Text Generation", "Text-to-Image", "Image-to-Image", "Text-to-Video", "Text-to-Speech", "Automatic Speech Recognition"];
    const byKey = new Map<string, ListedModel>();
    let status = 0;
    for (const task of tasks) {
      try {
        const response = await fetch(`${base}/ai/models/search?per_page=100&task=${encodeURIComponent(task)}`, {
          headers: providerAuthHeaders(apiKey, provider),
          signal: AbortSignal.timeout(timeoutMs),
        });
        status = response.status;
        if (!response.ok) continue;
        const payload = (await response.json()) as { result?: Array<{ name?: string; description?: string }> };
        for (const item of payload.result ?? []) {
          const key = String(item.name ?? "").trim();
          if (!key) continue;
          const existing = byKey.get(key);
          const group = classifyModelName(key);
          const groups = TASK_CATEGORY[task] ?? [group];
          const merged = new Set<RoutingCategory>(existing?.categories ?? []);
          for (const entry of groups) merged.add(entry);
          byKey.set(key, { key, description: item.description ?? existing?.description ?? null, categories: [...merged], capabilities: { tasks: [task] } });
        }
      } catch (error) {
        return { ok: false, status: 0, models: [], error: error instanceof Error ? error.message.slice(0, 200) : "MODEL_LIST_FAILED" };
      }
    }
    if (byKey.size === 0) return { ok: false, status: status || 0, models: [], error: status === 401 || status === 403 ? "PROVIDER_KEY_REJECTED" : "PROVIDER_LIST_EMPTY" };
    return { ok: true, status: status || 200, models: [...byKey.values()], error: null };
  }

  try {
    const response = await fetch(`${endpoint}/models`, {
      headers: providerAuthHeaders(apiKey, provider),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) return { ok: false, status: response.status, models: [], error: `HTTP_${response.status}` };
    const payload = (await response.json()) as {
      data?: Array<{ id?: string; name?: string; description?: string; capabilities?: Record<string, unknown> }>;
      models?: Array<{ id?: string; name?: string; description?: string; capabilities?: Record<string, unknown> }>;
    };
    const rows = Array.isArray(payload.data) ? payload.data : Array.isArray(payload.models) ? payload.models : [];
    const models: ListedModel[] = [];
    for (const row of rows.slice(0, 500)) {
      const key = String(row.id ?? row.name ?? "").trim();
      if (!key) continue;
      models.push({ key, description: row.description ?? null, categories: [classifyModelName(key)], capabilities: row.capabilities ?? {} });
    }
    if (models.length === 0) return { ok: false, status: response.status, models: [], error: "PROVIDER_LIST_EMPTY" };
    return { ok: true, status: response.status, models, error: null };
  } catch (error) {
    return { ok: false, status: 0, models: [], error: error instanceof Error ? error.message.slice(0, 200) : "MODEL_LIST_FAILED" };
  }
}
