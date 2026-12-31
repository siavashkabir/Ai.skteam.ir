import type { Context, Hono } from "hono";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AppEnv } from "./env";
import { allow, isUuid, readBody, requireMember, type Session } from "./lib/api";
import { createServiceRoleClient } from "./supabase";
import { env } from "./env";
import { isAdminRole, shouldPromoteOwner } from "./lib/roles";
import { makeTitle } from "./lib/chatContext";
import type { ModelMessage } from "./lib/chatContext";
import { currentTimeBlock, normalizeTimeZone, stampMessage } from "./lib/chatTime";
import { modelTagText, tagForRole } from "./lib/modelTag";
import { sseMessage } from "./lib/sse";
import { chainFromDefaults, chainFromRows, filterMemberChain, type ChainRow, type ProviderRow } from "./lib/providers";
import { isKeylessProvider } from "./lib/keyless";
import { composeSystemPrompt, pickContentScope, pickProfileText, stripIdentityTail, styleInstructions } from "./lib/prompts";
import { ownerChatChain } from "./lib/ownerModel";
import { detectLanguage, expectedLanguage, hasForeignSentence, hasMixedSentence, languageInstruction, matchesLanguage } from "./lib/language";
import { answerProblem, isRefusal } from "./lib/answerQuality";
import { modelFingerprint } from "./lib/fingerprint";
import { ChatError, executeChatTurn, prepareChatTurn, streamChatTurn, type ChatResult, type ChatStore, type Runtime, type Tuning } from "./chatCore";
import { createRouter, OWNER_CHAT_DEADLINE_MS, type KeyClaim, type RouterDeps } from "./router";
import { OWNER_FIRST_BYTE_TIMEOUT_MS, OWNER_TOTAL_TIMEOUT_MS } from "./provider";
import { callOnce } from "./provider";
import { decryptSecret, providerKeyAad } from "./providerSecrets";
import { cacheGet, cacheSet, logUsage } from "./turso";
import { grantInviteReward } from "./lib/invite";
import { attachmentBundle, imageAttachmentIds } from "./lib/attachments";
import { buildVisionChain, isVisionCapable, MODEL_CANNOT_READ_IMAGE_FA } from "./lib/vision";
import type { Target } from "./lib/providers";
import { memoryBlock } from "./lib/memory";
import { loadMemory, rememberMessage } from "./memoryRoutes";
import { consumeGuestCredit, guestIdentity, guestStatus } from "./guest";
import { claimEnvProviderKey, envProviderKey, withEnvChatTarget } from "./lib/envProviders";

const MAX_MESSAGE_LENGTH = 50_000;

const RUNTIME_TTL_SECONDS = 60;
type Category = "chat" | "coding";
import { profileKindFor, type ProfileKind } from "./lib/roles";
import { effectiveProfile } from "./lib/assistantDefaults";

const clamp = (value: unknown, min: number, max: number, fallback: number) => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
};

/**
 * Fallback chain + prompts + billing settings for one role. No secrets in it, so it may live in the
 * Turso cache for a minute. The profile is chosen by the ROLE read from `profiles`, never by the
 * client, so an admin's prompt can never reach a member.
 */
async function loadRuntime(svc: SupabaseClient, category: Category, kind: ProfileKind): Promise<Runtime> {
  const cacheKey = `runtime:v2:${category}:${kind}`;
  const cached = await cacheGet<Runtime>(cacheKey);
  if (cached) return cached;
  // Only the row of THIS role is read. No fallback to another role's row and no legacy row.
  const profileRead = await svc.from("assistant_profiles")
    .select("system_prompt,tone,response_style,language_policy,temperature,top_p,max_tokens,audience,openness")
    .eq("kind", kind)
    .maybeSingle();
  // An older database may lack the two admin-only columns; chat still works without them.
  let row = (profileRead as { data?: Record<string, unknown> | null }).data ?? null;
  if (profileRead.error) {
    const fallback = await svc.from("assistant_profiles")
      .select("system_prompt,tone,response_style,language_policy,temperature,top_p,max_tokens")
      .eq("kind", kind)
      .maybeSingle();
    row = (fallback as { data?: Record<string, unknown> | null }).data ?? null;
  }
  const profile = effectiveProfile(kind, row);
  const [chainRows, billing] = await Promise.all([
    svc.rpc("get_route_chain", { p_category: category }),
    svc.from("billing_settings").select("credits_per_1k_tokens,min_balance_to_chat").eq("id", true).maybeSingle(),
  ]);
  let chain = chainFromRows((chainRows.data ?? []) as ChainRow[]);
  if (chain.length === 0) {
    // Nothing configured in the fallback chain yet: use every enabled provider's default model.
    const { data: providers } = await svc.from("provider_connections").select("id,provider_name,endpoint,default_model,enabled").eq("enabled", true).order("created_at", { ascending: true }).limit(50);
    chain = chainFromDefaults((providers ?? []) as ProviderRow[]);
  }
  // A member may only use a gateway the owner switched to "برای عضوها".
  if (kind === "member" && chain.length > 0) {
    const allowed = await svc.from("provider_connections").select("id").eq("member_visible", true).limit(100);
    // An older database has no such column; then the owner's chain is used as before.
    if (!allowed.error) chain = filterMemberChain(chain, new Set((allowed.data ?? []).map(item => String((item as { id: string }).id))));
  }
  const profileText = pickProfileText(kind, { system_prompt: profile.systemPrompt });
  const isOwnerKind = kind === "owner";
  // The owner chat uses the model the owner picked in the "بدون محدودیت" tab. Members and admins
  // keep the normal chat chain, so the owner's choice never changes their model.
  if (isOwnerKind && category === "chat") chain = await ownerChatChain(svc, chain);
  // The Worker's Groq key is the last fallback of the chat chain; it never replaces a DB model.
  if (category === "chat") chain = withEnvChatTarget(chain);
  const style = styleInstructions({
    tone: profile.tone,
    response_style: profile.responseStyle,
    language_policy: profile.languagePolicy,
  });
  // The language rule sits at the start AND at the end, so a long profile or old history cannot push it out.
  const languageRule = languageInstruction(profile.languagePolicy);
  // The role also sets what the assistant may write about. The owner gets ONLY its own prompt,
  // the owner identity rule and the panel capabilities: no content scope, no audience line and
  // no tone or language filter.
  const systemPrompt = composeSystemPrompt({
    kind,
    category,
    profileText,
    languageRule,
    style,
    scope: pickContentScope(kind, kind === "member" ? undefined : { audience: profile.audience, openness: profile.openness }),
  });
  // A model may carry its own price per 1000 tokens; that price wins over the global rate.
  const modelCredits: Record<string, number> = {};
  if (chain.length > 0) {
    const { data: priced } = await svc
      .from("ai_models")
      .select("catalog_key,cost_per_1k_tokens")
      .in("catalog_key", chain.map(target => target.model))
      .gt("cost_per_1k_tokens", 0)
      .limit(100);
    for (const item of priced ?? []) {
      const key = String((item as { catalog_key: string }).catalog_key);
      const rate = Number((item as { cost_per_1k_tokens: number }).cost_per_1k_tokens);
      if (key && Number.isFinite(rate) && rate > 0) modelCredits[key] = rate;
    }
  }
  // A stable panel choice for the "model changed" bar: the owner's policy or the first ready
  // model. A temporary chain head (a rate-limited key) must not look like a model change.
  let panelModel: string | undefined;
  const { data: policyRow } = await svc.from("ai_routing_policies").select("selection_mode,selected_model_id").eq("category", category).maybeSingle();
  if ((policyRow as { selection_mode?: string } | null)?.selection_mode === "manual" && (policyRow as { selected_model_id?: string | null }).selected_model_id) {
    const { data: chosen } = await svc.from("ai_models").select("catalog_key").eq("id", (policyRow as { selected_model_id: string }).selected_model_id).maybeSingle();
    panelModel = (chosen as { catalog_key?: string } | null)?.catalog_key ?? undefined;
  }
  const runtime: Runtime = {
    chain,
    panelModel: isOwnerKind ? chain[0]?.model : panelModel ?? chain[0]?.model,
    systemPrompt,
    creditsPer1k: Number(billing.data?.credits_per_1k_tokens ?? 1),
    modelCredits,
    minBalance: Number(billing.data?.min_balance_to_chat ?? 1),
    // No language-policy guard on the owner path; admin and member keep their policy.
    languagePolicy: isOwnerKind ? undefined : profile.languagePolicy,
    // Only the owner and the admin have a topic level; a member always gets the conservative member scope.
    openness: kind === "member" ? undefined : profile.openness,
    // The owner chat keeps its own persona: the identity tail is never stripped or rewritten.
    stripIdentity: !isOwnerKind,
    tuning: {
      // The owner may run hotter (more creative); members get a safer, more repeatable default.
      temperature: profile.temperature,
      topP: profile.topP,
      // 512 is the floor: an answer cut after one line is worse than a higher bill. 4096 is the default.
      maxTokens: Math.max(512, profile.maxTokens),
    },
  };
  if (chain.length > 0) await cacheSet(cacheKey, runtime, RUNTIME_TTL_SECONDS);
  return runtime;
}

/**
 * Vision models available to this role. Models in the normal chain keep their order; other
 * enabled vision models are added so a photo never goes to a text-only model by accident.
 */
async function visionChainFor(svc: SupabaseClient, chain: Target[], roleKind: ProfileKind): Promise<Target[]> {
  // Two simple reads instead of a nested relation: every provider shape works the same way.
  const [modelsRead, providersRead] = await Promise.all([
    svc.from("ai_models")
      .select("catalog_key,capabilities,enabled,availability_status,provider_connection_id")
      .eq("enabled", true)
      .limit(2_000),
    svc.from("provider_connections")
      .select("id,provider_name,endpoint,enabled,member_visible")
      .eq("enabled", true)
      .limit(200),
  ]);
  const providers = new Map<string, { provider_name?: string | null; endpoint?: string | null; member_visible?: boolean | null }>();
  for (const raw of providersRead.data ?? []) {
    const provider = raw as { id?: string; provider_name?: string | null; endpoint?: string | null; enabled?: boolean; member_visible?: boolean | null };
    if (!provider.id || provider.enabled === false || !provider.endpoint) continue;
    providers.set(String(provider.id), provider);
  }
  const visionTargets: Target[] = [];
  for (const raw of modelsRead.data ?? []) {
    const row = raw as {
      catalog_key?: string | null; capabilities?: unknown; availability_status?: string | null;
      provider_connection_id?: string | null;
    };
    const model = String(row.catalog_key ?? "").trim();
    if (!model || (row.availability_status && row.availability_status !== "available")) continue;
    if (!isVisionCapable(model, row.capabilities)) continue;
    const provider = providers.get(String(row.provider_connection_id ?? ""));
    if (!provider) continue;
    if (roleKind === "member" && provider.member_visible !== true) continue;
    visionTargets.push({
      providerId: String(row.provider_connection_id ?? ""),
      provider: String(provider.provider_name ?? ""),
      endpoint: String(provider.endpoint).trim().replace(/\/+$/, ""),
      model,
    });
  }
  // An image turn goes only to vision models: a text-only fallback must never receive image data.
  const visionKeys = new Set(visionTargets.map(target => `${target.providerId}|${target.model}`));
  return buildVisionChain(chain, visionTargets).filter(target => visionKeys.has(`${target.providerId}|${target.model}`));
}

/** Round-robin key pool in Postgres + one HTTP call to the chosen provider. */
function routerDeps(svc: SupabaseClient, tuning?: Tuning): RouterDeps {
  return {
    async claimKey(providerId, exclude): Promise<KeyClaim | null> {
      if (providerId.startsWith("env:")) return claimEnvProviderKey(providerId, exclude);
      const { data, error } = await svc.rpc("claim_provider_key", { p_provider_id: providerId, p_exclude: exclude });
      const row = !error && Array.isArray(data) ? data[0] : null;
      if (row) return { id: row.r_id, ciphertext: row.r_ciphertext, keyVersion: Number(row.r_key_version), label: row.r_label };
      // A keyless provider (no stored key row) still gets one virtual turn, without spending a key.
      const keylessClaim = "__keyless__";
      if (exclude.includes(keylessClaim)) return null;
      const { data: provider } = await svc
        .from("provider_connections")
        .select("provider_name,display_name,endpoint,metadata")
        .eq("id", providerId)
        .maybeSingle();
      if (!isKeylessProvider((provider ?? null) as { provider_name?: string | null; display_name?: string | null; endpoint?: string | null; metadata?: Record<string, unknown> | null } | null)) return null;
      return { id: "", ciphertext: "", keyVersion: 0, label: keylessClaim };
    },
    async reportResult(keyId, result) {
      if (!keyId || keyId.startsWith("env:")) return; // keyless/env provider: no key row to update
      await svc.rpc("report_provider_key_result", { p_key_id: keyId, p_status: result.status, p_tokens: result.tokens ?? 0, p_retry_after_seconds: result.retryAfterSec ?? null, p_error: result.error ?? null });
    },
    decrypt: (claim, providerId) => claim.id.startsWith("env:") ? Promise.resolve(envProviderKey(claim.id)) : claim.id ? decryptSecret(claim.ciphertext, providerKeyAad(claim.id, providerId)) : Promise.resolve("no-key"),
    callOnce: input => callOnce({ ...input, tuning }),
  };
}

export function supabaseStore(session: Session, svc: SupabaseClient, allowPersonas = false, isAdmin = false): ChatStore {
  const owner = session.user.id;
  return {
    async balance() { const { data } = await svc.rpc("credit_balance", { p_owner: owner }); return Number(data ?? 0); },
    async conversationExists(id) { const { data } = await session.client.from("conversations").select("id").eq("id", id).maybeSingle(); return Boolean(data); },
    async conversationPersona(id) {
      // A member never gets a persona prompt: only the admin's own chats may use a saved persona.
      if (!allowPersonas) return null;
      const { data } = await session.client.from("conversations").select("persona_id").eq("id", id).maybeSingle();
      return (data?.persona_id as string | null | undefined) ?? null;
    },
    async personaPrompt(personaId) {
      // RLS: the member's own personas and the public ones the admin published.
      const { data } = await session.client.from("personas").select("system_prompt").eq("id", personaId).maybeSingle();
      return typeof data?.system_prompt === "string" ? data.system_prompt : null;
    },
    async createConversation(title, personaId) {
      const { data, error } = await session.client.from("conversations").insert({ owner_id: owner, title, ...(personaId ? { persona_id: personaId } : {}) }).select("id").single();
      if (error || !data) throw new ChatError(502, "CONVERSATION_CREATE_FAILED");
      return data.id as string;
    },
    async lastMessage(conversationId) {
      const { data } = await session.client.from("messages").select("id,actor").eq("conversation_id", conversationId).order("created_at", { ascending: false }).limit(1).maybeSingle();
      return data ? { id: data.id as string, actor: data.actor as string } : null;
    },
    async insertMemberMessage(conversationId, body) {
      const { error } = await session.client.from("messages").insert({ conversation_id: conversationId, author_id: owner, actor: "member", body });
      if (error) throw new ChatError(502, "MESSAGE_SAVE_FAILED");
    },
    async recentMessages(conversationId, limit) {
      const { data } = await session.client.from("messages").select("id,actor,body,created_at").eq("conversation_id", conversationId).order("created_at", { ascending: false }).limit(limit);
      return (data ?? []) as Array<{ id: string; actor: string; body: string; created_at?: string }>;
    },
    async saveAssistantMessage(conversationId, body, metadata) {
      // Assistant rows can only be written with the server key, never by the member's own session.
      const { data, error } = await svc.from("messages").insert({ conversation_id: conversationId, actor: "assistant", body, metadata }).select("id").single();
      if (error || !data) throw new ChatError(502, "MESSAGE_SAVE_FAILED");
      return data.id as string;
    },
    async deleteMessage(id) { await svc.from("messages").delete().eq("id", id); },
    async touchConversation(id) { await session.client.from("conversations").update({ updated_at: new Date().toISOString() }).eq("id", id); },
    async settleUsage({ messageId, providerId, tokens, credits }) {
      // Token usage stays in the usage report for every role.
      await svc.rpc("add_provider_usage", {
        p_provider_id: providerId,
        p_tokens: tokens,
      });
      // Admin and super_admin never lose credits or quota: no deduction and no ledger row.
      if (isAdmin) return;
      const { data: quotaRows, error: quotaError } = await svc.rpc(
        "consume_user_quota",
        { p_owner: owner, p_tokens: tokens, p_credits: credits },
      );
      if (quotaError) {
        throw new ChatError(503, "QUOTA_SETTLEMENT_FAILED");
      }
      const quota = Array.isArray(quotaRows) ? quotaRows[0] : quotaRows;
      if (quota && quota.allowed === false) {
        throw new ChatError(
          429,
          String(quota.reason ?? "QUOTA_EXCEEDED").toUpperCase(),
        );
      }
      if (credits > 0) {
        await svc.from("credits_ledger").upsert(
          { owner_id: owner, kind: "usage", amount: -credits, idempotency_key: `usage:${messageId}`, note: `usage ${tokens} tokens` },
          { onConflict: "idempotency_key", ignoreDuplicates: true }
        );
      }
    },
  };
}

const sseHeaders = { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no" };

function logOutcome(c: Context<AppEnv>, userId: string, category: Category, startedAt: number, result: ChatResult | null, errorCode?: string, billable = true) {  const work = logUsage({
    userId, category, conversationId: result?.conversationId ?? null, messageId: result?.messageId ?? null,
    providerName: result?.provider ?? null, model: result?.model ?? null, keyId: result?.keyId ?? null,
    promptTokens: result?.usage.promptTokens, completionTokens: result?.usage.completionTokens, totalTokens: result?.usage.totalTokens, credits: billable ? result?.credits : 0,
    latencyMs: Date.now() - startedAt, attempts: result?.attempts ?? null,
    status: errorCode ? "error" : result?.partial ? "partial" : "ok", errorCode: errorCode ?? null,
  });
  try { c.executionCtx.waitUntil(work); } catch { /* no execution context (tests) */ }
}

/** True for admin and super_admin. Read with the service client, never from the request body. */
async function adminReader(svc: SupabaseClient | null, userId: string, email: string | null | undefined): Promise<boolean> {
  if (!svc) return false;
  try {
    const { data } = await svc.from("profiles").select("role").eq("id", userId).maybeSingle();
    return isAdminRole(data?.role) || shouldPromoteOwner({ role: data?.role, email, ownerEmail: env.OWNER_EMAIL });
  } catch { return false; }
}

/**
 * A failed turn leaves a small record for the owner: which model was tried, with what code, and how
 * long it took. A member never sees this. Best effort: a log problem never replaces the answer.
 */
async function logRouteFailure(svc: SupabaseClient, userId: string, code: string, extra?: Record<string, unknown>) {
  const trail = Array.isArray(extra?.trail) ? extra.trail : null;
  if (!trail || trail.length === 0) return;
  try {
    await svc.from("audit_logs").insert({
      actor_id: userId,
      action: "chat.route_failed",
      metadata: { code, trail: trail.slice(0, 20) },
    });
  } catch { /* audit is best effort */ }
}

/**
 * The daily message cap of one member, when the owner set it. The count is read for today only and
 * is bounded, so one chat never becomes a table scan. A full cap is a clear, kind message.
 */
export async function dailyMessagesUsed(svc: SupabaseClient, ownerId: string): Promise<{ limit: number | null; used: number }> {
  const { data: quota, error } = await svc.from("user_quotas").select("daily_message_limit").eq("owner_id", ownerId).maybeSingle();
  // An old database has no such column; then there is no cap.
  if (error) return { limit: null, used: 0 };
  const limit = Number((quota as { daily_message_limit?: number | null } | null)?.daily_message_limit ?? 0);
  if (!Number.isFinite(limit) || limit <= 0) return { limit: null, used: 0 };
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const { count } = await svc
    .from("messages")
    .select("id,conversations!inner(owner_id)", { count: "exact", head: true })
    .eq("conversations.owner_id", ownerId)
    .eq("actor", "member")
    .gte("created_at", start.toISOString());
  return { limit, used: Number(count ?? 0) };
}

/**
 * Guest chat: no account, a small fixed free credit checked per device and IP, no stored
 * conversation. The member prompt and the real provider chain are used, so a guest gets a real
 * answer. When the credit ends the answer is GUEST_CREDIT_EXHAUSTED and the page offers sign-up.
 */
async function handleGuestChat(c: Context<AppEnv>, force: boolean | null): Promise<Response> {
  const svc = createServiceRoleClient();
  if (!svc) throw new ChatError(503, "SERVER_NOT_CONFIGURED");
  const guest = guestIdentity(c);
  allow(c, `guest-ip:${guest.ip}`, { limit: 30, windowMs: 60_000 });
  allow(c, `guest-device:${guest.deviceId}`, { limit: 8, windowMs: 60_000 });
  const body = await readBody(c);
  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (!message || message.length > MAX_MESSAGE_LENGTH) throw new ChatError(400, "INVALID_MESSAGE");
  const category: Category = body.category === "coding" ? "coding" : "chat";
  const wantsStream = force ?? body.stream === true;
  const credit = await consumeGuestCredit(svc, { deviceId: guest.deviceId, ip: guest.ip, kind: category });
  if (!credit.allowed) throw new ChatError(402, credit.error, { guestRemaining: 0 });
  const runtime = await loadRuntime(svc, category, "member");
  if (runtime.chain.length === 0) throw new ChatError(503, "AI_NOT_CONFIGURED");
  const timeZone = normalizeTimeZone(body.timeZone);
  const now = new Date();
  const history = Array.isArray(body.history)
    ? body.history
      .filter((item: unknown): item is { role: string; content: string; createdAt?: string } => {
        const row = item as { role?: unknown; content?: unknown; createdAt?: unknown } | null;
        return Boolean(row) && (row!.role === "user" || row!.role === "assistant") && typeof row!.content === "string";
      })
      .slice(-12)
      .map((item: { role: string; content: string; createdAt?: string }) => ({
        role: item.role as "user" | "assistant",
        content: stampMessage(item.content.slice(0, 4_000), item.createdAt, timeZone),
      }))
    : [];
  const messages: ModelMessage[] = [
    { role: "system", content: [runtime.systemPrompt, currentTimeBlock(now, timeZone)].filter(Boolean).join("\n\n") },
    ...history,
    { role: "user", content: stampMessage(message, now.toISOString(), timeZone) },
  ];
  const router = createRouter(routerDeps(svc, runtime.tuning), runtime.chain);
  if (!wantsStream) {
    const routed = await router(messages, new AbortController().signal);
    return c.json({ conversationId: "guest", messageId: null, message: stripIdentityTail(routed.text), tokens: routed.usage.totalTokens, guestRemaining: credit.remaining });
  }
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const writer = writable.getWriter();
  const encoder = new TextEncoder();
  const abort = new AbortController();
  let clientGone = false;
  const stop = () => { clientGone = true; };
  c.req.raw.signal.addEventListener("abort", stop, { once: true });
  writer.closed.catch(stop);
  const send = (event: string, data: unknown) => { if (!clientGone) writer.write(encoder.encode(sseMessage(event, data))).catch(stop); };
  const work = (async () => {
    const heartbeat = setInterval(() => send("ping", { at: Date.now() }), 15_000);
    try {
      const routed = await router(messages, abort.signal, text => send("delta", { text }));
      send("done", { conversationId: "guest", messageId: null, tokens: routed.usage.totalTokens, guestRemaining: credit.remaining });
    } catch (error) {
      send("error", { error: error instanceof ChatError ? error.code : error instanceof Error && /timeout|abort/i.test(error.message) ? "TIMEOUT" : "AI_REQUEST_FAILED" });
    } finally {
      clearInterval(heartbeat);
      try { await writer.close(); } catch { /* already closed */ }
    }
  })();
  try { c.executionCtx.waitUntil(work); } catch { /* tests without an execution context */ }
  return new Response(readable, { status: 200, headers: sseHeaders });
}

async function handleChat(c: Context<AppEnv>, force: boolean | null): Promise<Response> {
  const startedAt = Date.now();
  // No Authorization header means a guest: no account, a small fixed free credit.
  if (!c.req.header("authorization")) return handleGuestChat(c, force);
  const session = await requireMember(c);
  allow(c, `chat:${session.user.id}`, { limit: 20, windowMs: 60_000 });
  const body = await readBody(c);
  const regenerate = body.regenerate === true;
  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (!regenerate && (!message || message.length > MAX_MESSAGE_LENGTH)) throw new ChatError(400, "INVALID_MESSAGE");
  if (body.conversationId !== undefined && !isUuid(body.conversationId)) throw new ChatError(400, "INVALID_CONVERSATION");
  if (body.personaId !== undefined && !isUuid(body.personaId)) throw new ChatError(400, "INVALID_PERSONA");
  const category: Category = body.category === "coding" ? "coding" : "chat";
  const wantsStream = force ?? body.stream === true;

  const svc = createServiceRoleClient();
  if (!svc) throw new ChatError(503, "SERVER_NOT_CONFIGURED");
  const { data: memberProfile } = await svc
    .from("profiles")
    .select("role")
    .eq("id", session.user.id)
    .maybeSingle();
  // The profile (and its prompt) is picked from the ROLE in the database, not from the request.
  let role = memberProfile?.role ?? null;
  // The panel owner can never fall back to a member prompt: a wrong row is repaired right here.
  if (shouldPromoteOwner({ role, email: session.user.email, ownerEmail: env.OWNER_EMAIL })) {
    await svc.from("profiles").update({ role: "super_admin" }).eq("id", session.user.id);
    role = "super_admin";
  }
  const isAdmin = isAdminRole(role);
  // Owner, admin and member get three separate prompt rows. An admin never reads the owner row.
  const roleKind = profileKindFor(role);
  if (!isAdmin) {
    // The owner may set a daily message cap. It is checked before anything is charged or sent.
    const cap = await dailyMessagesUsed(svc, session.user.id);
    if (cap.limit !== null && cap.used >= cap.limit) throw new ChatError(429, "DAILY_MESSAGE_LIMIT");
  }
  let runtime = await loadRuntime(svc, category, roleKind);
  // An image needs a model that reads images. The vision model goes first; with none, the member
  // gets one clear sentence instead of a vague "the model rejected the photo".
  const hasImageAttachments = (await imageAttachmentIds(svc, session.user.id, body.attachmentIds)).length > 0;
  if (hasImageAttachments) {
    const visionChain = await visionChainFor(svc, runtime.chain, roleKind);
    if (visionChain.length === 0) throw new ChatError(400, "MODEL_CANNOT_READ_IMAGE", { detail: MODEL_CANNOT_READ_IMAGE_FA });
    runtime = { ...runtime, chain: visionChain };
  }
  // Only the answer is checked as a whole when it is short; the first sentence is checked early so
  // the rest can stream live. A rejected answer is not shown, and the same model gets one nudge for
  // a wrong language before the chain moves on.
  const freeMode = runtime.openness === "free";
  const expectedOf = (messages: ModelMessage[]) => expectedLanguage(runtime.languagePolicy, [...messages].reverse().find(item => item.role === "user")?.content ?? "");
  const wrongLanguage = (text: string, messages: ModelMessage[]) => {
    const expected = expectedOf(messages);
    if (expected && !matchesLanguage(expected, detectLanguage(text))) return true;
    return expected ? hasForeignSentence(text, expected) : hasMixedSentence(text);
  };
  // The owner path has no language, content or tone guard: the model's answer goes through as it is.
  const isOwnerPath = roleKind === "owner";
  // Owner reasoning models (for example @cf/qwen/qwen3.8-27b) need time to think on a long prompt;
  // cutting them at 45 s/120 s used to lose the answer before it was saved.
  const routerTuning: Tuning | undefined = isOwnerPath
    ? {
        temperature: runtime.tuning?.temperature ?? 0.7,
        topP: runtime.tuning?.topP ?? 1,
        maxTokens: runtime.tuning?.maxTokens ?? 2048,
        ...runtime.tuning,
        firstByteTimeoutMs: OWNER_FIRST_BYTE_TIMEOUT_MS,
        totalTimeoutMs: OWNER_TOTAL_TIMEOUT_MS,
      }
    : runtime.tuning;
  const router = createRouter(routerDeps(svc, routerTuning), runtime.chain, undefined, isOwnerPath ? { deadlineMs: OWNER_CHAT_DEADLINE_MS, failFast: true } : {
    acceptText: (text, messages, partial) => {
      if (wrongLanguage(text, messages)) return false;
      // The broken-text rule needs the whole answer; a first sentence cannot be judged by it.
      return partial ? true : answerProblem(text) === null;
    },
    // A wrong language is worth one clear nudge to the same model, in ONE message for the member.
    shouldRepair: (text, messages) => wrongLanguage(text, messages),
    repairMessages: messages => [...messages, { role: "system" as const, content: `${languageInstruction(runtime.languagePolicy)}\nپاسخ قبلی در زبان درست نبود. دوباره کامل و فقط در همین زبان جواب بده.` }],
    repairPrefix: "ببخشید، جواب قبلی درست نبود. ",
    // On the free level a model may decline. The panel does not hide that: the next model in the
    // chain gets the request, and when every model declines the honest refusal is the answer.
    keepRejected: text => freeMode && isRefusal(text),
  });
  if (!isAdmin) {
    const { data: quotaRows, error: quotaError } = await svc.rpc(
      "check_user_quota",
      { p_owner: session.user.id },
    );
    if (quotaError) {
      throw new ChatError(503, "QUOTA_CHECK_FAILED");
    }
    const quota = Array.isArray(quotaRows) ? quotaRows[0] : quotaRows;
    if (quota && quota.allowed === false) {
      throw new ChatError(
        429,
        String(quota.reason ?? "QUOTA_EXCEEDED").toUpperCase(),
      );
    }
  }
  // Files the member attached become readable text; images become real image content parts.
  const attachments = await attachmentBundle(svc, session.user.id, body.attachmentIds).catch(() => ({ context: "", images: [] }));
  const messageWithFiles = attachments.context ? `${message}\n\n${attachments.context}`.slice(0, MAX_MESSAGE_LENGTH) : message;

  // A member has a small, private memory. It is added to THIS turn's prompt only, never to the
  // cached role runtime, and it is saved from the member's own words.
  let turnRuntime = runtime;
  if (!isAdmin) {
    const memory = await loadMemory(svc, session.user.id).catch(() => null);
    if (memory?.enabled) {
      if (memory.items.length > 0) turnRuntime = { ...runtime, systemPrompt: [runtime.systemPrompt, memoryBlock(memory.items)].filter(Boolean).join("\n\n") };
      c.executionCtx.waitUntil(rememberMessage(svc, session.user.id, message));
    }
  }

  const prepared = await prepareChatTurn({
    store: supabaseStore(session, svc, isAdmin, isAdmin),
    runtime: turnRuntime,
    router,
    bypassBilling: isAdmin,
    body: {
      conversationId: body.conversationId,
      message: messageWithFiles,
      images: attachments.images,
      regenerate,
      timeZone: typeof body.timeZone === "string" ? body.timeZone : undefined,
      // Ignore a member-supplied persona: the member profile comes from the admin panel only.
      personaId: isAdmin ? body.personaId : undefined,
    },
  });

  if (!wantsStream) {
    try {
      const result = await executeChatTurn(prepared, { signal: c.req.raw.signal });
      logOutcome(c, session.user.id, category, startedAt, result, undefined, !isAdmin);
      // The first real answer is what pays an invite reward to both sides (idempotent, best effort).
      if (!isAdmin) { try { c.executionCtx.waitUntil(grantInviteReward(svc, session.user.id)); } catch { void grantInviteReward(svc, session.user.id); } }
      return c.json({ conversationId: result.conversationId, messageId: result.messageId, message: result.text, tokens: result.tokens, createdAt: result.createdAt });
    } catch (error) {
      logOutcome(c, session.user.id, category, startedAt, null, error instanceof ChatError ? error.code : "AI_REQUEST_FAILED", !isAdmin);
      if (error instanceof ChatError) await logRouteFailure(svc, session.user.id, error.code, error.extra);
      throw error;
    }
  }

  // Streaming: the work keeps running (and is saved) even if the connection closes, via waitUntil.
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const writer = writable.getWriter();
  const encoder = new TextEncoder();
  const abort = new AbortController();
  let clientGone = false;
  // A closed tab only stops the writes. The turn keeps running in the Worker and is saved, so the
  // member finds the full answer when the chat is opened again.
  const stop = () => { clientGone = true; };
  c.req.raw.signal.addEventListener("abort", stop, { once: true });
  writer.closed.catch(stop);
  const send = (event: string, data: unknown) => { if (!clientGone) writer.write(encoder.encode(sseMessage(event, data))).catch(stop); };

  const work = (async () => {
    // A stream that says nothing looks dead to the client, so a small event keeps it open while the
    // model writes the answer that is still held back.
    const heartbeat = setInterval(() => send("ping", { at: Date.now() }), 15_000);
    try {
      await streamChatTurn(prepared, {
        signal: abort.signal,
        send,
        onSettled: result => {
          logOutcome(c, session.user.id, category, startedAt, result, undefined, !isAdmin);
          if (!isAdmin) void grantInviteReward(svc, session.user.id);
        },
        onFailed: (code, extra) => {
          logOutcome(c, session.user.id, category, startedAt, null, code, !isAdmin);
          void logRouteFailure(svc, session.user.id, code, extra);
        },
      });
    } finally {
      clearInterval(heartbeat);
      try { await writer.close(); } catch { /* already closed */ }
    }
  })();
  c.executionCtx.waitUntil(work);
  return new Response(readable, { status: 200, headers: sseHeaders });
}

/**
 * One request for a server job: same role, prompt and guard as the live chat, but no browser.
 * The caller writes the steps and the final answer to the job row.
 */
export async function runPromptForJob(input: { ownerId: string; prompt: string; category: Category; system?: string }): Promise<{ text: string; model: string; latencyMs: number }> {
  const svc = createServiceRoleClient();
  if (!svc) throw new ChatError(503, "SERVER_NOT_CONFIGURED");
  const { data: profile } = await svc.from("profiles").select("role").eq("id", input.ownerId).maybeSingle();
  const isAdmin = isAdminRole(profile?.role);
  const jobKind = profileKindFor(profile?.role);
  const runtime = await loadRuntime(svc, input.category, jobKind);
  if (runtime.chain.length === 0) throw new ChatError(503, "AI_NOT_CONFIGURED");
  const messages: ModelMessage[] = [
    { role: "system", content: input.system ?? runtime.systemPrompt },
    { role: "user", content: input.prompt },
  ];
  const freeMode = runtime.openness === "free";
  const jobTuning: Tuning | undefined = jobKind === "owner"
    ? {
        temperature: runtime.tuning?.temperature ?? 0.7,
        topP: runtime.tuning?.topP ?? 1,
        maxTokens: runtime.tuning?.maxTokens ?? 2048,
        ...runtime.tuning,
        firstByteTimeoutMs: OWNER_FIRST_BYTE_TIMEOUT_MS,
        totalTimeoutMs: OWNER_TOTAL_TIMEOUT_MS,
      }
    : runtime.tuning;
  const router = createRouter(routerDeps(svc, jobTuning), runtime.chain, undefined, jobKind === "owner" ? { deadlineMs: OWNER_CHAT_DEADLINE_MS, failFast: true } : {
    acceptText: (text, rows, partial) => {
      const expected = expectedLanguage(runtime.languagePolicy, input.prompt);
      if (expected && !matchesLanguage(expected, detectLanguage(text))) return false;
      if (expected ? hasForeignSentence(text, expected) : hasMixedSentence(text)) return false;
      return partial ? true : answerProblem(text) === null;
    },
    keepRejected: text => freeMode && isRefusal(text),
  });
  const startedAt = Date.now();
  const routed = await router(messages, new AbortController().signal);
  const text = jobKind === "owner" || input.system ? routed.text : stripIdentityTail(routed.text);
  return { text, model: routed.target.model, latencyMs: Date.now() - startedAt };
}

export function registerChatRoutes(app: Hono<AppEnv>) {
  // Guest free credit status: shows the remaining free answers and never needs a login.
  app.get("/api/guest/status", async c => {
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ limit: 0, used: 0, remaining: 0, error: "SERVER_NOT_CONFIGURED" });
    return c.json(await guestStatus(svc, guestIdentity(c)));
  });
  // Streaming (Server-Sent Events) and plain JSON share one implementation.
  app.post("/api/v1/chat/stream", c => handleChat(c, true));
  app.post("/api/v1/chat", c => handleChat(c, null));
  // Kept for the first web client.
  app.post("/api/ai/chat", c => handleChat(c, false));

  app.get("/api/v1/conversations", async c => {
    const session = await requireMember(c);
    const archived = c.req.query("archived") === "true";
    const limit = Math.min(Math.max(Number(c.req.query("limit")) || 50, 1), 100);
    const offset = Math.max(Number(c.req.query("offset")) || 0, 0);
    const search = (c.req.query("search") ?? "").trim().slice(0, 100);
    if (search) {
      const { data, error } = await session.client.rpc("search_conversations", { p_query: search, p_limit: limit });
      if (error) return c.json({ error: "CONVERSATIONS_READ_FAILED" }, 502);
      return c.json({ conversations: data ?? [], limit, offset: 0 });
    }
    let query = session.client.from("conversations").select("id,title,workspace_id,created_at,updated_at,archived_at").eq("owner_id", session.user.id);
    query = archived ? query.not("archived_at", "is", null) : query.is("archived_at", null);
    const { data, error } = await query.order("updated_at", { ascending: false }).range(offset, offset + limit - 1);
    if (error) return c.json({ error: "CONVERSATIONS_READ_FAILED" }, 502);
    let conversations = (data ?? []) as Array<Record<string, unknown> & { id: string }>;
    // The model of the last answer shows in the list for an admin only. The member's list stays clean.
    const svc = createServiceRoleClient();
    const isAdmin = await adminReader(svc, session.user.id, session.user.email);
    if (isAdmin && svc && conversations.length > 0) {
      const { data: lastRows } = await svc
        .from("messages")
        .select("conversation_id,metadata,created_at")
        .in("conversation_id", conversations.map(row => row.id))
        .eq("actor", "assistant")
        .order("created_at", { ascending: false })
        .limit(500);
      const lastBy = new Map<string, { model?: string; provider?: string }>();
      for (const row of lastRows ?? []) {
        const key = String((row as { conversation_id: string }).conversation_id);
        if (!lastBy.has(key)) lastBy.set(key, ((row as { metadata?: { model?: string; provider?: string } | null }).metadata) ?? {});
      }
      conversations = conversations.map(row => {
        const meta = lastBy.get(row.id);
        return {
          ...row,
          lastModel: meta?.model ? modelFingerprint(meta.model) : null,
          lastProvider: typeof meta?.provider === "string" ? meta.provider : null,
        };
      });
    }
    return c.json({ conversations, limit, offset });
  });

  app.post("/api/v1/conversations", async c => {
    const session = await requireMember(c);
    const body = await readBody(c);
    const title = typeof body.title === "string" && body.title.trim() ? makeTitle(body.title, 120) : undefined;
    const { data, error } = await session.client.from("conversations").insert({ owner_id: session.user.id, ...(title ? { title } : {}) }).select("id,title,created_at,updated_at").single();
    if (error || !data) return c.json({ error: "CONVERSATION_CREATE_FAILED" }, 502);
    return c.json({ conversation: data }, 201);
  });

  app.patch("/api/v1/conversations/:id", async c => {
    const session = await requireMember(c);
    const id = c.req.param("id");
    if (!isUuid(id)) return c.json({ error: "INVALID_CONVERSATION" }, 400);
    const body = await readBody(c);
    const patch: Record<string, unknown> = {};
    if (typeof body.title === "string" && body.title.trim()) patch.title = makeTitle(body.title, 120);
    if (typeof body.archived === "boolean") patch.archived_at = body.archived ? new Date().toISOString() : null;
    if (!Object.keys(patch).length) return c.json({ error: "NO_CHANGES" }, 400);
    const { data, error } = await session.client.from("conversations").update(patch).eq("id", id).eq("owner_id", session.user.id).select("id,title,archived_at,updated_at").maybeSingle();
    if (error) return c.json({ error: "CONVERSATION_UPDATE_FAILED" }, 502);
    if (!data) return c.json({ error: "CONVERSATION_NOT_FOUND" }, 404);
    return c.json({ conversation: data });
  });

  app.delete("/api/v1/conversations/:id", async c => {
    const session = await requireMember(c);
    const id = c.req.param("id");
    if (!isUuid(id)) return c.json({ error: "INVALID_CONVERSATION" }, 400);
    const { data, error } = await session.client.from("conversations").delete().eq("id", id).eq("owner_id", session.user.id).select("id").maybeSingle();
    if (error) return c.json({ error: "CONVERSATION_DELETE_FAILED" }, 502);
    if (!data) return c.json({ error: "CONVERSATION_NOT_FOUND" }, 404);
    return c.body(null, 204);
  });

  // The system prompt (role persona, owner profile and panel capabilities) for the on-device
  // model. The role comes from the database, so one role never receives another role's prompt.
  app.get("/api/v1/chat/profile", async c => {
    const session = await requireMember(c);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const { data: profile } = await svc.from("profiles").select("role").eq("id", session.user.id).maybeSingle();
    let role = (profile as { role?: string | null } | null)?.role ?? null;
    if (shouldPromoteOwner({ role, email: session.user.email, ownerEmail: env.OWNER_EMAIL })) role = "super_admin";
    const kind = profileKindFor(role);
    const runtime = await loadRuntime(svc, "chat", kind).catch(() => null);
    if (!runtime) return c.json({ error: "PROFILE_READ_FAILED" }, 502);
    const timeZone = c.req.query("timeZone");
    const systemPrompt = timeZone ? [runtime.systemPrompt, currentTimeBlock(new Date(), timeZone)].filter(Boolean).join("\n\n") : runtime.systemPrompt;
    return c.json({ kind, systemPrompt });
  });

  // Which model the chat would use now, as a one-way mark. The panel compares it with the mark of
  // the conversation to warn that a new chat is the honest choice after a model change.
  app.get("/api/v1/chat/current-model", async c => {
    const session = await requireMember(c);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const { data: profile } = await svc.from("profiles").select("role").eq("id", session.user.id).maybeSingle();
    const isAdmin = isAdminRole(profile?.role) || shouldPromoteOwner({ role: profile?.role, email: session.user.email, ownerEmail: env.OWNER_EMAIL });
    const runtime = await loadRuntime(svc, "chat", profileKindFor(isAdmin ? profile?.role ?? "admin" : "member")).catch(() => null);
    const head = runtime?.chain[0]?.model ?? null;
    return c.json({ fingerprint: head ? modelFingerprint(head) : null });
  });

  app.get("/api/v1/conversations/:id/messages", async c => {
    const session = await requireMember(c);
    const id = c.req.param("id");
    if (!isUuid(id)) return c.json({ error: "INVALID_CONVERSATION" }, 400);
    const isAdmin = await adminReader(createServiceRoleClient(), session.user.id, session.user.email);
    const limit = Math.min(Math.max(Number(c.req.query("limit")) || 100, 1), 200);
    const beforeRaw = c.req.query("before");
    const before = beforeRaw && !Number.isNaN(Date.parse(beforeRaw)) ? beforeRaw : null;
    let query = session.client.from("messages").select("id,actor,body,metadata,created_at").eq("conversation_id", id);
    if (before) query = query.lt("created_at", before);
    const { data, error } = await query.order("created_at", { ascending: false }).limit(limit);
    if (error) return c.json({ error: "MESSAGES_READ_FAILED" }, 502);
    const rows = (data ?? []).reverse().map(row => {
      const meta = row.metadata as { model?: string; provider?: string; latencyMs?: number; panel?: string | null } | null;
      const tag = tagForRole(String(row.actor), meta, isAdmin, modelFingerprint);
      return {
        ...row,
        modelFingerprint: tag.modelFingerprint,
        // The panel default at answer time. Only a change of this mark is worth a warning.
        panelFingerprint: row.actor === "assistant" ? meta?.panel ?? null : null,
        // The model tag: admin and super_admin only. A member gets null for all three fields.
        providerLabel: tag.providerLabel,
        latencyMs: tag.latencyMs,
        modelTag: isAdmin && row.actor === "assistant" ? modelTagText(tag) : null,
      };
    });
    return c.json({ messages: rows, limit });
  });
}
