import type { Hono } from "hono";
import { createClient } from "@supabase/supabase-js";
import type { AppEnv } from "../env";
import { env } from "../env";
import { isUuid, readBody, requireUser } from "../lib/api";
import { estimateMediaCredits, isMediaKind } from "./cost";
import { adapterFor, mediaChain, type MediaConnection, type MediaKind } from "./mediaProviders";
import { effectiveMediaModel, pickMediaModels, hasReadyMediaModel, type MediaModelRow } from "./mediaModels";
import { runMediaJob } from "./mediaRunner";
import { checkMediaHealth, readMediaHealthCache, summarizeMediaHealth, writeMediaHealthCache } from "./mediaHealth";
import { requireAdmin } from "../lib/api";

function text(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const t = value.trim();
  return t ? t.slice(0, max) : null;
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
    // The panel asks with "image"/"video"/"music"; older forms use the full "image.generate".
    const kind = rawKind === "image" ? "image.generate" : rawKind === "video" ? "video.generate" : rawKind === "music" ? "music.generate" : rawKind;
    if (!isMediaKind(kind)) return c.json({ error: "INVALID_MEDIA_KIND" }, 400);
    const svc = serviceClient();
    if (!svc) return c.json({ ready: false, reason: "SERVER_NOT_CONFIGURED" });
    const { data: connections } = await svc
      .from("provider_connections")
      .select("id,provider_name,display_name,endpoint,default_model,enabled,member_visible,metadata")
      .eq("enabled", true)
      .limit(100);
    // The cost module names kinds "image.generate"; the adapter chain uses the short name.
    const shortKind = kind.split(".")[0] as MediaKind;
    const { data: actor } = await svc.from("profiles").select("role").eq("id", session.user.id).maybeSingle();
    const privileged = ["admin", "super_admin"].includes(String((actor as { role?: string } | null)?.role ?? ""));
    // A member may only see a provider the owner marked as visible for members.
    const visible = ((connections ?? []) as Array<MediaConnection & { member_visible?: boolean | null }>).filter(row => privileged || row.member_visible === true);
    const chain = mediaChain(visible, shortKind);
    if (chain.length === 0) return c.json({ ready: false, reason: "NO_MEDIA_PROVIDER", hint: privileged ? "هیچ ارائه‌دهنده‌ای برای این دسته وصل نیست. در تب رسانه یک ارائه‌دهنده اضافه کن." : "هیچ ارائه‌دهنده‌ای برای اعضا فعال نیست. به مدیر بگو ارائه‌دهنده را برای اعضا روشن کند." });
    const { data: models } = await svc
      .from("ai_models")
      .select("provider_connection_id,catalog_key,category,enabled,availability_status")
      .in("provider_connection_id", chain.map(item => item.id))
      .eq("enabled", true)
      .limit(2_000);
    const chosen = pickMediaModels(shortKind, (models ?? []) as MediaModelRow[]);
    if (!hasReadyMediaModel(shortKind, (models ?? []) as MediaModelRow[])) {
      return c.json({ ready: false, reason: "NO_MEDIA_MODEL", hint: `مدل ${kind === "image.generate" ? "تصویر" : "رسانه"} آماده‌ای روشن نیست. در فهرست مدل‌ها یکی را روشن کن.` });
    }
    const { data: keys } = await svc
      .from("ai_provider_keys")
      .select("provider_connection_id,status")
      .in("provider_connection_id", chain.map(item => item.id))
      .eq("status", "active")
      .limit(500);
    if ((keys ?? []).length === 0) return c.json({ ready: false, reason: "NO_MEDIA_KEY", hint: "کلید فعالی برای ارائه‌دهنده‌های رسانه ذخیره نشده است." });
    const provider = chain.find(item => chosen[item.id]) ?? chain[0];
    const adapter = provider ? adapterFor(provider) : null;
    const model = provider ? effectiveMediaModel(shortKind, chosen[provider.id], provider.default_model, adapter?.id) : null;
    return c.json({ ready: true, reason: null, provider: provider?.display_name ?? provider?.provider_name ?? null, model });
  });
  // Real media health: one small image and one small video request. Green only when a file returns.
  app.get("/api/health/media", async (c) => {
    const force = c.req.query("force") === "1";
    if (!force) {
      const cached = await readMediaHealthCache();
      if (cached) return c.json(cached);
    }
    await requireAdmin(c);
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
    return c.json({ jobs: data ?? [] });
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
    const outputs = await Promise.all((rows ?? []).map(async (row) => {
      let url: string | null = null;
      if (service) {
        const { data: signed } = await service.storage.from("sk-private-files").createSignedUrl(row.storage_path as string, 3600);
        url = signed?.signedUrl ?? null;
      }
      return { ...row, url };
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

  app.post("/api/media/jobs", async (c) => {
    const auth = await requireUser(c);
    const body = await readBody(c);
    // The member studio sends the short kind ("image"); the API also accepts "image.generate".
    const rawKind = body.kind;
    const kind = rawKind === "image" ? "image.generate" : rawKind === "video" ? "video.generate" : rawKind === "music" ? "music.generate" : rawKind;
    const idempotencyKey = text(body.idempotencyKey, 200);
    const prompt = text(body.prompt, 8_000);
    const variants = Number(body.variants ?? 1);

    if (!isMediaKind(kind)) return c.json({ error: "INVALID_MEDIA_KIND" }, 400);
    if (!idempotencyKey) return c.json({ error: "IDEMPOTENCY_KEY_REQUIRED" }, 400);
    if (kind !== "image.edit" && !prompt) return c.json({ error: "PROMPT_REQUIRED" }, 400);

    const workspaceId = text(body.workspaceId, 64);
    if (workspaceId && !isUuid(workspaceId)) return c.json({ error: "INVALID_WORKSPACE" }, 400);

    const estimate = estimateMediaCredits(kind, variants);
    // Output specification chosen by the member (format, size, resolution, fps, bitrate, duration).
    const spec = body.spec && typeof body.spec === "object" ? body.spec : null;

    // Insert the job with the member client (idempotent on owner_id + idempotency_key).
    const { data: job, error } = await auth.client
      .from("media_jobs")
      .insert({
        owner_id: auth.user.id,
        workspace_id: workspaceId,
        kind,
        status: "queued",
        idempotency_key: idempotencyKey,
        prompt,
        params: { variants: Math.max(1, Math.min(4, variants)), ...(spec ? { spec } : {}) },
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
    const service = serviceClient();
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
    if (outcome.status === "failed") {
      return c.json(
        {
          job: { ...job, status: "failed", error: outcome.detail || outcome.reason, reservation_id: reservationId },
          error: outcome.reason,
          detail: outcome.detail,
          attempts: outcome.attempts,
          reservation: { configured: true, id: reservationId },
        },
        502,
      );
    }
    return c.json(
      {
        job: { ...job, status: "succeeded", progress: 100, reservation_id: reservationId },
        output: { id: outcome.outputId, provider: outcome.provider, adapter: outcome.adapter, mimeType: outcome.mimeType },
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

    return c.json({ job: data });
  });
}
