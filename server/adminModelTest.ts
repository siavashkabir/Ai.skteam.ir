import type { Hono } from "hono";
import type { AppEnv } from "./env";
import { isUuid, readBody, requireAdmin } from "./lib/api";
import { createServiceRoleClient } from "./supabase";
import { readProviderTestKey } from "./lib/testKey";
import { marksKeyInvalid, providerAuthHeaders } from "./lib/keyless";

/**
 * Admin-only smoke call: one short message to one model with the stored key.
 * The answer and the real status come back; the key never leaves the server.
 */
export function registerAdminModelTestRoutes(app: Hono<AppEnv>): void {
  app.post("/api/admin/models/test-call", async c => {
    const auth = await requireAdmin(c);
    const body = await readBody(c);
    const providerId = typeof body?.providerId === "string" ? body.providerId : "";
    const model = typeof body?.model === "string" ? body.model.trim().slice(0, 200) : "";
    const message = typeof body?.message === "string" && body.message.trim() ? body.message.trim().slice(0, 500) : "یک جملهٔ کوتاه فارسی بگو.";
    // A reasoning model spends tokens before it writes: 128 is too small and returns an empty answer.
    const maxTokens = Math.min(Math.max(Number(body?.maxTokens) || 512, 64), 2048);
    if (!isUuid(providerId) || !model) return c.json({ error: "INVALID_MODEL_TEST" }, 400);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const { data: provider } = await svc
      .from("provider_connections")
      .select("id,provider_name,display_name,endpoint,metadata")
      .eq("id", providerId)
      .maybeSingle();
    if (!provider?.endpoint) return c.json({ error: "PROVIDER_NOT_FOUND" }, 404);
    // A diagnostic call reads the provider key directly and never spends the production daily quota.
    const { key, error: keyError } = await readProviderTestKey(svc, providerId);
    if (!key) return c.json({ error: keyError ?? "NO_ACTIVE_KEY" }, keyError === "KEY_DECRYPT_FAILED" ? 500 : 409);
    const apiKey = key.apiKey;

    const started = Date.now();
    try {
      const response = await fetch(`${String(provider.endpoint).replace(/\/+$/, "")}/chat/completions`, {
        method: "POST",
        headers: providerAuthHeaders(apiKey, provider as { provider_name?: string | null; endpoint?: string | null; metadata?: Record<string, unknown> | null }, { "Content-Type": "application/json" }),
        body: JSON.stringify({ model, messages: [{ role: "user", content: message }], max_tokens: maxTokens }),
        signal: AbortSignal.timeout(60_000),
      });
      const raw = await response.text();
      let answer = "";
      let usage: unknown = null;
      let finishReason: string | null = null;
      let reasoning = "";
      try {
        const payload = JSON.parse(raw) as { choices?: Array<{ message?: { content?: unknown; reasoning_content?: string; reasoning?: string }; finish_reason?: string }>; usage?: unknown };
        const content = payload.choices?.[0]?.message?.content;
        // Some providers send the text as parts: [{ type: "text", text: "..." }].
        answer = typeof content === "string"
          ? content.trim()
          : Array.isArray(content)
            ? content.map(part => (part && typeof part === "object" && typeof (part as { text?: string }).text === "string" ? (part as { text: string }).text : "")).join("").trim()
            : "";
        const messageRow = payload.choices?.[0]?.message;
        reasoning = String(messageRow?.reasoning_content ?? messageRow?.reasoning ?? "").trim();
        finishReason = payload.choices?.[0]?.finish_reason ?? null;
        usage = payload.usage ?? null;
      } catch { /* a non-JSON error body is reported below */ }
      if (key.id && (response.ok || marksKeyInvalid(response.status, apiKey, provider as { provider_name?: string | null; endpoint?: string | null; metadata?: Record<string, unknown> | null }))) {
        await svc.rpc("report_provider_key_result", {
          p_key_id: key.id,
          p_status: response.status,
          p_tokens: 0,
          p_retry_after_seconds: null,
          p_error: response.ok ? null : `MODEL_TEST_HTTP_${response.status}`,
        });
      }
      await auth.client.from("audit_logs").insert({
        actor_id: auth.user.id,
        action: "admin.model.test_call",
        metadata: { provider_id: providerId, model, status: response.status },
      });
      return c.json({
        ok: response.ok && Boolean(answer),
        status: response.status,
        provider: provider.display_name || provider.provider_name,
        model,
        answer: (answer || reasoning).slice(0, 600),
        answerKind: answer ? "content" : reasoning ? "reasoning" : "empty",
        finishReason,
        usage,
        latencyMs: Date.now() - started,
        detail: response.ok ? (answer ? null : "پاسخ خالی برگشت؛ سقف توکن یا مدل را بررسی کن.") : raw.replace(/\s+/g, " ").slice(0, 240),
      });
    } catch (error) {
      // A timeout or network error is not a key verdict; keep the key pool untouched.
      return c.json({ ok: false, status: 0, model, error: "MODEL_TEST_FAILED", detail: error instanceof Error ? error.message.slice(0, 200) : null, latencyMs: Date.now() - started }, 502);
    }
  });
}
