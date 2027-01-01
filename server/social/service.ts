import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "../lib/api";
import { decryptSecret, encryptSecret } from "../providerSecrets";
import { logUsage } from "../turso";
import { generateMedia, mediaErrorFa, type MediaConnection } from "../media/mediaProviders";
import { pickMediaModels, type MediaModelRow } from "../media/mediaModels";
import { getSocialGateway, registerSocialGateway } from "./gatewayRegistry";
import { instagramGateway } from "./instagramGateway";
import { parseTehranSchedule } from "./time";
import {
  MEDIA_REQUIRED_MESSAGE, SESSION_EXPIRED_MESSAGE, SOCIAL_ACTION_TYPES, UNKNOWN_RESULT_MESSAGE,
  SocialGatewayError, type SocialActionStatus, type SocialActionType, type SocialCredentials, type SocialPlatform,
  type SocialSessionKind,
} from "./types";

export const SOCIAL_BUCKET = "sk-private-files";
export const WARNING_VERSION = "2026-12-24-v1";
export const WARNING_TEXT_FA =
  "این اتصال غیررسمی است و ممکن است حساب اینستاگرام محدود یا مسدود شود. sessionid/کوکی فقط رمزگذاری‌شده روی سرور نگه داشته می‌شود و هرگز در پاسخ‌ها یا لاگ‌ها برنمی‌گردد. مسئولیت استفاده از این اتصال با خودت است.";
export const SESSION_EXPIRED_CODE_MESSAGE = SESSION_EXPIRED_MESSAGE;

let defaultsRegistered = false;
/** Registers the built-in Instagram gateway once. New platforms are added here without touching routes. */
export function registerDefaultSocialGateways(): void {
  if (defaultsRegistered) return;
  registerSocialGateway(instagramGateway);
  defaultsRegistered = true;
}

export type AccountRow = {
  id: string; owner_id: string; platform: SocialPlatform; external_id?: string | null;
  username?: string | null; display_name?: string | null; avatar_url?: string | null;
  status: string; active: boolean; consent_accepted_at?: string | null;
  connected_at?: string | null; last_checked_at?: string | null; last_error?: string | null;
  session_expires_at?: string | null;
};

export type ActionRow = {
  id: string; owner_id: string; account_id: string; platform: SocialPlatform; action_type: SocialActionType;
  status: SocialActionStatus; title?: string | null; caption?: string | null; media_path?: string | null;
  media_type?: string | null; target_ref?: string | null; params?: Record<string, unknown> | null;
  result?: Record<string, unknown> | null; scheduled_at?: string | null; timezone?: string | null;
  idempotency_key?: string | null; attempt_count?: number | null; started_at?: string | null;
  published_at?: string | null; error?: string | null; created_at?: string | null; updated_at?: string | null;
};

export const sessionAad = (accountId: string, ownerId: string) => `sk|instagram_sessions|${accountId}|${ownerId}`;
export const pendingLoginAad = (pendingId: string, ownerId: string) => `sk|instagram_pending_logins|${pendingId}|${ownerId}`;

/** Only these fields ever leave the server for an account. Secrets are not in this type. */
export function publicAccount(row: AccountRow | null | undefined) {
  if (!row) return null;
  return {
    id: row.id,
    platform: row.platform,
    externalId: row.external_id ?? null,
    username: row.username ?? null,
    displayName: row.display_name ?? null,
    avatarUrl: row.avatar_url ?? null,
    status: row.status,
    active: row.active === true,
    consentAcceptedAt: row.consent_accepted_at ?? null,
    connectedAt: row.connected_at ?? null,
    lastCheckedAt: row.last_checked_at ?? null,
    lastError: row.last_error ?? null,
    sessionExpiresAt: row.session_expires_at ?? null,
  };
}

/** Strips any credentials before a gateway owns it. Whitespace and header injection are rejected. */
export function normalizeConnectInput(body: Record<string, unknown>): { credentials: SocialCredentials; kind: SocialSessionKind } | null {
  const pick = (...keys: string[]) => {
    for (const key of keys) {
      const value = body[key];
      if (typeof value === "string" && value.trim()) return value.trim();
    }
    return "";
  };
  const sessionId = pick("sessionid", "sessionId");
  const cookies = pick("cookie", "cookies");
  if (!sessionId && !cookies) return null;
  if (/[\r\n]/.test(sessionId) || /[\r\n]/.test(cookies)) return null;
  const credentials: SocialCredentials = {
    ...(sessionId ? { sessionId } : {}),
    ...(cookies ? { cookies } : {}),
    ...(pick("csrfToken", "csrftoken") ? { csrfToken: pick("csrfToken", "csrftoken") } : {}),
    ...(pick("userAgent") ? { userAgent: pick("userAgent") } : {}),
  };
  return { credentials, kind: cookies ? "cookie" : "sessionid" };
}

export async function getActiveAccount(svc: SupabaseClient, ownerId: string, platform: SocialPlatform = "instagram"): Promise<AccountRow | null> {
  const { data, error } = await svc.from("instagram_accounts")
    .select("id,owner_id,platform,external_id,username,display_name,avatar_url,status,active,consent_accepted_at,connected_at,last_checked_at,last_error,session_expires_at")
    .eq("owner_id", ownerId).eq("platform", platform).eq("active", true).maybeSingle();
  if (error) throw new ApiError(502, "INSTAGRAM_ACCOUNT_READ_FAILED");
  return (data as AccountRow | null) ?? null;
}

export async function readConsent(svc: SupabaseClient, ownerId: string, platform: SocialPlatform = "instagram"): Promise<{ accepted: boolean; acceptedAt: string | null; warningVersion: string | null }> {
  const { data, error } = await svc.from("instagram_consents")
    .select("accepted_at,warning_version").eq("owner_id", ownerId).eq("platform", platform).maybeSingle();
  if (error || !data) return { accepted: false, acceptedAt: null, warningVersion: null };
  const row = data as { accepted_at?: string | null; warning_version?: string | null };
  return { accepted: Boolean(row.accepted_at), acceptedAt: row.accepted_at ?? null, warningVersion: row.warning_version ?? null };
}

export async function saveConsent(svc: SupabaseClient, ownerId: string, platform: SocialPlatform = "instagram", warningVersion = WARNING_VERSION): Promise<{ accepted: boolean; acceptedAt: string; warningVersion: string }> {
  const acceptedAt = new Date().toISOString();
  const { error } = await svc.from("instagram_consents").upsert({
    owner_id: ownerId, platform, warning_version: warningVersion, accepted_at: acceptedAt,
  }, { onConflict: "owner_id,platform" });
  if (error) throw new Error("CONSENT_SAVE_FAILED");
  return { accepted: true, acceptedAt, warningVersion };
}

async function encryptCredentials(accountId: string, ownerId: string, credentials: SocialCredentials): Promise<string | null> {
  return encryptSecret(JSON.stringify(credentials), sessionAad(accountId, ownerId));
}

/** Decrypts the session for one request only. The return value is never serialized or logged. */
export async function loadCredentials(svc: SupabaseClient, account: AccountRow): Promise<SocialCredentials | null> {
  const { data, error } = await svc.from("instagram_sessions")
    .select("secret_cipher").eq("account_id", account.id).eq("owner_id", account.owner_id).maybeSingle();
  if (error || !data) return null;
  const cipher = (data as { secret_cipher?: unknown }).secret_cipher;
  if (typeof cipher !== "string") return null;
  const plain = await decryptSecret(cipher, sessionAad(account.id, account.owner_id));
  if (!plain) return null;
  try { return JSON.parse(plain) as SocialCredentials; } catch { return null; }
}

/**
 * Stores one page and its encrypted session. One active page per member per platform:
 * a second connect is refused until the member disconnects the current page.
 */
export async function connectAccount(
  svc: SupabaseClient,
  input: { ownerId: string; platform?: SocialPlatform; profile: { externalId?: string | null; username?: string | null; displayName?: string | null; avatarUrl?: string | null }; credentials: SocialCredentials; kind: SocialSessionKind },
): Promise<{ ok: true; account: AccountRow } | { ok: false; code: "ACCOUNT_ALREADY_CONNECTED" | "ENCRYPTION_NOT_CONFIGURED" | "ACCOUNT_SAVE_FAILED" }> {
  const platform = input.platform ?? "instagram";
  const existing = await getActiveAccount(svc, input.ownerId, platform);
  if (existing) return { ok: false, code: "ACCOUNT_ALREADY_CONNECTED" };
  const consent = await readConsent(svc, input.ownerId, platform);
  if (!consent.accepted) return { ok: false, code: "ACCOUNT_SAVE_FAILED" };
  const now = new Date().toISOString();
  const { data, error } = await svc.from("instagram_accounts").insert({
    owner_id: input.ownerId, platform,
    external_id: input.profile.externalId ?? null,
    username: input.profile.username ?? null,
    display_name: input.profile.displayName ?? null,
    avatar_url: input.profile.avatarUrl ?? null,
    status: "connected", active: true, consent_accepted_at: consent.acceptedAt,
    connected_at: now, last_checked_at: now, updated_at: now,
  }).select("id,owner_id,platform,external_id,username,display_name,avatar_url,status,active,consent_accepted_at,connected_at,last_checked_at,last_error,session_expires_at").single();
  if (error || !data) {
    return { ok: false, code: /duplicate|unique/i.test(error?.message ?? "") ? "ACCOUNT_ALREADY_CONNECTED" : "ACCOUNT_SAVE_FAILED" };
  }
  const account = data as AccountRow;
  const cipher = await encryptCredentials(account.id, input.ownerId, input.credentials);
  if (!cipher) {
    await svc.from("instagram_accounts").delete().eq("id", account.id).eq("owner_id", input.ownerId);
    return { ok: false, code: "ENCRYPTION_NOT_CONFIGURED" };
  }
  const session = await svc.from("instagram_sessions").upsert({
    account_id: account.id, owner_id: input.ownerId, platform,
    secret_cipher: cipher, secret_kind: input.kind, user_agent: input.credentials.userAgent ?? null, updated_at: now,
  }, { onConflict: "account_id" });
  if (session.error) {
    await svc.from("instagram_accounts").delete().eq("id", account.id).eq("owner_id", input.ownerId);
    return { ok: false, code: "ACCOUNT_SAVE_FAILED" };
  }
  return { ok: true, account };
}

export async function disconnectAccount(svc: SupabaseClient, ownerId: string, platform: SocialPlatform = "instagram"): Promise<boolean> {
  const account = await getActiveAccount(svc, ownerId, platform);
  if (!account) return false;
  const now = new Date().toISOString();
  await svc.from("instagram_accounts").update({ active: false, status: "disconnected", updated_at: now }).eq("id", account.id).eq("owner_id", ownerId);
  // Ciphertext is removed; the page row, history, schedules and cost stay.
  await svc.from("instagram_sessions").delete().eq("account_id", account.id).eq("owner_id", ownerId);
  return true;
}

export type CreateActionInput = {
  id?: string;
  ownerId: string;
  account: AccountRow;
  actionType: SocialActionType;
  title?: string | null;
  caption?: string | null;
  mediaPath?: string | null;
  mediaType?: string | null;
  mediaBase64?: string | null;
  targetRef?: string | null;
  params?: Record<string, unknown>;
  scheduledAt?: string | null;
  timezone?: string;
  idempotencyKey?: string | null;
  status?: SocialActionStatus;
  now?: number;
};

function extensionFor(mime: string): string {
  if (mime === "image/png") return "png";
  if (mime === "image/webp") return "webp";
  return "jpg";
}

const MAX_MEDIA_BYTES = 8 * 1024 * 1024;

/** Creates a durable action. Optional base64 media is stored in the private bucket first. */
export async function createActionRecord(svc: SupabaseClient, input: CreateActionInput): Promise<{ ok: true; action: ActionRow } | { ok: false; code: string; message?: string }> {
  if (!(SOCIAL_ACTION_TYPES as readonly string[]).includes(input.actionType)) return { ok: false, code: "INVALID_ACTION_TYPE" };
  const nowMs = input.now ?? Date.now();
  let scheduled: Date | null = null;
  if (input.scheduledAt) {
    scheduled = parseTehranSchedule(input.scheduledAt);
    if (!scheduled) return { ok: false, code: "INVALID_SCHEDULE", message: "زمان زمان‌بندی معتبر نیست." };
  }
  let status: SocialActionStatus = input.status ?? "draft";
  if (scheduled && !input.status) status = scheduled.getTime() <= nowMs ? "queued" : "scheduled";
  const id = input.id ?? crypto.randomUUID();
  const nowIso = new Date(nowMs).toISOString();
  let mediaPath = input.mediaPath ?? null;
  let mediaType = input.mediaType ?? null;

  if (input.mediaBase64) {
    const cleaned = input.mediaBase64.replace(/^data:[^;]+;base64,/, "");
    let bytes: Uint8Array;
    try { bytes = Uint8Array.from(atob(cleaned), char => char.charCodeAt(0)); } catch { return { ok: false, code: "INVALID_MEDIA", message: "فایل تصویری معتبر نیست." }; }
    if (bytes.byteLength === 0) return { ok: false, code: "INVALID_MEDIA", message: "فایل تصویری خالی است." };
    if (bytes.byteLength > MAX_MEDIA_BYTES) return { ok: false, code: "MEDIA_TOO_LARGE", message: "حجم تصویر بیشتر از ۸ مگابایت است." };
    mediaType = mediaType || "image/jpeg";
    mediaPath = `${input.ownerId}/instagram/${id}.${extensionFor(mediaType)}`;
    const upload = await svc.storage.from(SOCIAL_BUCKET).upload(mediaPath, bytes, { contentType: mediaType, upsert: true });
    if (upload.error) return { ok: false, code: "MEDIA_UPLOAD_FAILED", message: "ذخیرهٔ تصویر انجام نشد." };
  }

  const row = {
    id, owner_id: input.ownerId, account_id: input.account.id, platform: input.account.platform,
    action_type: input.actionType, status,
    title: input.title?.trim().slice(0, 200) || null,
    caption: input.caption ?? null,
    media_path: mediaPath, media_type: mediaType,
    target_ref: input.targetRef?.trim() || null,
    params: input.params ?? {},
    scheduled_at: scheduled ? scheduled.toISOString() : null,
    timezone: input.timezone ?? "Asia/Tehran",
    idempotency_key: input.idempotencyKey?.trim() || null,
    created_at: nowIso, updated_at: nowIso,
  };
  const { data, error } = await svc.from("instagram_actions").insert(row).select("*").single();
  if (error || !data) {
    if (/duplicate|unique/i.test(error?.message ?? "") && input.idempotencyKey) {
      const existing = await svc.from("instagram_actions").select("*").eq("owner_id", input.ownerId).eq("idempotency_key", input.idempotencyKey).maybeSingle();
      if (existing.data) return { ok: true, action: existing.data as ActionRow };
    }
    return { ok: false, code: "ACTION_SAVE_FAILED" };
  }
  return { ok: true, action: data as ActionRow };
}

export type UsageInput = {
  actionId: string | null; ownerId: string; platform?: SocialPlatform; kind: "text" | "image";
  provider?: string | null; model?: string | null; promptTokens?: number; completionTokens?: number;
  totalTokens?: number; images?: number; usageLogId?: string | null;
};

/** Stores real usage once per call both in the panel usage log and on the action's cost report. */
export async function recordActionUsage(svc: SupabaseClient, input: UsageInput): Promise<void> {
  const promptTokens = Math.max(0, Math.floor(Number(input.promptTokens) || 0));
  const completionTokens = Math.max(0, Math.floor(Number(input.completionTokens) || 0));
  const totalTokens = Math.max(0, Math.floor(Number(input.totalTokens) || promptTokens + completionTokens));
  const images = Math.max(0, Math.floor(Number(input.images) || 0));
  await svc.from("instagram_action_usage").insert({
    action_id: input.actionId, owner_id: input.ownerId, platform: input.platform ?? "instagram", kind: input.kind,
    provider: input.provider ?? null, model: input.model ?? null,
    prompt_tokens: promptTokens, completion_tokens: completionTokens, total_tokens: totalTokens, images,
    usage_log_id: input.usageLogId ?? null,
  });
  // Same usage log the rest of the panel already writes to (chat/image groups); Turso is optional.
  await logUsage({
    userId: input.ownerId, conversationId: input.actionId, category: input.kind === "image" ? "image" : "chat",
    providerName: input.provider ?? null, model: input.model ?? null,
    promptTokens, completionTokens, totalTokens, credits: 0, status: "ok",
  });
}

export type ActionImageGenerator = (input: { svc: SupabaseClient; ownerId: string; prompt: string }) => Promise<{ ok: true; bytes: Uint8Array; mimeType: string; extension: string; provider: string; model: string | null } | { ok: false; message: string }>;

/** Uses the panel's existing media pipeline (enabled member-visible providers) to draw one image. */
async function defaultActionImageGenerator(input: { svc: SupabaseClient; ownerId: string; prompt: string }): Promise<{ ok: true; bytes: Uint8Array; mimeType: string; extension: string; provider: string; model: string | null } | { ok: false; message: string }> {
  const { data: connections } = await input.svc.from("provider_connections")
    .select("id,provider_name,display_name,endpoint,default_model,enabled,member_visible,metadata")
    .eq("enabled", true).eq("member_visible", true).limit(100);
  const rows = ((connections ?? []) as Array<MediaConnection & { member_visible?: boolean }>).filter(row => row.member_visible === true);
  if (rows.length === 0) return { ok: false, message: "ارائه‌دهندهٔ ساخت عکس برای عضوها فعال نیست." };
  const { data: models } = await input.svc.from("ai_models")
    .select("provider_connection_id,catalog_key,category,enabled,availability_status,capabilities")
    .in("provider_connection_id", rows.map(row => row.id)).eq("enabled", true).limit(2_000);
  const chosen = pickMediaModels("image", (models ?? []) as MediaModelRow[]);
  const result = await generateMedia(input.svc, { kind: "image", prompt: input.prompt, spec: {}, connections: rows, models: chosen });
  if (!result.ok) return { ok: false, message: mediaErrorFa(result.attempts) || "ساخت عکس انجام نشد؛ دوباره تلاش کن." };
  const model = chosen[rows.find(row => String(row.display_name ?? row.provider_name) === result.provider)?.id ?? ""] ?? Object.values(chosen)[0] ?? null;
  return { ok: true, bytes: result.output.bytes, mimeType: result.output.mimeType, extension: result.output.extension, provider: result.provider, model };
}

/** Draws one image for a post/story and records the real image count on that action's cost report. */
export async function generateActionImage(
  svc: SupabaseClient,
  input: { ownerId: string; actionId: string; prompt: string; imageGenerator?: ActionImageGenerator },
): Promise<{ ok: true; mediaPath: string; mimeType: string; provider: string; model: string | null } | { ok: false; code: string; message: string }> {
  const prompt = input.prompt.trim();
  if (!prompt) return { ok: false, code: "PROMPT_REQUIRED", message: "برای ساخت عکس، توضیح تصویر لازم است." };
  const action = await loadActionForOwner(svc, input.ownerId, input.actionId);
  if (!action) return { ok: false, code: "ACTION_NOT_FOUND", message: "کار پیدا نشد." };
  if (action.action_type !== "post" && action.action_type !== "story") return { ok: false, code: "NOT_VISUAL_ACTION", message: "ساخت عکس فقط برای پست و استوری است." };
  if (action.status === "published" || action.status === "publishing") return { ok: false, code: "ACTION_LOCKED", message: "کار منتشرشده یا در حال انتشار تغییر نمی‌کند." };
  const generator = input.imageGenerator ?? defaultActionImageGenerator;
  const generated = await generator({ svc, ownerId: input.ownerId, prompt });
  if (!generated.ok) return { ok: false, code: "IMAGE_GENERATION_FAILED", message: generated.message };
  const path = `${input.ownerId}/instagram/${action.id}-${Date.now()}.${generated.extension}`;
  const upload = await svc.storage.from(SOCIAL_BUCKET).upload(path, generated.bytes, { contentType: generated.mimeType, upsert: true });
  if (upload.error) return { ok: false, code: "MEDIA_UPLOAD_FAILED", message: "عکس ساخته شد ولی ذخیره نشد." };
  const { error } = await svc.from("instagram_actions").update({ media_path: path, media_type: generated.mimeType, updated_at: new Date().toISOString() })
    .eq("id", action.id).eq("owner_id", input.ownerId);
  if (error) return { ok: false, code: "ACTION_SAVE_FAILED", message: "عکس ساخته شد ولی روی کار ذخیره نشد." };
  await recordActionUsage(svc, {
    actionId: action.id, ownerId: input.ownerId, platform: action.platform, kind: "image",
    provider: generated.provider, model: generated.model, images: 1,
  });
  return { ok: true, mediaPath: path, mimeType: generated.mimeType, provider: generated.provider, model: generated.model };
}

export type ActionCost = {
  actionId: string; title: string | null; actionType: string; status: string;
  promptTokens: number; completionTokens: number; textTokens: number; imageCount: number; imageCalls: number; totalTokens: number; calls: number;
};

export function aggregateCosts(actions: Array<{ id: string; title?: string | null; action_type?: string | null; status?: string | null; actionType?: string | null }>, usageRows: Array<Record<string, unknown>>): { actions: ActionCost[]; totals: { promptTokens: number; completionTokens: number; textTokens: number; imageCount: number; totalTokens: number; calls: number } } {
  const byAction = new Map<string, Array<Record<string, unknown>>>();
  for (const row of usageRows) {
    const key = String(row.action_id ?? "");
    if (!key) continue;
    const list = byAction.get(key) ?? [];
    list.push(row);
    byAction.set(key, list);
  }
  const actionsOut: ActionCost[] = actions.map(action => {
    const rows = byAction.get(action.id) ?? [];
    let promptTokens = 0; let completionTokens = 0; let textTokens = 0; let imageCount = 0; let imageCalls = 0;
    for (const row of rows) {
      const kind = String(row.kind ?? "text");
      if (kind === "image") {
        imageCount += Number(row.images ?? 0) || 0;
        imageCalls += 1;
      } else {
        promptTokens += Number(row.prompt_tokens ?? 0) || 0;
        completionTokens += Number(row.completion_tokens ?? 0) || 0;
        textTokens += Number(row.total_tokens ?? 0) || 0;
      }
    }
    return {
      actionId: action.id, title: action.title ?? null,
      actionType: String(action.action_type ?? action.actionType ?? ""), status: String(action.status ?? ""),
      promptTokens, completionTokens, textTokens, imageCount, imageCalls,
      totalTokens: textTokens, calls: rows.length,
    };
  });
  const totals = actionsOut.reduce((sum, row) => ({
    promptTokens: sum.promptTokens + row.promptTokens, completionTokens: sum.completionTokens + row.completionTokens,
    textTokens: sum.textTokens + row.textTokens, imageCount: sum.imageCount + row.imageCount,
    totalTokens: sum.totalTokens + row.totalTokens, calls: sum.calls + row.calls,
  }), { promptTokens: 0, completionTokens: 0, textTokens: 0, imageCount: 0, totalTokens: 0, calls: 0 });
  return { actions: actionsOut, totals };
}

export async function getActionCosts(svc: SupabaseClient, ownerId: string, actionId?: string): Promise<{ actions: ActionCost[]; totals: { promptTokens: number; completionTokens: number; textTokens: number; imageCount: number; totalTokens: number; calls: number } }> {
  let query = svc.from("instagram_actions").select("id,title,action_type,status,created_at").eq("owner_id", ownerId).order("created_at", { ascending: false }).limit(200);
  if (actionId) query = query.eq("id", actionId);
  const { data: actions, error } = await query;
  if (error || !actions) return aggregateCosts([], []);
  const ids = (actions as Array<{ id: string }>).map(row => row.id);
  let usageRows: Array<Record<string, unknown>> = [];
  if (ids.length > 0) {
    const usage = await svc.from("instagram_action_usage")
      .select("action_id,kind,prompt_tokens,completion_tokens,total_tokens,images").eq("owner_id", ownerId).in("action_id", ids).limit(2000);
    usageRows = (usage.data ?? []) as Array<Record<string, unknown>>;
  }
  return aggregateCosts(actions as Array<{ id: string; title?: string | null; action_type?: string | null; status?: string | null }>, usageRows);
}

export async function loadActionForOwner(svc: SupabaseClient, ownerId: string, actionId: string): Promise<ActionRow | null> {
  const { data, error } = await svc.from("instagram_actions").select("*").eq("id", actionId).eq("owner_id", ownerId).maybeSingle();
  if (error || !data) return null;
  return data as ActionRow;
}

/** Removes the stored file of one action and marks its upload row as deleted. */
export async function releaseActionMedia(svc: SupabaseClient, action: Pick<ActionRow, "id" | "media_path">): Promise<boolean> {
  const path = action.media_path;
  if (!path) return false;
  try {
    const removed = await svc.storage.from(SOCIAL_BUCKET).remove([path]);
    if (removed.error) return false;
  } catch { return false; }
  try {
    await svc.from("instagram_media_uploads")
      .update({ status: "deleted", updated_at: new Date().toISOString() })
      .eq("storage_path", path);
  } catch { /* the cleanup job retries the row */ }
  return true;
}

/** Atomically moves a non-published action to `publishing`; false means someone else has it. */
export async function claimActionForPublish(svc: SupabaseClient, action: ActionRow): Promise<ActionRow | null> {
  const allowed: SocialActionStatus[] = ["draft", "queued", "scheduled", "failed", "needs_review"];
  if (!allowed.includes(action.status) && action.status !== "publishing") return null;
  const now = new Date().toISOString();
  const { data, error } = await svc.from("instagram_actions").update({
    status: "publishing", started_at: now, updated_at: now,
    attempt_count: Math.max(0, Number(action.attempt_count) || 0) + 1, error: null,
  }).eq("id", action.id).eq("owner_id", action.owner_id).in("status", action.status === "publishing" ? ["publishing"] : [action.status]).select("*").maybeSingle();
  if (error || !data) return null;
  return data as ActionRow;
}

async function markSessionExpired(svc: SupabaseClient, action: ActionRow, message: string): Promise<void> {
  const now = new Date().toISOString();
  await svc.from("instagram_accounts").update({ status: "session_expired", last_error: message, last_checked_at: now, updated_at: now })
    .eq("id", action.account_id).eq("owner_id", action.owner_id);
}

async function finishAction(svc: SupabaseClient, action: ActionRow, patch: Record<string, unknown>): Promise<void> {
  await svc.from("instagram_actions").update({ ...patch, updated_at: new Date().toISOString() })
    .eq("id", action.id).eq("owner_id", action.owner_id);
}

export type ExecuteOptions = { gatewayFetch?: typeof fetch; now?: () => number };

/**
 * Executes one action that is already in `publishing`. A known API error is `failed`; a lost
 * response becomes `needs_review`, never a blind retry that could publish twice.
 */
export async function executeClaimedAction(svc: SupabaseClient, action: ActionRow, options: ExecuteOptions = {}): Promise<{ status: "published" | "failed" | "needs_review"; message?: string; result?: Record<string, unknown> }> {
  const gatewayFetch = options.gatewayFetch ?? fetch;
  const accountRead = await svc.from("instagram_accounts")
    .select("id,owner_id,platform,status,active,username")
    .eq("id", action.account_id).eq("owner_id", action.owner_id).maybeSingle();
  const account = accountRead.data as AccountRow | null;
  if (!account || !account.active || account.status === "disconnected") {
    await finishAction(svc, action, { status: "failed", error: "پیج فعال نیست؛ دوباره وصل کن." });
    return { status: "failed", message: "پیج فعال نیست؛ دوباره وصل کن." };
  }
  const credentials = await loadCredentials(svc, account);
  if (!credentials) {
    await markSessionExpired(svc, action, SESSION_EXPIRED_MESSAGE);
    await finishAction(svc, action, { status: "failed", error: SESSION_EXPIRED_MESSAGE });
    return { status: "failed", message: SESSION_EXPIRED_MESSAGE };
  }
  registerDefaultSocialGateways();
  const gateway = getSocialGateway(action.platform);
  if (!gateway) {
    await finishAction(svc, action, { status: "failed", error: "این پلتفرم پشتیبانی نمی‌شود." });
    return { status: "failed", message: "این پلتفرم پشتیبانی نمی‌شود." };
  }
  const params = (action.params ?? {}) as Record<string, unknown>;
  try {
    let result: Record<string, unknown>;
    if (action.action_type === "post" || action.action_type === "story") {
      if (!action.media_path) throw new SocialGatewayError("MEDIA_REQUIRED", MEDIA_REQUIRED_MESSAGE, 400);
      const download = await svc.storage.from(SOCIAL_BUCKET).download(action.media_path);
      if (download.error || !download.data) throw new SocialGatewayError("MEDIA_REQUIRED", MEDIA_REQUIRED_MESSAGE, 400);
      const bytes = new Uint8Array(await download.data.arrayBuffer());
      const mimeType = action.media_type || download.data.type || "image/jpeg";
      const media = { bytes, mimeType, idempotencyKey: action.idempotency_key ?? action.id };
      const published = action.action_type === "post"
        ? await gateway.publishPost({ credentials, caption: action.caption ?? "", media, fetchImpl: gatewayFetch })
        : await gateway.publishStory({ credentials, caption: action.caption ?? "", media, fetchImpl: gatewayFetch });
      result = { externalId: published.externalId ?? null, url: published.url ?? null };
    } else if (action.action_type === "profile_update") {
      const published = await gateway.updateProfile({
        credentials,
        biography: typeof params.biography === "string" ? params.biography : undefined,
        fullName: typeof params.full_name === "string" ? params.full_name : (typeof params.fullName === "string" ? params.fullName : undefined),
        fetchImpl: gatewayFetch,
      });
      result = { externalId: published.externalId ?? null };
    } else if (action.action_type === "comment") {
      if (!action.target_ref) throw new SocialGatewayError("REJECTED", "شناسهٔ پست برای کامنت لازم است.", 400);
      const published = await gateway.comment({ credentials, targetRef: action.target_ref, text: action.caption ?? "", fetchImpl: gatewayFetch });
      result = { externalId: published.externalId ?? null };
    } else if (action.action_type === "dm") {
      if (!action.target_ref) throw new SocialGatewayError("REJECTED", "شناسهٔ کاربر برای دایرکت لازم است.", 400);
      const published = await gateway.sendDm({ credentials, targetRef: action.target_ref, text: action.caption ?? "", fetchImpl: gatewayFetch });
      result = { externalId: published.externalId ?? null };
    } else if (action.action_type === "like") {
      if (!action.target_ref) throw new SocialGatewayError("REJECTED", "شناسهٔ پست برای لایک لازم است.", 400);
      const published = await gateway.like({ credentials, targetRef: action.target_ref, fetchImpl: gatewayFetch });
      result = { externalId: published.externalId ?? null };
    } else if (action.action_type === "follow") {
      if (!action.target_ref) throw new SocialGatewayError("REJECTED", "شناسهٔ کاربر برای فالو لازم است.", 400);
      const published = await gateway.follow({ credentials, targetRef: action.target_ref, fetchImpl: gatewayFetch });
      result = { externalId: published.externalId ?? null };
    } else {
      throw new SocialGatewayError("NOT_SUPPORTED", "این عملیات پشتیبانی نمی‌شود.", 400);
    }
    await finishAction(svc, action, { status: "published", published_at: new Date().toISOString(), result, error: null });
    // The uploaded file stays on the server only until publication; remove it right after publish.
    if (action.action_type === "post" || action.action_type === "story") {
      await releaseActionMedia(svc, action);
    }
    return { status: "published", result };
  } catch (error) {
    if (error instanceof SocialGatewayError) {
      if (error.code === "UNKNOWN_RESULT") {
        await finishAction(svc, action, { status: "needs_review", error: UNKNOWN_RESULT_MESSAGE });
        return { status: "needs_review", message: UNKNOWN_RESULT_MESSAGE };
      }
      if (error.code === "SESSION_EXPIRED") {
        await markSessionExpired(svc, action, SESSION_EXPIRED_MESSAGE);
        await finishAction(svc, action, { status: "failed", error: SESSION_EXPIRED_MESSAGE });
        return { status: "failed", message: SESSION_EXPIRED_MESSAGE };
      }
      await finishAction(svc, action, { status: "failed", error: error.message });
      return { status: "failed", message: error.message };
    }
    // Unexpected transport error after the request may have reached Instagram: do not retry blindly.
    await finishAction(svc, action, { status: "needs_review", error: UNKNOWN_RESULT_MESSAGE });
    return { status: "needs_review", message: UNKNOWN_RESULT_MESSAGE };
  }
}

export async function publishActionNow(svc: SupabaseClient, ownerId: string, actionId: string, options: ExecuteOptions = {}): Promise<{ ok: true; outcome: Awaited<ReturnType<typeof executeClaimedAction>> } | { ok: false; code: string; status: number; message?: string }> {
  const action = await loadActionForOwner(svc, ownerId, actionId);
  if (!action) return { ok: false, code: "ACTION_NOT_FOUND", status: 404 };
  if (action.status === "published") return { ok: false, code: "ALREADY_PUBLISHED", status: 409, message: "این کار قبلاً منتشر شده است." };
  const claimed = await claimActionForPublish(svc, action);
  if (!claimed) return { ok: false, code: "ACTION_BUSY", status: 409, message: "این کار در حال انتشار است." };
  const outcome = await executeClaimedAction(svc, claimed, options);
  return { ok: true, outcome };
}

/** Cron entry: atomically claims every due action and publishes it once. */
export async function runSocialScheduler(svc: SupabaseClient | null, options: ExecuteOptions = {}): Promise<{ claimed: number; published: number; failed: number; needsReview: number; error?: string }> {
  if (!svc) return { claimed: 0, published: 0, failed: 0, needsReview: 0 };
  const { data, error } = await svc.rpc("instagram_claim_due_actions", { p_limit: 10 });
  if (error) return { claimed: 0, published: 0, failed: 0, needsReview: 0, error: error.message };
  const actions = (Array.isArray(data) ? data : data ? [data] : []) as ActionRow[];
  let published = 0; let failed = 0; let needsReview = 0;
  for (const action of actions) {
    const outcome = await executeClaimedAction(svc, action, options);
    if (outcome.status === "published") published += 1;
    else if (outcome.status === "needs_review") needsReview += 1;
    else failed += 1;
  }
  return { claimed: actions.length, published, failed, needsReview };
}
