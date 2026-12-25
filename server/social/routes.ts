import type { Context, Hono } from "hono";
import type { AppEnv } from "../env";
import { ApiError, isUuid, readBody, requireAdmin, requireMember } from "../lib/api";
import { createServiceRoleClient } from "../supabase";
import { AssistantError, runSocialAssistant } from "./assistant";
import { entitlementState, loadSocialEntitlement, SUBSCRIPTION_REQUIRED_MESSAGE } from "./entitlement";
import { getSocialGateway, registerSocialGateway } from "./gatewayRegistry";
import { instagramGateway } from "./instagramGateway";
import {
  aggregateCosts, connectAccount, createActionRecord, disconnectAccount, generateActionImage,
  getActionCosts, getActiveAccount, loadActionForOwner, normalizeConnectInput, pendingLoginAad, publicAccount,
  publishActionNow, readConsent, registerDefaultSocialGateways, releaseActionMedia, saveConsent, SOCIAL_BUCKET,
  WARNING_TEXT_FA, WARNING_VERSION, type AccountRow, type ActionRow,
} from "./service";
import { loadMediaQuota, MAX_UPLOAD_BYTES, MEDIA_ERRORS, MEDIA_WARNING_FA, scheduleUploadedAction, storeUploadedMedia } from "./mediaUploads";
import { loadAutoPublish, saveAutoPublish } from "./settings";
import { buildAccountStatus } from "./status";
import { parseTehranSchedule } from "./time";
import { SESSION_EXPIRED_MESSAGE, SOCIAL_ACTION_TYPES, SocialGatewayError, type SocialPlatform } from "./types";
import { encryptSecret, decryptSecret } from "../providerSecrets";

let bootstrapped = false;
function bootstrap(): void {
  if (bootstrapped) return;
  registerDefaultSocialGateways();
  registerSocialGateway(instagramGateway);
  bootstrapped = true;
}

type MemberCtx = { ownerId: string; svc: ReturnType<typeof createServiceRoleClient> & object };

async function memberContext(c: Context<AppEnv>): Promise<MemberCtx> {
  const session = await requireMember(c);
  const svc = createServiceRoleClient();
  if (!svc) throw new ApiError(503, "SERVER_NOT_CONFIGURED");
  return { ownerId: session.user.id, svc };
}

async function requireAccess(c: Context<AppEnv>): Promise<MemberCtx & { entitlement: Awaited<ReturnType<typeof loadSocialEntitlement>> }> {
  const ctx = await memberContext(c);
  const entitlement = await loadSocialEntitlement(ctx.svc, ctx.ownerId);
  if (!entitlement.allowed) {
    throw new ApiError(entitlement.reason === "TOKEN_LIMIT_REACHED" ? 402 : 403, entitlement.reason, {}, { message: entitlement.message ?? SUBSCRIPTION_REQUIRED_MESSAGE });
  }
  return { ...ctx, entitlement };
}

function publicAction(row: ActionRow) {
  return {
    id: row.id, platform: row.platform, accountId: row.account_id, actionType: row.action_type, status: row.status,
    title: row.title ?? null, caption: row.caption ?? null, mediaPath: row.media_path ?? null, mediaType: row.media_type ?? null,
    targetRef: row.target_ref ?? null, params: row.params ?? {}, result: row.result ?? null,
    scheduledAt: row.scheduled_at ?? null, timezone: row.timezone ?? "Asia/Tehran", publishedAt: row.published_at ?? null,
    error: row.error ?? null, createdAt: row.created_at ?? null, updatedAt: row.updated_at ?? null,
  };
}

const loginFailed = (message: string) => new ApiError(400, "LOGIN_FAILED", {}, { message });
const sessionExpired = () => new ApiError(401, "SESSION_EXPIRED", {}, { message: SESSION_EXPIRED_MESSAGE });

export function registerSocialRoutes(app: Hono<AppEnv>): void {
  bootstrap();

  // ---- Visible to every signed-in member so the free plan can show the lock message ----------------
  app.get("/api/instagram/status", async c => {
    const { ownerId, svc } = await memberContext(c);
    const [entitlement, consent, account, autoPublish, media] = await Promise.all([
      loadSocialEntitlement(svc, ownerId),
      readConsent(svc, ownerId),
      getActiveAccount(svc, ownerId),
      loadAutoPublish(svc, ownerId),
      loadMediaQuota(svc, ownerId),
    ]);
    return c.json({
      platform: "instagram",
      entitlement: {
        allowed: entitlement.allowed, subscribed: entitlement.subscribed, reason: entitlement.reason,
        message: entitlement.message, planCode: entitlement.planCode, status: entitlement.status,
        tokenLimit: entitlement.tokenLimit, tokensUsed: entitlement.tokensUsed, remaining: entitlement.remaining, expiresAt: entitlement.expiresAt,
      },
      consent: { ...consent, warningVersion: WARNING_VERSION, warningText: WARNING_TEXT_FA },
      account: publicAccount(account),
      assistant: { autoPublish },
      media: { ...media, warningText: MEDIA_WARNING_FA, maxBytes: MAX_UPLOAD_BYTES },
    });
  });

  app.post("/api/instagram/settings", async c => {
    const { ownerId, svc } = await requireAccess(c);
    const body = await readBody(c);
    if (typeof body?.autoPublish !== "boolean") throw new ApiError(400, "INVALID_SETTING", {}, { message: "مقدار تنظیم درست نیست." });
    const saved = await saveAutoPublish(svc, ownerId, body.autoPublish);
    if (!saved.ok) throw new ApiError(saved.code === "SETTINGS_MIGRATION_REQUIRED" ? 503 : 502, saved.code, {}, { message: saved.message });
    return c.json({ autoPublish: saved.autoPublish });
  });

  // ---- Upload a photo/video and schedule it on the server (zero model tokens) -----------------------
  app.post("/api/instagram/uploads", async c => {
    const { ownerId, svc } = await requireAccess(c);
    const declared = Number(c.req.header("content-length") ?? 0);
    if (Number.isFinite(declared) && declared > MAX_UPLOAD_BYTES) {
      throw new ApiError(413, "MEDIA_TOO_LARGE", {}, { message: MEDIA_ERRORS.TOO_LARGE });
    }
    const mimeType = (c.req.header("content-type") ?? "").split(";")[0].trim().toLowerCase();
    let bytes: Uint8Array;
    try { bytes = new Uint8Array(await c.req.arrayBuffer()); }
    catch { throw new ApiError(400, "MEDIA_EMPTY", {}, { message: MEDIA_ERRORS.EMPTY }); }
    const rawName = c.req.header("x-file-name") ?? "";
    let fileName = rawName;
    try { fileName = decodeURIComponent(rawName); } catch { fileName = rawName; }
    const saved = await storeUploadedMedia(svc, { ownerId, bytes, mimeType, fileName });
    if (!saved.ok) throw new ApiError(saved.status, saved.code, {}, { message: saved.message });
    return c.json({
      upload: {
        id: saved.upload.id, mimeType: saved.upload.mime_type, sizeBytes: Number(saved.upload.size_bytes),
        expiresAt: saved.upload.expires_at ?? null, quota: saved.quota,
      },
      terms: "آپلود و زمان‌بندی صفر توکن است؛ فایل بعد از انتشار خودکار پاک می‌شود.",
    }, 201);
  });

  app.post("/api/instagram/schedule", async c => {
    const { ownerId, svc } = await requireAccess(c);
    const account = await getActiveAccount(svc, ownerId);
    if (!account) throw new ApiError(409, "NO_ACCOUNT_CONNECTED", {}, { message: "اول پیج اینستاگرام را وصل کن." });
    const body = await readBody(c);
    const uploadId = typeof body?.uploadId === "string" && isUuid(body.uploadId) ? body.uploadId : "";
    if (!uploadId) throw new ApiError(400, "UPLOAD_REQUIRED", {}, { message: MEDIA_ERRORS.NOT_FOUND });
    const result = await scheduleUploadedAction(svc, {
      ownerId, account, uploadId,
      destination: typeof body?.destination === "string" ? body.destination : "feed",
      title: typeof body?.title === "string" ? body.title : null,
      caption: typeof body?.caption === "string" ? body.caption : null,
      scheduledAt: typeof body?.scheduledAt === "string" ? body.scheduledAt : null,
    });
    if (!result.ok) throw new ApiError(result.status, result.code, {}, { message: result.message });
    return c.json({ action: publicAction(result.action), tokensUsed: 0 }, 201);
  });

  app.post("/api/instagram/consent", async c => {
    const { ownerId, svc } = await memberContext(c);
    const body = await readBody(c);
    if (body?.accepted !== true) throw new ApiError(400, "CONSENT_REQUIRED", {}, { message: "پذیرش هشدار اجباری است." });
    const version = typeof body.warningVersion === "string" && body.warningVersion.trim() ? body.warningVersion.trim().slice(0, 80) : WARNING_VERSION;
    try {
      const consent = await saveConsent(svc, ownerId, "instagram", version);
      return c.json({ consent, warningText: WARNING_TEXT_FA });
    } catch {
      throw new ApiError(502, "CONSENT_SAVE_FAILED");
    }
  });

  // ---- Connection (unofficial sessionid/cookie or web login) ---------------------------------------
  app.post("/api/instagram/connect", async c => {
    const { ownerId, svc } = await requireAccess(c);
    const consent = await readConsent(svc, ownerId);
    if (!consent.accepted) throw new ApiError(400, "CONSENT_REQUIRED", {}, { message: "اول هشدار غیررسمی را تأیید کن." });
    const body = await readBody(c);
    const normalized = normalizeConnectInput(body ?? {});
    if (!normalized) throw new ApiError(400, "SESSION_REQUIRED", {}, { message: "sessionid یا کوکی معتبر وارد کن." });
    const gateway = getSocialGateway("instagram");
    if (!gateway) throw new ApiError(503, "PLATFORM_NOT_CONFIGURED");
    let profile;
    try {
      profile = await gateway.verifySession(normalized.credentials);
    } catch (error) {
      if (error instanceof SocialGatewayError) {
        if (error.code === "SESSION_EXPIRED") throw sessionExpired();
        throw new ApiError(error.status >= 400 && error.status < 600 ? error.status : 502, "SESSION_CHECK_FAILED", {}, { message: error.message });
      }
      throw sessionExpired();
    }
    if (!profile.username && !profile.externalId) throw sessionExpired();
    const credentials = {
      ...normalized.credentials,
      ...(profile.csrfToken ? { csrfToken: profile.csrfToken } : {}),
      ...(profile.cookies ? { cookies: profile.cookies } : {}),
    };
    const saved = await connectAccount(svc, { ownerId, platform: "instagram", profile, credentials, kind: normalized.kind });
    if (!saved.ok) {
      if (saved.code === "ACCOUNT_ALREADY_CONNECTED") throw new ApiError(409, saved.code, {}, { message: "یک پیج فعال داری؛ برای تعویض، اول پیج فعلی را قطع کن." });
      if (saved.code === "ENCRYPTION_NOT_CONFIGURED") throw new ApiError(503, saved.code, {}, { message: "کلید رمزنگاری سرور تنظیم نشده است." });
      throw new ApiError(502, saved.code);
    }
    return c.json({ account: publicAccount(saved.account) }, 201);
  });

  app.post("/api/instagram/login/start", async c => {
    const { ownerId, svc } = await requireAccess(c);
    const consent = await readConsent(svc, ownerId);
    if (!consent.accepted) throw new ApiError(400, "CONSENT_REQUIRED", {}, { message: "اول هشدار غیررسمی را تأیید کن." });
    const body = await readBody(c);
    const username = typeof body?.username === "string" ? body.username.trim().slice(0, 120) : "";
    const password = typeof body?.password === "string" ? body.password : "";
    if (!username || !password) throw new ApiError(400, "CREDENTIALS_REQUIRED", {}, { message: "نام کاربری و رمز لازم است." });
    const gateway = getSocialGateway("instagram");
    if (!gateway?.loginWeb) throw new ApiError(503, "WEB_LOGIN_NOT_SUPPORTED");
    const result = await gateway.loginWeb(username, password);
    if (result.status === "failed") throw loginFailed(result.message);
    if (result.status === "challenge") {
      const pendingId = crypto.randomUUID();
      const cipher = await encryptSecret(result.pendingState, pendingLoginAad(pendingId, ownerId));
      if (!cipher) throw new ApiError(503, "ENCRYPTION_NOT_CONFIGURED");
      const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString();
      const { error } = await svc.from("instagram_pending_logins").insert({
        id: pendingId, owner_id: ownerId, platform: "instagram", username,
        challenge_url: result.challengeUrl.slice(0, 500), pending_cipher: cipher,
        status: "pending", expires_at: expiresAt,
      });
      if (error) throw new ApiError(502, "LOGIN_CHALLENGE_SAVE_FAILED");
      return c.json({ status: "challenge", pendingId, message: "کد تأیید دومرحله‌ای را وارد کن." });
    }
    let profile;
    try { profile = await gateway.verifySession(result.credentials); }
    catch { throw sessionExpired(); }
    if (!profile.username && !profile.externalId) throw sessionExpired();
    const saved = await connectAccount(svc, {
      ownerId, platform: "instagram", profile: { ...profile, ...(profile.csrfToken ? {} : {}) },
      credentials: { ...result.credentials, ...(profile.csrfToken ? { csrfToken: profile.csrfToken } : {}), ...(profile.cookies ? { cookies: profile.cookies } : {}) },
      kind: "web_login",
    });
    if (!saved.ok) {
      if (saved.code === "ACCOUNT_ALREADY_CONNECTED") throw new ApiError(409, saved.code, {}, { message: "یک پیج فعال داری؛ برای تعویض، اول پیج فعلی را قطع کن." });
      if (saved.code === "ENCRYPTION_NOT_CONFIGURED") throw new ApiError(503, saved.code);
      throw new ApiError(502, saved.code);
    }
    return c.json({ status: "connected", account: publicAccount(saved.account) }, 201);
  });

  app.post("/api/instagram/login/challenge", async c => {
    const { ownerId, svc } = await requireAccess(c);
    const consent = await readConsent(svc, ownerId);
    if (!consent.accepted) throw new ApiError(400, "CONSENT_REQUIRED");
    const body = await readBody(c);
    const pendingId = typeof body?.pendingId === "string" && isUuid(body.pendingId) ? body.pendingId : "";
    const code = typeof body?.code === "string" ? body.code.trim().slice(0, 20) : "";
    if (!pendingId || !code) throw new ApiError(400, "CHALLENGE_REQUIRED", {}, { message: "شناسه و کد تأیید لازم است." });
    const { data } = await svc.from("instagram_pending_logins")
      .select("id,owner_id,pending_cipher,status,expires_at").eq("id", pendingId).eq("owner_id", ownerId).maybeSingle();
    const pending = data as { pending_cipher?: string; status?: string; expires_at?: string } | null;
    if (!pending || pending.status !== "pending" || !pending.expires_at || new Date(pending.expires_at).getTime() <= Date.now()) {
      throw new ApiError(400, "CHALLENGE_EXPIRED", {}, { message: "زمان تأیید ورود گذشته است؛ دوباره تلاش کن." });
    }
    const state = pending.pending_cipher ? await decryptSecret(pending.pending_cipher, pendingLoginAad(pendingId, ownerId)) : null;
    if (!state) throw new ApiError(400, "CHALLENGE_EXPIRED", {}, { message: "وضعیت ورود معتبر نیست؛ دوباره تلاش کن." });
    const gateway = getSocialGateway("instagram");
    if (!gateway?.resolveChallenge) throw new ApiError(503, "WEB_LOGIN_NOT_SUPPORTED");
    const result = await gateway.resolveChallenge(state, code);
    if (result.status === "failed") throw loginFailed(result.message);
    if (result.status === "challenge") throw loginFailed("تأیید همچنان لازم است؛ کد جدید را وارد کن.");
    let profile;
    try { profile = await gateway.verifySession(result.credentials); }
    catch { throw sessionExpired(); }
    if (!profile.username && !profile.externalId) throw sessionExpired();
    const saved = await connectAccount(svc, {
      ownerId, platform: "instagram", profile,
      credentials: { ...result.credentials, ...(profile.csrfToken ? { csrfToken: profile.csrfToken } : {}), ...(profile.cookies ? { cookies: profile.cookies } : {}) },
      kind: "web_login",
    });
    if (!saved.ok) {
      if (saved.code === "ACCOUNT_ALREADY_CONNECTED") throw new ApiError(409, saved.code, {}, { message: "یک پیج فعال داری؛ برای تعویض، اول پیج فعلی را قطع کن." });
      throw new ApiError(502, saved.code);
    }
    await svc.from("instagram_pending_logins").update({ status: "consumed" }).eq("id", pendingId).eq("owner_id", ownerId);
    return c.json({ status: "connected", account: publicAccount(saved.account) }, 201);
  });

  app.post("/api/instagram/disconnect", async c => {
    const { ownerId, svc } = await memberContext(c);
    const done = await disconnectAccount(svc, ownerId);
    if (!done) throw new ApiError(404, "NO_ACCOUNT_CONNECTED", {}, { message: "پیج فعالی وجود ندارد." });
    return c.json({ ok: true });
  });

  app.get("/api/instagram/account", async c => {
    const { ownerId, svc } = await requireAccess(c);
    const account = await getActiveAccount(svc, ownerId);
    if (!account) return c.json({ account: null });
    return c.json({ account: publicAccount(account) });
  });

  // ---- Actions: post, story, profile, comment, dm, like, follow ------------------------------------
  app.get("/api/instagram/actions", async c => {
    const { ownerId, svc } = await requireAccess(c);
    const status = c.req.query("status");
    let query = svc.from("instagram_actions").select("*").eq("owner_id", ownerId).order("created_at", { ascending: false }).limit(100);
    if (status) query = query.eq("status", status);
    const { data, error } = await query;
    if (error) throw new ApiError(502, "ACTIONS_READ_FAILED");
    const actions = (data ?? []) as ActionRow[];
    const costs = await getActionCosts(svc, ownerId);
    const byId = new Map(costs.actions.map(cost => [cost.actionId, cost]));
    return c.json({ actions: actions.map(row => ({ ...publicAction(row), cost: byId.get(row.id) ?? null })) });
  });

  app.post("/api/instagram/actions", async c => {
    const { ownerId, svc } = await requireAccess(c);
    const account = await getActiveAccount(svc, ownerId);
    if (!account) throw new ApiError(409, "NO_ACCOUNT_CONNECTED", {}, { message: "اول پیج اینستاگرام را وصل کن." });
    const body = await readBody(c);
    const actionType = typeof body?.actionType === "string" ? body.actionType : (typeof body?.action_type === "string" ? body.action_type : "");
    if (!(SOCIAL_ACTION_TYPES as readonly string[]).includes(actionType)) throw new ApiError(400, "INVALID_ACTION_TYPE");
    const mediaBase64 = typeof body?.mediaBase64 === "string" ? body.mediaBase64 : null;
    const mediaPath = typeof body?.mediaPath === "string" && body.mediaPath.trim() ? body.mediaPath.trim().slice(0, 500) : null;
    if ((actionType === "post" || actionType === "story") && !mediaBase64 && !mediaPath) {
      throw new ApiError(400, "MEDIA_REQUIRED", {}, { message: "برای پست یا استوری، فایل تصویر لازم است." });
    }
    const targetRef = typeof body?.targetRef === "string" ? body.targetRef.trim() : (typeof body?.target_ref === "string" ? body.target_ref.trim() : "");
    if (["comment", "dm", "like", "follow"].includes(actionType) && !targetRef) throw new ApiError(400, "TARGET_REQUIRED");
    const caption = typeof body?.caption === "string" ? body.caption : "";
    if (["comment", "dm"].includes(actionType) && !caption.trim()) throw new ApiError(400, "TEXT_REQUIRED");
    const created = await createActionRecord(svc, {
      ownerId, account,
      actionType: actionType as ActionRow["action_type"],
      title: typeof body?.title === "string" ? body.title : null,
      caption,
      mediaPath,
      mediaType: typeof body?.mediaType === "string" ? body.mediaType : null,
      mediaBase64,
      targetRef: targetRef || null,
      params: body?.params && typeof body.params === "object" ? body.params as Record<string, unknown> : {},
      scheduledAt: typeof body?.scheduledAt === "string" ? body.scheduledAt : null,
      idempotencyKey: typeof body?.idempotencyKey === "string" ? body.idempotencyKey : null,
    });
    if (!created.ok) throw new ApiError(created.code.includes("MEDIA") ? 400 : 422, created.code, {}, { message: created.message });
    return c.json({ action: publicAction(created.action) }, 201);
  });

  app.post("/api/instagram/actions/:id/publish", async c => {
    const { ownerId, svc } = await requireAccess(c);
    const id = c.req.param("id");
    if (!isUuid(id)) throw new ApiError(400, "INVALID_ACTION");
    const result = await publishActionNow(svc, ownerId, id);
    if (!result.ok) throw new ApiError(result.status, result.code, {}, { message: result.message });
    return c.json({ outcome: result.outcome });
  });

  app.post("/api/instagram/actions/:id/image", async c => {
    const { ownerId, svc } = await requireAccess(c);
    const id = c.req.param("id");
    if (!isUuid(id)) throw new ApiError(400, "INVALID_ACTION");
    const body = await readBody(c);
    const result = await generateActionImage(svc, { ownerId, actionId: id, prompt: String(body?.prompt ?? "") });
    if (!result.ok) {
      const status = result.code === "ACTION_NOT_FOUND" ? 404 : result.code === "ACTION_LOCKED" ? 409 : result.code === "PROMPT_REQUIRED" || result.code === "NOT_VISUAL_ACTION" ? 400 : 502;
      throw new ApiError(status, result.code, {}, { message: result.message });
    }
    return c.json({ image: result }, 201);
  });

  app.post("/api/instagram/actions/:id/schedule", async c => {
    const { ownerId, svc } = await requireAccess(c);
    const id = c.req.param("id");
    if (!isUuid(id)) throw new ApiError(400, "INVALID_ACTION");
    const body = await readBody(c);
    const when = parseTehranSchedule(body?.scheduledAt);
    if (!when) throw new ApiError(400, "INVALID_SCHEDULE", {}, { message: "زمان معتبر نیست؛ مثال: 2026-12-25T20:30 به وقت تهران." });
    const action = await loadActionForOwner(svc, ownerId, id);
    if (!action) throw new ApiError(404, "ACTION_NOT_FOUND");
    if (action.status === "published") throw new ApiError(409, "ALREADY_PUBLISHED", {}, { message: "این کار قبلاً منتشر شده است." });
    const patch = { status: when.getTime() <= Date.now() ? "queued" : "scheduled", scheduled_at: when.toISOString(), error: null, updated_at: new Date().toISOString() };
    const { data, error } = await svc.from("instagram_actions").update(patch).eq("id", id).eq("owner_id", ownerId).select("*").maybeSingle();
    if (error || !data) throw new ApiError(502, "SCHEDULE_SAVE_FAILED");
    return c.json({ action: publicAction(data as ActionRow) });
  });

  app.delete("/api/instagram/actions/:id", async c => {
    const { ownerId, svc } = await requireAccess(c);
    const id = c.req.param("id");
    if (!isUuid(id)) throw new ApiError(400, "INVALID_ACTION");
    const action = await loadActionForOwner(svc, ownerId, id);
    if (!action) throw new ApiError(404, "ACTION_NOT_FOUND");
    if (!["draft", "queued", "scheduled", "failed", "needs_review"].includes(action.status)) {
      throw new ApiError(409, "ACTION_LOCKED", {}, { message: "کار منتشرشده یا در حال انتشار حذف نمی‌شود." });
    }
    await svc.from("instagram_actions").delete().eq("id", id).eq("owner_id", ownerId);
    // A cancelled draft must not leave its file on the server.
    await releaseActionMedia(svc, action);
    return c.body(null, 204);
  });

  app.get("/api/instagram/cost", async c => {
    const { ownerId, svc } = await requireAccess(c);
    const actionId = c.req.query("actionId");
    if (actionId && !isUuid(actionId)) throw new ApiError(400, "INVALID_ACTION");
    const report = await getActionCosts(svc, ownerId, actionId);
    return c.json({ ...report, pricingNote: "قیمت‌گذاری بعداً توسط مالک انجام می‌شود؛ این گزارش مصرف واقعی توکن متن و تعداد عکس است." });
  });

  // ---- Assistant with continuous memory and tools on the first model only -------------------------
  app.post("/api/instagram/assistant", async c => {
    const { ownerId, svc } = await requireAccess(c);
    // No connected page is allowed here: the model still answers, calls read_page_status, and any
    // action tool returns the safe message "اول پیج را وصل کن".
    const account = await getActiveAccount(svc, ownerId);
    const body = await readBody(c);
    try {
      const result = await runSocialAssistant({ svc, ownerId, account, message: String(body?.message ?? "") });
      return c.json(result);
    } catch (error) {
      if (error instanceof AssistantError) throw new ApiError(error.status, error.code, {}, { message: error.message });
      throw error;
    }
  });

  app.get("/api/instagram/assistant/messages", async c => {
    const { ownerId, svc } = await requireAccess(c);
    const account = await getActiveAccount(svc, ownerId);
    let messagesQuery = svc.from("instagram_assistant_messages")
      .select("id,role,content,tool_name,action_id,model,prompt_tokens,completion_tokens,total_tokens,created_at")
      .eq("owner_id", ownerId);
    messagesQuery = account ? messagesQuery.eq("account_id", account.id) : messagesQuery.is("account_id", null);
    const { data, error } = await messagesQuery.order("created_at", { ascending: true }).limit(100);
    if (error) throw new ApiError(502, "MESSAGES_READ_FAILED");
    const rows = (data ?? []) as Array<Record<string, unknown>>;
    const actionIds = [...new Set(rows.map(row => (typeof row.action_id === "string" ? row.action_id : "")).filter(Boolean))];
    const actionById = new Map<string, Record<string, unknown>>();
    if (actionIds.length > 0) {
      const { data: actionRows } = await svc.from("instagram_actions")
        .select("id,action_type,status,title,caption,scheduled_at,published_at,error,result")
        .eq("owner_id", ownerId).in("id", actionIds);
      for (const action of (actionRows ?? []) as Array<Record<string, unknown>>) actionById.set(String(action.id), action);
    }
    const messages = rows.map(row => {
      const actionId = typeof row.action_id === "string" ? row.action_id : null;
      const action = actionId ? actionById.get(actionId) : null;
      return {
        id: row.id, role: row.role, content: row.content, toolName: row.tool_name ?? null, actionId,
        model: row.model ?? null, promptTokens: Number(row.prompt_tokens ?? 0), completionTokens: Number(row.completion_tokens ?? 0),
        totalTokens: Number(row.total_tokens ?? 0), createdAt: row.created_at,
        action: action ? {
          id: String(action.id), actionType: String(action.action_type ?? ""), status: String(action.status ?? ""),
          title: action.title ?? null, caption: action.caption ?? null,
          scheduledAt: action.scheduled_at ?? null, publishedAt: action.published_at ?? null,
          error: action.error ?? null, url: (action.result as { url?: unknown } | null)?.url ?? null,
        } : null,
      };
    });
    return c.json({ messages });
  });

  // ---- Limited admin view: session metadata and errors only, never ciphertext ---------------------
  app.get("/api/instagram/admin/overview", async c => {
    await requireAdmin(c);
    const svc = createServiceRoleClient();
    if (!svc) throw new ApiError(503, "SERVER_NOT_CONFIGURED");
    const [accounts, sessions, pending, entitlements, actions, usage] = await Promise.all([
      svc.from("instagram_accounts").select("id,owner_id,platform,username,display_name,status,active,connected_at,last_checked_at,last_error").order("connected_at", { ascending: false }).limit(200),
      // Explicit safe columns: encrypted secret columns are never selected here.
      svc.from("instagram_sessions").select("account_id,owner_id,platform,secret_kind,user_agent,created_at,updated_at").limit(200),
      svc.from("instagram_pending_logins").select("id,owner_id,platform,username,status,expires_at,created_at").limit(100),
      svc.from("instagram_entitlements").select("owner_id,plan_code,status,token_limit,tokens_used,media_quota_mb,starts_at,expires_at,updated_at").limit(500),
      svc.from("instagram_actions").select("id,owner_id,account_id,platform,action_type,status,title,error,scheduled_at,published_at,created_at").order("created_at", { ascending: false }).limit(200),
      svc.from("instagram_action_usage").select("action_id,owner_id,kind,prompt_tokens,completion_tokens,total_tokens,images").limit(2000),
    ]);
    const actionRows = (actions.data ?? []) as Array<{ id: string; title?: string | null; action_type?: string | null; status?: string | null }>;
    const costs = aggregateCosts(actionRows, (usage.data ?? []) as Array<Record<string, unknown>>);
    const costById = new Map(costs.actions.map(cost => [cost.actionId, cost]));
    return c.json({
      accounts: accounts.data ?? [],
      sessions: (sessions.data ?? []).map(row => ({ ...row, hasEncryptedSecret: true })),
      pendingLogins: pending.data ?? [],
      entitlements: entitlements.data ?? [],
      actions: ((actions.data ?? []) as Array<Record<string, unknown>>).map(row => ({ ...row, cost: costById.get(String(row.id)) ?? null })),
      sessionPrivacy: "فقط نوع سشن و زمان دیده می‌شود؛ sessionid/کوکی رمزگذاری‌شده هرگز برگردانده نمی‌شود.",
    });
  });

  app.post("/api/instagram/admin/entitlements", async c => {
    const auth = await requireAdmin(c);
    const svc = createServiceRoleClient();
    if (!svc) throw new ApiError(503, "SERVER_NOT_CONFIGURED");
    const body = await readBody(c);
    const ownerId = typeof body?.ownerId === "string" && isUuid(body.ownerId) ? body.ownerId : "";
    if (!ownerId) throw new ApiError(400, "INVALID_OWNER");
    const status = ["active", "inactive", "expired"].includes(body?.status) ? body.status as "active" | "inactive" | "expired" : "active";
    const tokenLimit = Number(body?.tokenLimit);
    if (!Number.isSafeInteger(tokenLimit) || tokenLimit < 0) throw new ApiError(400, "INVALID_TOKEN_LIMIT");
    const planCode = typeof body?.planCode === "string" && body.planCode.trim() ? body.planCode.trim().slice(0, 80) : "instagram_subscription";
    // Buying more volume is an entitlement change: an admin raises media_quota_mb for that member.
    const mediaQuotaMb = body?.mediaQuotaMb === undefined || body?.mediaQuotaMb === null || body?.mediaQuotaMb === ""
      ? null : Number(body.mediaQuotaMb);
    if (mediaQuotaMb !== null && (!Number.isSafeInteger(mediaQuotaMb) || mediaQuotaMb < 0)) {
      throw new ApiError(400, "INVALID_MEDIA_QUOTA", {}, { message: "سقف حجم باید عدد صحیح صفر یا بیشتر باشد." });
    }
    let expiresAt: string | null = null;
    if (body?.expiresAt) {
      const parsed = new Date(String(body.expiresAt));
      if (Number.isNaN(parsed.getTime())) throw new ApiError(400, "INVALID_EXPIRY");
      expiresAt = parsed.toISOString();
    }
    const now = new Date().toISOString();
    const { data, error } = await svc.from("instagram_entitlements").upsert({
      owner_id: ownerId, plan_code: planCode, status, token_limit: tokenLimit,
      ...(mediaQuotaMb !== null ? { media_quota_mb: mediaQuotaMb } : {}),
      expires_at: expiresAt, activated_by: auth.user.id, updated_at: now,
    }, { onConflict: "owner_id" }).select("owner_id,plan_code,status,token_limit,tokens_used,media_quota_mb,expires_at,updated_at").single();
    if (error || !data) throw new ApiError(502, "ENTITLEMENT_SAVE_FAILED");
    await auth.client.from("audit_logs").insert({
      actor_id: auth.user.id, action: "admin.instagram.entitlement.update",
      metadata: { owner_id: ownerId, plan_code: planCode, status, token_limit: tokenLimit, media_quota_mb: mediaQuotaMb, expires_at: expiresAt },
    }).then(() => undefined, () => undefined);
    const row = data as { plan_code?: string; status?: string; token_limit?: number; tokens_used?: number; media_quota_mb?: number; expires_at?: string | null };
    return c.json({ entitlement: { ownerId, mediaQuotaMb: row.media_quota_mb ?? null, ...entitlementState({ plan_code: row.plan_code, status: row.status, token_limit: row.token_limit, tokens_used: row.tokens_used, expires_at: row.expires_at }) } });
  });

  // The admin can also inspect one page's status summary (still no secrets).
  app.get("/api/instagram/admin/status/:ownerId", async c => {
    await requireAdmin(c);
    const svc = createServiceRoleClient();
    if (!svc) throw new ApiError(503, "SERVER_NOT_CONFIGURED");
    const ownerId = c.req.param("ownerId");
    if (!isUuid(ownerId)) throw new ApiError(400, "INVALID_OWNER");
    const account = await getActiveAccount(svc, ownerId);
    if (!account) return c.json({ status: null });
    const summary = await buildAccountStatus(svc, ownerId, account);
    return c.json({ status: summary });
  });
}

// Exported only for tests that check route redaction contracts without a live database.
export const SOCIAL_ADMIN_SESSION_COLUMNS = "account_id,owner_id,platform,secret_kind,user_agent,created_at,updated_at";
export { SOCIAL_BUCKET };
