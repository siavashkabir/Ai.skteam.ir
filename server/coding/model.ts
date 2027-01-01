import { isKeylessProvider, providerAuthHeaders } from "../lib/keyless";

/**
 * One place for the agent model. First the Workers AI binding (no key, runs in the account),
 * then the panel AI settings (SK_AI_BASE_URL / SK_AI_API_KEY / SK_AI_MODEL).
 */
export const AGENT_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

export type ModelConfig = {
  baseUrl?: string;
  apiKey?: string;
  model?: string;
  ai?: { run: (model: string, input: unknown) => Promise<unknown> };
};

export type ModelAnswer = {
  ok: boolean; text: string; via: "workers-ai" | "rest" | "none" | "coding"; reason: string;
  model?: string; detailFa?: string;
};

/** One clear Persian sentence for every way the coding model can fail. */
export function modelFailureFa(reason: string, model?: string): string {
  const name = model?.trim() ? ` «${model.trim()}»` : "";
  const value = String(reason || "MODEL_UNAVAILABLE").toUpperCase();
  if (value === "MODEL_NOT_CONFIGURED" || value === "AI_NOT_CONFIGURED") {
    return "هیچ مدل کدنویسی در پنل آماده نیست. در پنل، برای دستهٔ کدنویسی یک مدل انتخاب کن و کلید ارائه‌دهنده را بررسی کن.";
  }
  if (value === "EMPTY_ANSWER") return `مدل کدنویسی${name} پاسخ خالی داد. کمی بعد دوباره تلاش کن یا مدل دستهٔ کدنویسی را عوض کن.`;
  if (value === "TIMEOUT" || value === "AI_TIMEOUT") return `مدل کدنویسی${name} در زمان مجاز جواب نداد. دوباره تلاش کن یا مدل سبک‌تری برای کدنویسی انتخاب کن.`;
  if (/^MODEL_(401|403)$/.test(value)) return `مدل کدنویسی${name} درخواست را رد کرد (${value}). کلید یا دسترسی این مدل را در پنل بررسی کن.`;
  if (/^MODEL_\d+$/.test(value) || value === "MODEL_ERROR" || value === "AI_REQUEST_FAILED") {
    return `مدل کدنویسی${name} پاسخ نداد (${value}). کمی بعد دوباره تلاش کن یا مدل دیگری برای دستهٔ کدنویسی انتخاب کن.`;
  }
  return `مدل کدنویسی${name} کار را متوقف کرد (${value}). کمی بعد دوباره تلاش کن.`;
}

export type CodingJobRunner = (input: { ownerId: string; prompt: string; category: "coding" }) => Promise<{ text: string; model: string; latencyMs: number }>;

/**
 * Asks the panel's OWN coding-category chain (the same chain the coding chat uses).
 * Every provider, key and fallback of the panel works here; a failure is one clear Persian line.
 */
export async function askCodingModel(runner: CodingJobRunner, ownerId: string, prompt: string): Promise<ModelAnswer> {
  try {
    const out = await runner({ ownerId, prompt, category: "coding" });
    const model = String(out?.model ?? "").trim() || undefined;
    const text = String(out?.text ?? "").trim();
    if (!text) {
      return { ok: false, text: "", via: "coding", reason: "EMPTY_ANSWER", model, detailFa: modelFailureFa("EMPTY_ANSWER", model) };
    }
    return { ok: true, text, via: "coding", reason: "MODEL_OK", model };
  } catch (error) {
    const raw = (error as { code?: unknown; message?: unknown } | null);
    const code = typeof raw?.code === "string" && raw.code.trim() ? raw.code.trim().toUpperCase() : "AI_REQUEST_FAILED";
    return { ok: false, text: "", via: "coding", reason: code, detailFa: modelFailureFa(code) };
  }
}

function pickText(value: unknown): string {
  if (typeof value === "string") return value;
  if (value && typeof value === "object") {
    const row = value as { response?: unknown; result?: { response?: unknown }; choices?: Array<{ message?: { content?: string } }> };
    if (typeof row.response === "string") return row.response;
    if (typeof row.result?.response === "string") return row.result.response;
    if (typeof row.choices?.[0]?.message?.content === "string") return row.choices[0].message.content;
  }
  return "";
}

export async function askModel(config: ModelConfig, prompt: string, fetcher: typeof fetch = fetch): Promise<ModelAnswer> {
  const model = config.model?.trim() || AGENT_MODEL;
  if (config.ai) {
    try {
      const answer = await config.ai.run(model, {
        messages: [
          { role: "system", content: "You answer with file blocks only when a change is needed." },
          { role: "user", content: prompt },
        ],
        max_tokens: 4096,
        temperature: 0.2,
      });
      const text = pickText(answer);
      return text ? { ok: true, text, via: "workers-ai", reason: "MODEL_OK" } : { ok: false, text: "", via: "workers-ai", reason: "EMPTY_ANSWER" };
    } catch {
      return { ok: false, text: "", via: "workers-ai", reason: "MODEL_ERROR" };
    }
  }

  const baseUrl = config.baseUrl?.trim() ?? "";
  const apiKey = config.apiKey?.trim() ?? "";
  // A keyless endpoint (for example OVHcloud anonymous) works without any key.
  const keyless = isKeylessProvider({ endpoint: baseUrl }) || ["none", "no-key", "no_key", "noauth", "no-auth", "keyless"].includes(apiKey.toLowerCase());
  if (!baseUrl || (!apiKey && !keyless)) return { ok: false, text: "", via: "none", reason: "MODEL_NOT_CONFIGURED" };

  try {
    const response = await fetcher(`${baseUrl.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: providerAuthHeaders(apiKey, { endpoint: baseUrl }, { "Content-Type": "application/json" }),
      body: JSON.stringify({ model, messages: [{ role: "user", content: prompt }], temperature: 0.2, max_tokens: 4096 }),
    });
    if (!response.ok) return { ok: false, text: "", via: "rest", reason: `MODEL_${response.status}` };
    const data = (await response.json().catch(() => ({}))) as unknown;
    const text = pickText(data);
    return text ? { ok: true, text, via: "rest", reason: "MODEL_OK" } : { ok: false, text: "", via: "rest", reason: "EMPTY_ANSWER" };
  } catch {
    return { ok: false, text: "", via: "rest", reason: "MODEL_ERROR" };
  }
}
