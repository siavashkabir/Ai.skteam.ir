import type { Context, Hono } from "hono";
import { env } from "../env";
import { ApiError, allow, readBody, requireAdmin, requireMember } from "./api";
import type { Target } from "./providers";

/**
 * Providers whose key lives only in the Worker environment (Cloudflare secret): Groq for chat and
 * speech-to-text, Exa for web search. The keys never enter the database, logs or a response.
 */
export type EnvProviderId = "env:groq" | "env:exa";

export const GROQ_PROVIDER_ID = "env:groq";
export const EXA_PROVIDER_ID = "env:exa";
export const GROQ_DEFAULT_ENDPOINT = "https://api.groq.com/openai/v1";
export const GROQ_DEFAULT_CHAT_MODEL = "llama-3.3-70b-versatile";
export const GROQ_DEFAULT_TRANSCRIBE_MODEL = "whisper-large-v3-turbo";
export const EXA_DEFAULT_ENDPOINT = "https://api.exa.ai/search";

export type EnvProviderKeyClaim = { id: string; ciphertext: string; keyVersion: number; label: string };

function readEnv(name: "GROQ_API_KEY" | "EXA_API_KEY" | "GROQ_API_URL" | "GROQ_CHAT_MODEL" | "GROQ_TRANSCRIBE_MODEL"): string {
  const fromBindings = (env as unknown as Record<string, unknown>)[name];
  if (typeof fromBindings === "string" && fromBindings.trim()) return fromBindings.trim();
  if (typeof process !== "undefined" && process.env) {
    const value = process.env[name];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

export function groqApiKey(): string {
  return readEnv("GROQ_API_KEY");
}

export function exaApiKey(): string {
  return readEnv("EXA_API_KEY");
}

export function groqEndpoint(): string {
  return (readEnv("GROQ_API_URL") || GROQ_DEFAULT_ENDPOINT).replace(/\/+$/, "");
}

export function exaEndpoint(): string {
  return EXA_DEFAULT_ENDPOINT;
}

type GroqModelCache = { chat?: string; transcribe?: string };
let groqModelCache: GroqModelCache = {};

export function resetEnvProviderCache(): void {
  groqModelCache = {};
}

export function groqChatModel(): string {
  return readEnv("GROQ_CHAT_MODEL") || groqModelCache.chat || GROQ_DEFAULT_CHAT_MODEL;
}

export function groqTranscribeModel(): string {
  return readEnv("GROQ_TRANSCRIBE_MODEL") || groqModelCache.transcribe || GROQ_DEFAULT_TRANSCRIBE_MODEL;
}

/** Picks usable chat and speech-to-text models from the model list returned by Groq. */
export function pickGroqModels(ids: string[]): { chatModel: string | null; transcribeModel: string | null } {
  const clean = ids.map(id => id.trim()).filter(Boolean);
  const chatIds = clean.filter(id => !/(whisper|tts|guard|vision|embed)/i.test(id));
  const preferredChat = [
    "llama-3.3-70b-versatile",
    "openai/gpt-oss-120b",
    "openai/gpt-oss-20b",
    "llama-3.1-8b-instant",
  ];
  const chatModel = preferredChat.find(model => chatIds.includes(model))
    ?? chatIds.find(id => /(llama|gpt-oss|qwen|mixtral|deepseek)/i.test(id))
    ?? chatIds[0]
    ?? null;
  const whisperIds = clean.filter(id => /whisper/i.test(id));
  const transcribeModel = whisperIds.find(id => id === "whisper-large-v3-turbo")
    ?? whisperIds.find(id => id === "whisper-large-v3")
    ?? whisperIds[0]
    ?? null;
  return { chatModel, transcribeModel };
}

/** A Groq target for the chat chain; only when GROQ_API_KEY is set. */
export function envGroqTarget(): Target | null {
  if (!groqApiKey()) return null;
  return {
    providerId: GROQ_PROVIDER_ID,
    provider: "groq",
    endpoint: groqEndpoint(),
    model: groqChatModel(),
  };
}

/** Appends the env Groq provider after the database chain (fallback), never duplicating it. */
export function withEnvChatTarget(chain: Target[]): Target[] {
  const target = envGroqTarget();
  if (!target) return chain;
  const exists = chain.some(item => item.providerId === GROQ_PROVIDER_ID || (item.endpoint === target.endpoint && item.model === target.model));
  return exists ? chain : [...chain, target];
}

/** Virtual key claim for an env provider: there is no database key row to claim or report. */
export function claimEnvProviderKey(providerId: string, exclude: string[]): EnvProviderKeyClaim | null {
  if (providerId !== GROQ_PROVIDER_ID || !groqApiKey()) return null;
  if (exclude.includes(GROQ_PROVIDER_ID)) return null;
  return { id: GROQ_PROVIDER_ID, ciphertext: "", keyVersion: 0, label: "__env_groq__" };
}

export function envProviderKey(providerId: string): string | null {
  if (providerId === GROQ_PROVIDER_ID) return groqApiKey() || null;
  return null;
}

export function envTranscribeTarget(): { providerId: string; endpoint: string; model: string } | null {
  if (!groqApiKey()) return null;
  return { providerId: GROQ_PROVIDER_ID, endpoint: groqEndpoint(), model: groqTranscribeModel() };
}

export type EnvProbeResult = {
  status: "ok" | "error" | "missing_key" | "quota";
  errorFa: string | null;
  latencyMs: number;
  detail?: string | null;
};

function httpErrorFa(label: "Groq" | "Exa", keyName: "GROQ_API_KEY" | "EXA_API_KEY", status: number): { status: EnvProbeResult["status"]; errorFa: string } {
  if (status === 429) return { status: "quota", errorFa: "سهمیهٔ این سرویس تمام شده است؛ کمی بعد دوباره تلاش کن." };
  if (status === 401 || status === 403) return { status: "error", errorFa: `کلید ${keyName} نامعتبر یا منقضی شده است (HTTP ${status}).` };
  return { status: "error", errorFa: `سرور ${label} خطا داد (HTTP ${status}).` };
}

/** Real probe of Groq: lists models with the Worker key and updates the chosen model names. */
export async function probeGroq(fetchImpl: typeof fetch = fetch): Promise<EnvProbeResult & { chatModel?: string; transcribeModel?: string; modelCount?: number }> {
  const started = Date.now();
  const key = groqApiKey();
  if (!key) return { status: "missing_key", errorFa: "کلید GROQ_API_KEY ثبت نشده است.", latencyMs: 0 };
  try {
    const response = await fetchImpl(`${groqEndpoint()}/models`, {
      method: "GET",
      headers: { Authorization: `Bearer ${key}`, accept: "application/json" },
      signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) {
      return { ...httpErrorFa("Groq", "GROQ_API_KEY", response.status), latencyMs: Date.now() - started };
    }
    const payload = (await response.json().catch(() => ({}))) as { data?: Array<{ id?: unknown }> };
    const ids = Array.isArray(payload.data) ? payload.data.map(row => String(row?.id ?? "")).filter(Boolean) : [];
    const picked = pickGroqModels(ids);
    if (picked.chatModel) groqModelCache.chat = picked.chatModel;
    if (picked.transcribeModel) groqModelCache.transcribe = picked.transcribeModel;
    if (ids.length === 0) return { status: "error", errorFa: "Groq فهرست مدلی برنگرداند.", latencyMs: Date.now() - started };
    return {
      status: "ok",
      errorFa: null,
      latencyMs: Date.now() - started,
      chatModel: groqChatModel(),
      transcribeModel: groqTranscribeModel(),
      modelCount: ids.length,
    };
  } catch (error) {
    const timeout = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    return {
      status: "error",
      errorFa: timeout ? "زمان پاسخ Groq تمام شد." : "ارتباط با Groq برقرار نشد.",
      latencyMs: Date.now() - started,
    };
  }
}

export type ExaSearchItem = { title: string; url: string; text: string; publishedDate: string | null };
export type ExaSearchResult =
  | { ok: true; query: string; results: ExaSearchItem[] }
  | { ok: false; code: "EXA_MISSING_KEY" | "EXA_QUOTA" | "EXA_REQUEST_FAILED"; status: number; errorFa: string };

/** Exa web search with the Worker key. Errors are always clear Persian sentences. */
export async function exaSearch(
  input: { query: string; numResults?: number },
  options: { fetchImpl?: typeof fetch; timeoutMs?: number } = {},
): Promise<ExaSearchResult> {
  const query = input.query.trim();
  if (!query) return { ok: false, code: "EXA_REQUEST_FAILED", status: 400, errorFa: "متن جست‌وجو خالی است." };
  const key = exaApiKey();
  if (!key) return { ok: false, code: "EXA_MISSING_KEY", status: 503, errorFa: "کلید EXA_API_KEY ثبت نشده است." };
  const numResults = Math.min(Math.max(Math.round(Number(input.numResults) || 5), 1), 10);
  const fetchImpl = options.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await fetchImpl(exaEndpoint(), {
      method: "POST",
      headers: { "x-api-key": key, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        query: query.slice(0, 500),
        numResults,
        type: "auto",
        contents: { text: { maxCharacters: 1200 } },
      }),
      signal: AbortSignal.timeout(options.timeoutMs ?? 15_000),
    });
  } catch (error) {
    const timeout = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    return { ok: false, code: "EXA_REQUEST_FAILED", status: 502, errorFa: timeout ? "زمان پاسخ Exa تمام شد." : "ارتباط با Exa برقرار نشد." };
  }
  if (response.status === 429) return { ok: false, code: "EXA_QUOTA", status: 429, errorFa: "سهمیهٔ جست‌وجوی وب Exa تمام شده است؛ کمی بعد دوباره تلاش کن." };
  if (response.status === 401 || response.status === 403) {
    return { ok: false, code: "EXA_REQUEST_FAILED", status: 502, errorFa: `کلید EXA_API_KEY نامعتبر یا منقضی شده است (HTTP ${response.status}).` };
  }
  if (!response.ok) return { ok: false, code: "EXA_REQUEST_FAILED", status: 502, errorFa: `سرور Exa خطا داد (HTTP ${response.status}).` };
  let payload: { results?: unknown };
  try { payload = (await response.json()) as { results?: unknown }; }
  catch { return { ok: false, code: "EXA_REQUEST_FAILED", status: 502, errorFa: "پاسخ Exa خوانده نشد." }; }
  const rows = Array.isArray(payload.results) ? payload.results : [];
  const results: ExaSearchItem[] = [];
  for (const raw of rows.slice(0, numResults)) {
    if (!raw || typeof raw !== "object") continue;
    const row = raw as { title?: unknown; url?: unknown; text?: unknown; summary?: unknown; publishedDate?: unknown; contents?: { text?: unknown } };
    const url = typeof row.url === "string" ? row.url : "";
    if (!url) continue;
    const text = typeof row.text === "string"
      ? row.text
      : typeof row.contents?.text === "string"
        ? row.contents.text
        : typeof row.summary === "string" ? row.summary : "";
    results.push({
      title: typeof row.title === "string" ? row.title : url,
      url,
      text: text.slice(0, 1200),
      publishedDate: typeof row.publishedDate === "string" ? row.publishedDate : null,
    });
  }
  return { ok: true, query, results };
}

export async function probeExa(fetchImpl: typeof fetch = fetch): Promise<EnvProbeResult & { resultCount?: number }> {
  const started = Date.now();
  if (!exaApiKey()) return { status: "missing_key", errorFa: "کلید EXA_API_KEY ثبت نشده است.", latencyMs: 0 };
  const result = await exaSearch({ query: "SK Team AI assistant", numResults: 1 }, { fetchImpl });
  if (!result.ok) return { status: result.code === "EXA_QUOTA" ? "quota" : "error", errorFa: result.errorFa, latencyMs: Date.now() - started };
  return { status: "ok", errorFa: null, latencyMs: Date.now() - started, resultCount: result.results.length };
}

export type EnvProviderInfo = {
  id: EnvProviderId;
  provider: "groq" | "exa";
  displayName: string;
  keyName: "GROQ_API_KEY" | "EXA_API_KEY";
  configured: boolean;
  endpoint: string;
  capabilities: string[];
  chatModel?: string;
  transcribeModel?: string;
  noteFa: string;
  probe?: EnvProbeResult & Record<string, unknown>;
};

export async function envProviderInfos(options: { probe?: boolean; fetchImpl?: typeof fetch } = {}): Promise<EnvProviderInfo[]> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const groq: EnvProviderInfo = {
    id: GROQ_PROVIDER_ID,
    provider: "groq",
    displayName: "Groq (کلید ورکر)",
    keyName: "GROQ_API_KEY",
    configured: Boolean(groqApiKey()),
    endpoint: groqEndpoint(),
    capabilities: ["chat", "transcription"],
    chatModel: groqChatModel(),
    transcribeModel: groqTranscribeModel(),
    noteFa: "به‌عنوان آخرین گزینهٔ زنجیرهٔ چت و جایگزین رونویسی صدا استفاده می‌شود.",
  };
  const exa: EnvProviderInfo = {
    id: EXA_PROVIDER_ID,
    provider: "exa",
    displayName: "Exa (کلید ورکر)",
    keyName: "EXA_API_KEY",
    configured: Boolean(exaApiKey()),
    endpoint: exaEndpoint(),
    capabilities: ["web_search"],
    noteFa: "برای جست‌وجوی وب در مسیر /api/v1/web/search استفاده می‌شود.",
  };
  if (options.probe) {
    const [groqProbe, exaProbe] = await Promise.all([probeGroq(fetchImpl), probeExa(fetchImpl)]);
    if (groqProbe.status === "ok") {
      groq.chatModel = groqChatModel();
      groq.transcribeModel = groqTranscribeModel();
    }
    groq.probe = groqProbe;
    exa.probe = exaProbe;
  }
  return [groq, exa];
}

/** Registers the env provider status/probe route and the authenticated web-search route. */
export function registerEnvProviderRoutes(app: Hono<AppEnvLike>, search: typeof exaSearch = exaSearch): void {
  app.get("/api/admin/providers/env", async c => {
    await requireAdmin(c);
    const probe = c.req.query("probe") === "1";
    const providers = await envProviderInfos({ probe });
    return c.json({ providers, checkedAt: new Date().toISOString() });
  });

  app.post("/api/v1/web/search", async c => {
    const session = await requireMember(c);
    allow(c, `web-search:${session.user.id}`, { limit: 20, windowMs: 60_000 });
    const body = await readBody(c);
    const query = typeof body?.query === "string" ? body.query.trim() : "";
    if (!query) throw new ApiError(400, "EMPTY_QUERY", {}, { message: "متن جست‌وجو خالی است." });
    if (query.length > 500) throw new ApiError(400, "QUERY_TOO_LONG", {}, { message: "متن جست‌وجو طولانی است." });
    const result = await search({ query, numResults: typeof body?.numResults === "number" ? body.numResults : 5 });
    if (!result.ok) {
      throw new ApiError(result.status === 429 ? 429 : result.status === 503 ? 503 : result.code === "EXA_REQUEST_FAILED" && /نامعتبر|منقضی/.test(result.errorFa) ? 502 : 502, result.code, {}, { message: result.errorFa });
    }
    return c.json({ provider: "exa", query: result.query, results: result.results });
  });
}

// The Hono generic is only used to keep this module free of an app.ts import cycle.
type AppEnvLike = { Bindings: import("../env").Env };
// Keep the Context type referenced for callers that type their handlers.
export type EnvRouteContext = Context<AppEnvLike>;
