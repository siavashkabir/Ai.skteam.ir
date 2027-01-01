import type { Hono } from "hono";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { AppEnv } from "../env";
import { env } from "../env";
import { allow, isUuid, readBody, requireUser } from "../lib/api";
import { estimateMediaCredits, isMediaKind } from "./cost";
import { generateMedia, mediaErrorFa, type MediaConnection, type MediaKind } from "./mediaProviders";
import { pickMediaModels, type MediaModelRow } from "./mediaModels";
import { MEMBER_MEDIA_FAILED_FA, MediaReadinessQueryError, mediaReadiness, memberMediaJob, memberOutputMetadata, memberReadiness, parseMediaReadyKind } from "./mediaReadiness";
import { runMediaJob } from "./mediaRunner";
import { checkMediaHealth, readMediaHealthCache, summarizeMediaHealth, writeMediaHealthCache } from "./mediaHealth";
import { requireAdmin } from "../lib/api";
import {
  approveMediaOrder, createMediaOrder, isPaidMediaKind, listAllMediaOrders, listMemberMediaOrders,
  mediaOrderQuote, rejectMediaOrder, toPublicMediaOrder,
} from "./mediaOrders";
import { consumeGuestCredit, guestIdentity } from "../guest";
import { isImageEditRequest } from "../lib/imageEditIntent";
import { planImagePrompt } from "./imagePrompt";
import { IMAGE_FACE_FA } from "../tools/toolRouter";
import { imageEditReadiness, limitImageEdit, loadReferenceImages, logImageEditUnavailable, sanitizeReferenceIds } from "./imageEdit";

function text(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const t = value.trim();
  return t ? t.slice(0, max) : null;
}

async function actorIsPrivileged(client: SupabaseClient, userId: string): Promise<boolean> {
  const { data } = await client.from("profiles").select("role").eq("id", userId).maybeSingle();
  return ["admin", "super_admin"].includes(String((data as { role?: string } | null)?.role ?? ""));
}

/** Service-role client for privileged RPCs (credit reservation). Never exposed to the browser. */
function serviceClient() {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return null;
  return createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function registerMediaRoutes(app: Hono<AppEnv>): void {
  // "Can this panel make an image right now?" A member gets a clear Persian sentence, not a blank page.
  app.get("/api/media/ready", async (c) => {
    const session = await requireUser(c);
    const rawKind = c.req.query("kind") ?? "image";
    // The panel asks with "image"/"image.edit"/"video"/"music"/"voice"; older forms use the full name.
    const kind = parseMediaReadyKind(rawKind);
    if (!kind) return c.json({ error: "INVALID_MEDIA_KIND" }, 400);
    const svc = serviceClient();
    if (!svc) return c.json({ ready: false, reason: "SERVER_NOT_CONFIGURED" });
    const isEdit = kind === "image.edit";
    const { data: actor } = await svc.from("profiles").select("role").eq("id", session.user.id).maybeSingle();
    const privileged = ["admin", "super_admin"].includes(String((actor as { role?: string } | null)?.role ?? ""));
    if (isEdit) {
      const edit = await imageEditReadiness(svc, { allowAllProviders: privileged, memberVisibleOnly: !privileged });
      return c.json(privileged ? edit : memberReadiness(edit));
    }
    // "voice" is already the adapter chain name; the other kinds drop the ".generate" suffix.
    const shortKind = (kind === "voice" ? "voice" : kind.split(".")[0]) as MediaKind;
    let readiness;
    try {
      readiness = await mediaReadiness(svc, shortKind, { allowAllProviders: privileged, memberVisibleOnly: !privileged });
    } catch (error) {
      if (error instanceof MediaReadinessQueryError) return c.json({ error: "MEDIA_READ_FAILED", query: error.query }, 502);
      throw error;
    }
    return c.json(privileged ? readiness : memberReadiness(readiness));
  });
  // Real media health: one small image and one small video request. Green only when a file returns.
  app.get("/api/health/media", async (c) => {
    // Admin only, even when a cached report exists: a member or guest must never read it.
    await requireAdmin(c);
    const force = c.req.query("force") === "1";
    if (!force) {
      const cached = await readMediaHealthCache();
      if (cached) return c.json(cached);
    }
    const svc = serviceClient();
    if (!svc) return c.json({ state: "error", detailFa: "سرور رسانه تنظیم نشده است.", kinds: [] }, 503);
    const kinds = await checkMediaHealth(svc);
    const summary = summarizeMediaHealth(kinds);
    const body = { ...summary, checkedAt: new Date().toISOString(), kinds };
    await writeMediaHealthCache(body);
    return c.json(body);
  });

  app.get("/api/media/jobs", async (c) => {
    const auth = await requireUser(c);
    const { data, error } = await auth.client
      .from("media_jobs")
      .select("*")
      .eq("owner_id", auth.user.id)
      .order("created_at", { ascending: false })
      .limit(50);

    if (error) return c.json({ error: "JOBS_READ_FAILED" }, 502);
    const privileged = await actorIsPrivileged(auth.client, auth.user.id);
    return c.json({ jobs: (data ?? []).map(job => memberMediaJob(job as Record<string, unknown>, privileged)) });
  });

  // Playable and downloadable results. The bucket is private, so each file gets a short-lived URL.
  app.get("/api/media/jobs/:id/outputs", async (c) => {
    const auth = await requireUser(c);
    const id = c.req.param("id");
    if (!isUuid(id)) return c.json({ error: "INVALID_JOB" }, 400);
    const { data: job } = await auth.client
      .from("media_jobs")
      .select("id")
      .eq("id", id)
      .eq("owner_id", auth.user.id)
      .maybeSingle();
    if (!job) return c.json({ error: "JOB_NOT_FOUND" }, 404);
    const { data: rows, error } = await auth.client
      .from("media_job_outputs")
      .select("id,kind,storage_path,mime_type,size_bytes,duration_seconds,width,height,metadata,created_at")
      .eq("job_id", id)
      .eq("owner_id", auth.user.id)
      .order("created_at", { ascending: true })
      .limit(20);
    if (error) return c.json({ error: "JOB_OUTPUTS_READ_FAILED" }, 502);
    const service = serviceClient();
    const privileged = await actorIsPrivileged(auth.client, auth.user.id);
    const outputs = await Promise.all((rows ?? []).map(async (row) => {
      let url: string | null = null;
      if (service) {
        const { data: signed } = await service.storage.from("sk-private-files").createSignedUrl(row.storage_path as string, 3600);
        url = signed?.signedUrl ?? null;
      }
      return { ...row, metadata: memberOutputMetadata(row.metadata, privileged), url };
    }));
    return c.json({ outputs });
  });

  // Cancel a job the member no longer wants; a reserved credit amount is released.
  app.post("/api/media/jobs/:id/cancel", async (c) => {
    const auth = await requireUser(c);
    const id = c.req.param("id");
    if (!isUuid(id)) return c.json({ error: "INVALID_JOB" }, 400);
    const service = serviceClient();
    if (!service) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const { data: job } = await service
      .from("media_jobs")
      .select("id,owner_id,status,reservation_id")
      .eq("id", id)
      .eq("owner_id", auth.user.id)
      .maybeSingle();
    if (!job) return c.json({ error: "JOB_NOT_FOUND" }, 404);
    if (["succeeded", "failed", "cancelled"].includes(String(job.status))) return c.json({ job });
    const { data: updated, error } = await service
      .from("media_jobs")
      .update({ status: "cancelled", completed_at: new Date().toISOString() })
      .eq("id", id)
      .select("*")
      .single();
    if (error || !updated) return c.json({ error: "JOB_CANCEL_FAILED" }, 502);
    if (job.reservation_id) {
      await service.rpc("release_credit_reservation", { p_reservation_id: job.reservation_id, p_reason: "cancelled by member" });
    }
    return c.json({ job: updated });
  });

  // Public price list for video and music. They are paid separately from the credit balance.
  app.get("/api/media/order-quote", c => {
    return c.json({
      quotes: {
        video: mediaOrderQuote("video.generate"),
        music: mediaOrderQuote("music.generate"),
      },
    });
  });

  // Guest image generation: no account needed, counted from the same small free guest credit.
  app.post("/api/guest/media", async (c) => {
    const body = await readBody(c);
    const rawKind = body.kind;
    const kind = rawKind === "image" || rawKind === "image.generate" ? "image" : rawKind === "video" || rawKind === "video.generate" || rawKind === "music" || rawKind === "music.generate" ? "paid" : "";
    if (kind === "paid") return c.json({ error: "MEDIA_ORDER_REQUIRED", detail: "ساخت فیلم و آهنگ هزینهٔ جدا دارد و به حساب نیاز دارد. اول حساب رایگان بساز یا وارد شو." }, 409);
    if (rawKind === "image.edit" || rawKind === "image-edit" || sanitizeReferenceIds(body.referenceFileIds ?? body.attachmentIds).length > 0) {
      return c.json({ error: "IMAGE_EDIT_REQUIRES_ACCOUNT", detail: "برای ویرایش عکس با عکس آپلودی باید یک حساب رایگان بسازی یا وارد شوی." }, 409);
    }
    if (kind !== "image") return c.json({ error: "INVALID_MEDIA_KIND" }, 400);
    const prompt = text(body.prompt, 8_000);
    if (!prompt) return c.json({ error: "PROMPT_REQUIRED" }, 400);
    const guest = guestIdentity(c);
    allow(c, `guest-ip:${guest.ip}`, { limit: 30, windowMs: 60_000 });
    allow(c, `guest-device:${guest.deviceId}`, { limit: 8, windowMs: 60_000 });
    const svc = serviceClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const planned = await planImagePrompt({ svc, text: prompt });
    if (!planned.ok) return c.json({ error: planned.code, detail: planned.messageFa }, planned.code === "FACE_NOT_ALLOWED" ? 400 : planned.code === "MODEL_UNAVAILABLE" ? 503 : 502);
    const credit = await consumeGuestCredit(svc, { deviceId: guest.deviceId, ip: guest.ip, kind: "image" });
    if (!credit.allowed) return c.json({ error: credit.error, detail: credit.detailFa, guestRemaining: 0 }, 402);
    const { data: connections } = await svc
      .from("provider_connections")
      .select("id,provider_name,display_name,endpoint,default_model,enabled,member_visible,metadata")
      .eq("enabled", true)
      .limit(100);
    const rows = ((connections ?? []) as Array<MediaConnection & { member_visible?: boolean }>).filter(row => row.member_visible === true);
    if (rows.length === 0) return c.json({ error: "NO_MEDIA_PROVIDER", detail: "سرویس ساخت عکس الان برای مهمان آماده نیست." }, 409);
    const { data: models } = await svc
      .from("ai_models")
      .select("provider_connection_id,catalog_key,category,enabled,availability_status")
      .in("provider_connection_id", rows.map(row => row.id))
      .eq("enabled", true)
      .limit(2_000);
    const chosen = pickMediaModels("image", (models ?? []) as MediaModelRow[]);
    const result = await generateMedia(svc, {
      kind: "image",
      prompt: planned.prompt,
      spec: body.spec && typeof body.spec === "object" ? body.spec : {},
      connections: rows,
      models: chosen,
    });
    if (!result.ok) {
      const reason = mediaErrorFa(result.attempts);
      return c.json({ error: "MEDIA_PROVIDER_NOT_READY", detail: reason || "ساخت عکس انجام نشد؛ دوباره تلاش کن." }, 502);
    }
    const path = `guests/${guest.deviceId}/${crypto.randomUUID()}.${result.output.extension}`;
    const upload = await svc.storage.from("sk-private-files").upload(path, result.output.bytes, { contentType: result.output.mimeType, upsert: true });
    if (upload.error) return c.json({ error: "MEDIA_UPLOAD_FAILED", detail: "عکس ساخته شد ولی ذخیره نشد؛ دوباره تلاش کن." }, 502);
    const signed = await svc.storage.from("sk-private-files").createSignedUrl(path, 3600);
    const url = signed.data?.signedUrl ?? null;
    if (!url) return c.json({ error: "MEDIA_UPLOAD_FAILED", detail: "لینک عکس ساخته نشد؛ دوباره تلاش کن." }, 502);
    return c.json({ output: { id: crypto.randomUUID(), kind: "image", mime_type: result.output.mimeType, size_bytes: result.output.bytes.byteLength, url }, guestRemaining: credit.remaining }, 201);
  });

  // Creates a pending invoice for a video or a song. Nothing runs here: the owner confirms the
  // card-to-card payment first, then approves it in the panel for this member.
  app.post("/api/media/orders", async (c) => {
    const auth = await requireUser(c);
    const body = await readBody(c);
    const rawKind = body.kind;
    const kind = rawKind === "video" ? "video.generate" : rawKind === "music" ? "music.generate" : rawKind;
    if (!isPaidMediaKind(kind)) return c.json({ error: "INVALID_MEDIA_KIND" }, 400);
    const prompt = text(body.prompt, 8_000);
    if (!prompt) return c.json({ error: "PROMPT_REQUIRED" }, 400);
    const service = serviceClient();
    if (!service) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const params: Record<string, unknown> = {};
    const spec = body.spec && typeof body.spec === "object" ? body.spec : null;
    if (spec) params.spec = spec;
    for (const [key, value] of Object.entries(body)) {
      if (["kind", "prompt", "spec", "idempotencyKey"].includes(key)) continue;
      if (value === undefined || value === null || value === "") continue;
      params[key] = value;
    }
    const created = await createMediaOrder(service, { ownerId: auth.user.id, kind, prompt, params });
    if ("error" in created) return c.json({ error: created.error }, 502);
    return c.json({
      order: toPublicMediaOrder(created.order),
      messageFa: "فاکتور ثبت شد و در انتظار تأیید مالک است. بعد از تأیید پرداخت، ساخت شروع می‌شود.",
      priceMinor: created.order.priceMinor,
      currency: created.order.currency,
    }, 201);
  });

  app.get("/api/media/orders", async (c) => {
    const auth = await requireUser(c);
    const service = serviceClient();
    if (!service) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    return c.json({ orders: await listMemberMediaOrders(service, auth.user.id) });
  });

  app.post("/api/media/jobs", async (c) => {
    const auth = await requireUser(c);
    const body = await readBody(c);
    // The member studio sends the short kind ("image"); the API also accepts "image.generate"
    // and "image.edit". A request with uploaded reference images and an edit instruction is
    // recognized as an image-to-image edit here too, even when the caller sent "image".
    const rawKind = body.kind;
    let kind = rawKind === "image" ? "image.generate" : rawKind === "image.edit" || rawKind === "image-edit" ? "image.edit" : rawKind === "video" ? "video.generate" : rawKind === "music" ? "music.generate" : rawKind;
    const idempotencyKey = text(body.idempotencyKey, 200);
    const prompt = text(body.prompt, 8_000);
    const variants = Number(body.variants ?? 1);
    const referenceFileIds = sanitizeReferenceIds(body.referenceFileIds ?? body.attachmentIds);
    const service = serviceClient();

    if (!isMediaKind(kind)) return c.json({ error: "INVALID_MEDIA_KIND" }, 400);
    // Video and music are paid by a separate invoice; a token/credit balance never pays for them.
    if (isPaidMediaKind(kind)) {
      return c.json({
        error: "MEDIA_ORDER_REQUIRED",
        detail: "ساخت فیلم و آهنگ هزینهٔ جدا از اعتبار دارد. اول فاکتور بساز؛ کار بعد از تأیید مالک شروع می‌شود.",
        orderEndpoint: "/api/media/orders",
      }, 409);
    }
    if (kind === "image.generate" && referenceFileIds.length > 0 && isImageEditRequest(prompt, referenceFileIds.length)) {
      kind = "image.edit";
    }
    if (!idempotencyKey) return c.json({ error: "IDEMPOTENCY_KEY_REQUIRED" }, 400);
    if (!prompt) return c.json({ error: "PROMPT_REQUIRED" }, 400);

    // Studio never sends the raw Persian sentence to the image model. The text model writes a
    // precise English prompt and calls the generate_image tool; a real-face request is refused.
    let generationPrompt = prompt;
    let imagePlanParams: Record<string, unknown> = {};
    if (kind === "image.generate") {
      if (!service) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
      const planned = await planImagePrompt({ svc: service, text: prompt });
      if (!planned.ok) {
        return c.json(
          { error: planned.code, detail: planned.code === "FACE_NOT_ALLOWED" ? IMAGE_FACE_FA : planned.messageFa },
          planned.code === "FACE_NOT_ALLOWED" ? 400 : planned.code === "MODEL_UNAVAILABLE" ? 503 : 502,
        );
      }
      generationPrompt = planned.prompt;
      imagePlanParams = {
        originalPrompt: prompt,
        plannedPrompt: planned.prompt,
        imagePlan: { tool: planned.plan.tool, subjectCount: planned.plan.subjectCount, subjects: planned.plan.subjects, product: planned.plan.product, scene: planned.plan.scene, style: planned.plan.style, aspectRatio: planned.plan.aspectRatio },
      };
    }

    if (kind === "image.edit") {
      limitImageEdit(c, auth.user.id);
      if (referenceFileIds.length === 0) {
        return c.json({ error: "IMAGE_EDIT_INPUT_REQUIRED", detail: "برای ویرایش عکس، عکس مدل/آدم و عکس لباس/محصول را آپلود کن." }, 400);
      }
      if (!service) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
      const { data: actor } = await service.from("profiles").select("role").eq("id", auth.user.id).maybeSingle();
      const privileged = ["admin", "super_admin"].includes(String((actor as { role?: string } | null)?.role ?? ""));
      const readiness = await imageEditReadiness(service, { allowAllProviders: privileged, memberVisibleOnly: !privileged });
      if (!readiness.ready) {
        await logImageEditUnavailable(service, { actorId: auth.user.id, reason: readiness.reason, hint: readiness.hint, referenceCount: referenceFileIds.length });
        return c.json({ error: "IMAGE_EDIT_NOT_CONFIGURED", reason: readiness.reason, detail: privileged ? readiness.hint : memberReadiness(readiness).hint }, 409);
      }
      const checked = await loadReferenceImages(service, auth.user.id, referenceFileIds);
      if (!checked.ok) return c.json({ error: checked.error, detail: checked.detail }, 400);
    }

    const workspaceId = text(body.workspaceId, 64);
    if (workspaceId && !isUuid(workspaceId)) return c.json({ error: "INVALID_WORKSPACE" }, 400);

    const estimate = estimateMediaCredits(kind, variants);
    // Output specification chosen by the member (format, size, resolution, fps, bitrate, duration).
    const spec = body.spec && typeof body.spec === "object" ? body.spec : null;
    const referenceParams = kind === "image.edit" ? { referenceFileIds, mode: "edit" } : {};

    // Insert the job with the member client (idempotent on owner_id + idempotency_key).
    const { data: job, error } = await auth.client
      .from("media_jobs")
      .insert({
        owner_id: auth.user.id,
        workspace_id: workspaceId,
        kind,
        status: "queued",
        idempotency_key: idempotencyKey,
        prompt: generationPrompt,
        params: { variants: Math.max(1, Math.min(4, variants)), ...(spec ? { spec } : {}), ...referenceParams, ...imagePlanParams },
        estimated_credits: estimate,
      })
      .select("*")
      .maybeSingle();

    // A duplicate returns the existing record.
    if (error && error.code === "23505") {
      const { data: existing } = await auth.client
        .from("media_jobs")
        .select("*")
        .eq("owner_id", auth.user.id)
        .eq("idempotency_key", idempotencyKey)
        .maybeSingle();

      if (existing) return c.json({ job: existing, deduplicated: true }, 200);
    }

    if (error || !job) return c.json({ error: "JOB_CREATE_FAILED", detail: "ثبت درخواست در دیتابیس انجام نشد. دوباره تلاش کن." }, 502);

    // Reserve credits with the service role; without it the job stays queued.
    if (!service) {
      return c.json(
        { job, reservation: { configured: false, message: "CREDIT_RESERVATION_UNAVAILABLE" } },
        201,
      );
    }

    const { data: actor } = await service.from("profiles").select("role").eq("id", auth.user.id).maybeSingle();
    // The owner and admin do not pay media credits, same as their chat bypass.
    const allowAllProviders = ["admin", "super_admin"].includes(String((actor as { role?: string } | null)?.role ?? ""));
    let reservationId: string | null = null;
    if (!allowAllProviders) {
      const { data: reservation, error: reserveError } = await service.rpc("reserve_credits", {
        p_owner_id: auth.user.id,
        p_run_id: null,
        p_idempotency_key: `media:${job.id}`,
        p_amount: estimate,
        p_reason: `media:${kind}`,
        p_ttl_seconds: 1800,
        p_metadata: { jobId: job.id, kind },
      });
      if (reserveError) {
        const notEnough = String(reserveError.message ?? "").includes("INSUFFICIENT_CREDITS");
        await service
          .from("media_jobs")
          .update({ status: "failed", error: notEnough ? "INSUFFICIENT_CREDITS" : "CREDIT_RESERVATION_FAILED", completed_at: new Date().toISOString() })
          .eq("id", job.id);
        return c.json({
          error: notEnough ? "INSUFFICIENT_CREDITS" : "CREDIT_RESERVATION_FAILED",
          jobId: job.id,
          detail: notEnough ? "اعتبار حساب برای این کار کافی نیست. اعتبار شارژ کن و دوباره تلاش کن." : "رزرو اعتبار انجام نشد. دوباره تلاش کن.",
        }, notEnough ? 402 : 502);
      }
      reservationId = (reservation as { id?: string } | null)?.id ?? null;
      await service
        .from("media_jobs")
        .update({ status: "reserved", reservation_id: reservationId })
        .eq("id", job.id);
    }

    // Run the job now: the panel has no separate worker. A failure releases the reservation.
    const outcome = await runMediaJob(service, {
      id: job.id,
      owner_id: auth.user.id,
      kind: job.kind,
      status: "reserved",
      prompt: job.prompt,
      params: (job.params ?? {}) as Record<string, unknown>,
      reservation_id: reservationId,
    }, { allowAllProviders });
    // Read the row back after the run so the first response carries the real timestamps and
    // output_paths, exactly like GET /api/media/jobs later.
    const { data: freshJob } = await service.from("media_jobs").select("*").eq("id", job.id).maybeSingle();
    if (outcome.status === "failed") {
      const failedJob = freshJob ?? { ...job, status: "failed", error: outcome.detail || outcome.reason, reservation_id: reservationId };
      return c.json(
        {
          job: memberMediaJob(failedJob as Record<string, unknown>, allowAllProviders),
          error: outcome.reason,
          detail: allowAllProviders ? outcome.detail : MEMBER_MEDIA_FAILED_FA,
          ...(allowAllProviders ? { attempts: outcome.attempts } : {}),
          reservation: { configured: true, id: reservationId },
        },
        502,
      );
    }
    const succeededJob = freshJob ?? { ...job, status: "succeeded", progress: 100, reservation_id: reservationId, output_paths: [outcome.storagePath] };
    return c.json(
      {
        job: memberMediaJob(succeededJob as Record<string, unknown>, allowAllProviders),
        output: { id: outcome.outputId, mimeType: outcome.mimeType, ...(allowAllProviders ? { provider: outcome.provider, adapter: outcome.adapter } : {}) },
        reservation: { configured: true, id: reservationId },
      },
      201,
    );
  });

  // The member sees what a job will cost before starting it.
  app.get("/api/media/estimate", async (c) => {
    await requireUser(c);
    const rawKind = c.req.query("kind");
    const kind = rawKind === "image" ? "image.generate" : rawKind === "video" ? "video.generate" : rawKind === "music" ? "music.generate" : rawKind;
    if (!isMediaKind(kind)) return c.json({ error: "INVALID_MEDIA_KIND" }, 400);
    const variants = Math.max(1, Math.min(4, Number(c.req.query("variants") ?? 1) || 1));
    return c.json({ kind, variants, credits: estimateMediaCredits(kind, variants) });
  });

  // Copies a finished media file into the member's own file list.
  app.post("/api/media/jobs/:id/outputs/:outputId/save", async (c) => {
    const auth = await requireUser(c);
    const id = c.req.param("id");
    const outputId = c.req.param("outputId");
    if (!isUuid(id) || !isUuid(outputId)) return c.json({ error: "INVALID_JOB" }, 400);
    const service = serviceClient();
    if (!service) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const { data: output } = await service
      .from("media_job_outputs")
      .select("id,job_id,owner_id,kind,storage_path,mime_type,size_bytes")
      .eq("id", outputId)
      .eq("job_id", id)
      .eq("owner_id", auth.user.id)
      .maybeSingle();
    if (!output) return c.json({ error: "OUTPUT_NOT_FOUND" }, 404);
    const path = String(output.storage_path);
    const extension = path.includes(".") ? path.slice(path.lastIndexOf(".")) : "";
    const { data: file, error } = await service
      .from("files")
      .insert({
        owner_id: auth.user.id,
        object_key: path,
        original_name: `skteam-${String(output.kind)}-${String(output.id).slice(0, 8)}${extension}`,
        mime_type: output.mime_type,
        size_bytes: Number(output.size_bytes ?? 0) || 0,
      })
      .select("id,original_name,mime_type,size_bytes,created_at")
      .single();
    if (error || !file) return c.json({ error: "FILE_RECORD_FAILED" }, 409);
    return c.json({ file }, 201);
  });

  // ---- Owner/admin: review the separate video/music invoices and release one for its member ----
  app.get("/api/admin/media-orders", async (c) => {
    await requireAdmin(c);
    const service = serviceClient();
    if (!service) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const orders = await listAllMediaOrders(service);
    return c.json({ orders: orders.map(order => ({ ...toPublicMediaOrder(order), ownerId: order.ownerId })) });
  });

  app.post("/api/admin/media-orders/:id/approve", async (c) => {
    const auth = await requireAdmin(c);
    const id = c.req.param("id");
    if (!isUuid(id)) return c.json({ error: "INVALID_ORDER" }, 400);
    const service = serviceClient();
    if (!service) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const result = await approveMediaOrder(service, { id, adminId: auth.user.id });
    if ("error" in result) return c.json({ error: result.error }, result.error === "ORDER_NOT_FOUND" ? 404 : 409);
    try {
      await auth.client.from("audit_logs").insert({ actor_id: auth.user.id, subject_user_id: result.order.ownerId, action: "admin.media_order.approve", metadata: { order_id: id, kind: result.order.kind, status: result.order.status, job_id: result.order.jobId } });
    } catch { /* audit is best effort */ }
    return c.json({ order: { ...toPublicMediaOrder(result.order), ownerId: result.order.ownerId } });
  });

  app.post("/api/admin/media-orders/:id/reject", async (c) => {
    const auth = await requireAdmin(c);
    const id = c.req.param("id");
    if (!isUuid(id)) return c.json({ error: "INVALID_ORDER" }, 400);
    const service = serviceClient();
    if (!service) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const result = await rejectMediaOrder(service, id, auth.user.id);
    if ("error" in result) return c.json({ error: result.error }, result.error === "ORDER_NOT_FOUND" ? 404 : 409);
    try {
      await auth.client.from("audit_logs").insert({ actor_id: auth.user.id, subject_user_id: result.order.ownerId, action: "admin.media_order.reject", metadata: { order_id: id } });
    } catch { /* audit is best effort */ }
    return c.json({ order: { ...toPublicMediaOrder(result.order), ownerId: result.order.ownerId } });
  });

  app.get("/api/media/jobs/:id", async (c) => {
    const auth = await requireUser(c);
    const id = c.req.param("id");
    if (!isUuid(id)) return c.json({ error: "INVALID_JOB" }, 400);

    const { data, error } = await auth.client
      .from("media_jobs")
      .select("*")
      .eq("id", id)
      .eq("owner_id", auth.user.id)
      .maybeSingle();

    if (error) return c.json({ error: "JOB_READ_FAILED" }, 502);
    if (!data) return c.json({ error: "JOB_NOT_FOUND" }, 404);
    const privileged = await actorIsPrivileged(auth.client, auth.user.id);
    return c.json({ job: memberMediaJob(data as Record<string, unknown>, privileged) });
  });
}
