import type { SupabaseClient } from "@supabase/supabase-js";
import { resolveUsage, type UsageNumbers } from "../lib/billing";
import { chainFromRows, type ChainRow, type Target } from "../lib/providers";
import { modelSupportsTools } from "../lib/toolSupport";
import { decryptSecret, providerKeyAad } from "../providerSecrets";
import { isKeylessProvider, providerAuthHeaders } from "../lib/keyless";
import { claimEnvProviderKey, envProviderKey, withEnvChatTarget } from "../lib/envProviders";

export const MODEL_TOOLS_UNSUPPORTED_CODE = "MODEL_TOOLS_UNSUPPORTED";
export const MODEL_TOOLS_UNSUPPORTED_MESSAGE = "مدل فعلی گفت‌وگو از صدا زدن ابزار پشتیبانی نمی‌کند. در تنظیمات مسیریابی، مدل دارای ابزار را به‌عنوان مدل اول انتخاب کن.";
export const NO_ASSISTANT_MODEL_MESSAGE = "مدل گفت‌وگو در مسیریابی تنظیم نشده است.";

export type ToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };
export type WireMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
  name?: string;
};
export type ToolDefinition = {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
};

export type AssistantCallError = { code: string; message: string; status: number };

export type AssistantTarget = { target: Target; model: string; capabilities: unknown };

/** The first model of the chat routing chain. There is never a fallback to a lower model. */
export async function resolveAssistantModel(svc: SupabaseClient, options: { requireTools?: boolean } = {}): Promise<{ ok: true; value: AssistantTarget } | { ok: false; error: AssistantCallError }> {
  let rows: ChainRow[] = [];
  try {
    const { data } = await svc.rpc("get_route_chain", { p_category: "chat" });
    rows = (Array.isArray(data) ? data : []) as ChainRow[];
  } catch { rows = []; }
  const chain = withEnvChatTarget(chainFromRows(rows));
  if (chain.length === 0) {
    return { ok: false, error: { code: "AI_NOT_CONFIGURED", message: NO_ASSISTANT_MODEL_MESSAGE, status: 503 } };
  }
  const first = chain[0];
  let capabilities: unknown = null;
  if (!first.providerId.startsWith("env:")) {
    try {
      const { data } = await svc.from("ai_models")
        .select("capabilities").eq("catalog_key", first.model).eq("provider_connection_id", first.providerId).maybeSingle();
      capabilities = (data as { capabilities?: unknown } | null)?.capabilities ?? null;
    } catch { capabilities = null; }
  }
  if (options.requireTools !== false && !modelSupportsTools(capabilities)) {
    return { ok: false, error: { code: MODEL_TOOLS_UNSUPPORTED_CODE, message: MODEL_TOOLS_UNSUPPORTED_MESSAGE, status: 400 } };
  }
  return { ok: true, value: { target: first, model: first.model, capabilities } };
}

type CompletionPayload = {
  choices?: Array<{ message?: { content?: unknown; tool_calls?: unknown } }>;
  usage?: { total_tokens?: number; prompt_tokens?: number; completion_tokens?: number };
};

function parseToolCalls(raw: unknown): ToolCall[] {
  if (!Array.isArray(raw)) return [];
  const calls: ToolCall[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as { id?: unknown; function?: { name?: unknown; arguments?: unknown } };
    const name = typeof row.function?.name === "string" ? row.function.name : "";
    if (!name) continue;
    const args = typeof row.function?.arguments === "string" ? row.function.arguments : JSON.stringify(row.function?.arguments ?? {});
    calls.push({ id: typeof row.id === "string" && row.id ? row.id : `call_${calls.length + 1}`, type: "function", function: { name, arguments: args || "{}" } });
  }
  return calls;
}

function contentText(raw: unknown): string {
  if (typeof raw === "string") return raw;
  if (Array.isArray(raw)) {
    return raw.map(part => (part && typeof part === "object" && typeof (part as { text?: unknown }).text === "string" ? (part as { text: string }).text : "")).join("");
  }
  return "";
}

/**
 * One non-streaming tool-capable call. Keys rotate ONLY for the same first model; no other model
 * is ever tried here. The owner's chosen model must declare tool support in its capabilities.
 */
export async function callAssistantModel(input: {
  svc: SupabaseClient;
  target: Target;
  messages: WireMessage[];
  tools: ToolDefinition[];
  maxTokens?: number;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true; content: string; toolCalls: ToolCall[]; usage: UsageNumbers; keyId: string } | { ok: false; error: AssistantCallError }> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const excluded: string[] = [];
  let lastError: AssistantCallError = { code: "MODEL_CALL_FAILED", message: "فراخوانی مدل انجام نشد.", status: 502 };
  for (let attempt = 0; attempt < 3; attempt += 1) {
    let claim: { id: string; ciphertext: string } | null = null;
    if (input.target.providerId.startsWith("env:")) {
      const envClaim = claimEnvProviderKey(input.target.providerId, excluded);
      if (!envClaim) break;
      claim = { id: envClaim.id, ciphertext: envClaim.ciphertext };
    } else {
      try {
        const { data } = await input.svc.rpc("claim_provider_key", { p_provider_id: input.target.providerId, p_exclude: excluded });
        const row = Array.isArray(data) ? data[0] : null;
        if (row && typeof row.r_ciphertext === "string") claim = { id: String(row.r_id), ciphertext: row.r_ciphertext };
      } catch { claim = null; }
    }
    if (!claim) {
      // A keyless provider (for example OVHcloud anonymous) still gets one virtual turn.
      if (isKeylessProvider({ provider: input.target.provider, endpoint: input.target.endpoint }) && !excluded.includes("__keyless__")) {
        excluded.push("__keyless__");
        claim = { id: "", ciphertext: "" };
      } else break;
    }
    let apiKey = "";
    if (claim.id) {
      excluded.push(claim.id);
      apiKey = claim.id.startsWith("env:")
        ? (envProviderKey(claim.id) ?? "")
        : ((await decryptSecret(claim.ciphertext, providerKeyAad(claim.id, input.target.providerId))) ?? "");
      if (!apiKey) continue;
    }
    let response: Response;
    try {
      response = await fetchImpl(`${input.target.endpoint}/chat/completions`, {
        method: "POST",
        headers: providerAuthHeaders(apiKey, { provider: input.target.provider, endpoint: input.target.endpoint }, { "Content-Type": "application/json" }),
        body: JSON.stringify({
          model: input.target.model,
          messages: input.messages,
          ...(input.tools.length > 0 ? { tools: input.tools, tool_choice: "auto" } : {}),
          max_tokens: Math.min(Math.max(Number(input.maxTokens) || 1200, 128), 4096),
          stream: false,
        }),
        signal: AbortSignal.timeout(45_000),
      });
    } catch {
      await report(input.svc, claim.id, { status: 0, tokens: 0, error: "no response" });
      lastError = { code: "MODEL_CALL_FAILED", message: "ارتباط با مدل برقرار نشد.", status: 502 };
      continue;
    }
    if (!response.ok) {
      let detail = "";
      try { detail = (await response.text()).replace(/\s+/g, " ").slice(0, 300); } catch { /* ignore */ }
      await report(input.svc, claim.id, { status: response.status, tokens: 0, error: detail || `HTTP ${response.status}` });
      if (response.status === 400 && /tool|function/i.test(detail)) {
        return { ok: false, error: { code: MODEL_TOOLS_UNSUPPORTED_CODE, message: MODEL_TOOLS_UNSUPPORTED_MESSAGE, status: 400 } };
      }
      lastError = { code: "MODEL_CALL_FAILED", message: "مدل به درخواست پاسخ نداد.", status: response.status === 429 ? 429 : 502 };
      // A model-level 400/404 is not fixed by another key: stop here, never try another model.
      if (response.status === 400 || response.status === 404 || response.status === 422) break;
      continue;
    }
    let payload: CompletionPayload;
    try { payload = (await response.json()) as CompletionPayload; }
    catch {
      await report(input.svc, claim.id, { status: 502, tokens: 0, error: "invalid json" });
      lastError = { code: "MODEL_CALL_FAILED", message: "پاسخ مدل خوانده نشد.", status: 502 };
      continue;
    }
    const message = payload.choices?.[0]?.message ?? {};
    const content = contentText(message.content).trim();
    const toolCalls = parseToolCalls(message.tool_calls);
    const usage = resolveUsage(payload.usage, { promptText: JSON.stringify(input.messages).slice(0, 40_000), completionText: content || JSON.stringify(toolCalls) });
    await report(input.svc, claim.id, { status: 200, tokens: usage.totalTokens });
    return { ok: true, content, toolCalls, usage, keyId: claim.id };
  }
  return { ok: false, error: lastError };
}

async function report(svc: SupabaseClient, keyId: string, result: { status: number; tokens: number; error?: string }): Promise<void> {
  if (!keyId || keyId.startsWith("env:")) return; // keyless/env provider: no key row to update
  try {
    await svc.rpc("report_provider_key_result", { p_key_id: keyId, p_status: result.status, p_tokens: result.tokens, p_retry_after_seconds: null, p_error: result.error ?? null });
  } catch { /* bookkeeping never breaks a reply */ }
}
