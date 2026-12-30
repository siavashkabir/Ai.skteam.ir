import type { Hono } from "hono";
import type { AppEnv } from "../env";
import { env } from "../env";
import { ApiError, isUuid, readBody, requireUser } from "../lib/api";
import { safeEqual } from "../providerSecrets";
import { createServiceRoleClient } from "../supabase";
import { isPaidMediaKind } from "./mediaOrders";
import { memberMediaEvent } from "./mediaReadiness";
import { planImagePrompt } from "./imagePrompt";

const FINAL = new Set(["succeeded", "failed", "cancelled"]);

function text(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const result = value.trim();
  return result ? result.slice(0, max) : null;
}

function validPath(ownerId: string, path: string): boolean {
  return (
    path.length <= 500 &&
    path.startsWith(`${ownerId}/`) &&
    !path.includes("..") &&
    !path.includes("\\")
  );
}

export function registerMediaWorkerRoutes(app: Hono<AppEnv>): void {
  app.post("/api/v1/media/:kind", async (c) => {
    const auth = await requireUser(c);
    const shortKind = c.req.param("kind");
    const kindMap: Record<string, string> = {
      image: "image.generate",
      "image-edit": "image.edit",
      "image.edit": "image.edit",
      video: "video.generate",
      music: "music.generate",
    };
    const kind = kindMap[shortKind];
    if (!kind) throw new ApiError(404, "MEDIA_KIND_NOT_FOUND");
    // Video and music must go through their own paid invoice and owner approval, never credits.
    if (isPaidMediaKind(kind)) {
      throw new ApiError(409, "MEDIA_ORDER_REQUIRED", {}, { orderEndpoint: "/api/media/orders" });
    }

    const body = await readBody(c);
    const prompt =
      text(body.prompt, 8_000) ?? text(body.lyrics, 8_000) ?? text(body.style, 1_000);
    if (!prompt) throw new ApiError(400, "MEDIA_PROMPT_REQUIRED");

    if (kind === "music.generate" && body.referenceVoicePath && body.consent !== "yes") {
      throw new ApiError(400, "REFERENCE_VOICE_CONSENT_REQUIRED");
    }

    const params = {
      ...body,
      prompt,
      seconds: Math.max(1, Math.min(60, Number(body.seconds ?? 5))),
      bpm: Math.max(40, Math.min(240, Number(body.bpm ?? 120))),
    };

    const service = createServiceRoleClient();
    let generationPrompt = prompt;
    let imagePlanParams: Record<string, unknown> = {};
    if (kind === "image.generate") {
      const planned = await planImagePrompt({ svc: service, text: prompt });
      if (!planned.ok) throw new ApiError(planned.code === "FACE_NOT_ALLOWED" ? 400 : 502, planned.code, {}, { detail: planned.messageFa });
      generationPrompt = planned.prompt;
      imagePlanParams = { originalPrompt: prompt, plannedPrompt: planned.prompt, imagePlan: { tool: planned.plan.tool, subjectCount: planned.plan.subjectCount, subjects: planned.plan.subjects, product: planned.plan.product } };
    }
    const { data: job, error } = await service
      .from("media_jobs")
      .insert({
        owner_id: auth.user.id,
        workspace_id: isUuid(body.workspaceId) ? body.workspaceId : null,
        kind,
        status: "queued",
        idempotency_key: text(body.idempotencyKey, 200) ?? crypto.randomUUID(),
        prompt: generationPrompt,
        params: { ...params, prompt: generationPrompt, ...imagePlanParams },
        estimated_credits:
          kind === "video.generate" ? 20_000 : kind === "music.generate" ? 8_000 : 1_000,
      })
      .select("*")
      .single();

    if (error || !job) throw new ApiError(502, "MEDIA_JOB_CREATE_FAILED");

    await service.rpc("append_media_job_event", {
      p_job_id: job.id,
      p_event_type: "job.queued",
      p_payload: { kind, message: "MEDIA_WORKER_PENDING" },
    });

    return c.json({ job }, 201);
  });

  app.get("/api/media/jobs/:id/events", async (c) => {
    const auth = await requireUser(c);
    const jobId = c.req.param("id");
    if (!isUuid(jobId)) throw new ApiError(400, "INVALID_MEDIA_JOB");

    const { data: job } = await auth.client
      .from("media_jobs")
      .select("id")
      .eq("id", jobId)
      .eq("owner_id", auth.user.id)
      .maybeSingle();

    if (!job) throw new ApiError(404, "MEDIA_JOB_NOT_FOUND");

    const { data, error } = await auth.client
      .from("media_job_events")
      .select("*")
      .eq("job_id", jobId)
      .eq("owner_id", auth.user.id)
      .order("sequence", { ascending: true })
      .limit(500);

    if (error) throw new ApiError(502, "MEDIA_EVENTS_READ_FAILED");
    const { data: actor } = await auth.client.from("profiles").select("role").eq("id", auth.user.id).maybeSingle();
    const privileged = ["admin", "super_admin"].includes(String((actor as { role?: string } | null)?.role ?? ""));
    return c.json({ events: (data ?? []).map(event => memberMediaEvent(event as Record<string, unknown>, privileged)) });
  });

  app.patch("/api/internal/media/jobs/:id", async (c) => {
    const configured = env.SK_MEDIA_RUNNER_SECRET?.trim() ?? "";
    const provided = c.req.header("x-sk-media-runner-secret") ?? "";

    if (configured.length < 32 || !(await safeEqual(configured, provided))) {
      throw new ApiError(401, "UNAUTHORIZED");
    }

    const jobId = c.req.param("id");
    if (!isUuid(jobId)) throw new ApiError(400, "INVALID_MEDIA_JOB");

    const body = await readBody(c);
    const service = createServiceRoleClient();
    const { data: current } = await service
      .from("media_jobs")
      .select("*")
      .eq("id", jobId)
      .maybeSingle();

    if (!current) throw new ApiError(404, "MEDIA_JOB_NOT_FOUND");
    if (FINAL.has(current.status)) return c.json({ job: current, alreadyFinal: true });

    const allowed = new Set(["running", "succeeded", "failed", "cancelled"]);
    if (!allowed.has(body.status)) throw new ApiError(400, "INVALID_MEDIA_STATUS");

    const progress = Math.max(0, Math.min(100, Number(body.progress ?? 0)));
    const update: Record<string, unknown> = { status: body.status, progress };

    if (body.status === "running" && !current.started_at) {
      update.started_at = new Date().toISOString();
    }
    if (FINAL.has(body.status)) {
      update.completed_at = new Date().toISOString();
    }
    if (body.status === "failed") {
      update.error = text(body.error, 2_000) ?? "MEDIA_WORKER_FAILED";
    }

    const outputs = Array.isArray(body.outputs) ? body.outputs.slice(0, 20) : [];

    for (const output of outputs) {
      const path = text(output?.storagePath, 500);
      const mimeType = text(output?.mimeType, 120);
      if (!path || !mimeType || !validPath(current.owner_id, path)) {
        throw new ApiError(400, "INVALID_MEDIA_OUTPUT");
      }
    }

    const { data: updated, error } = await service
      .from("media_jobs")
      .update(update)
      .eq("id", jobId)
      .select("*")
      .single();

    if (error || !updated) throw new ApiError(502, "MEDIA_JOB_UPDATE_FAILED");

    if (outputs.length > 0) {
      const rows = outputs.map((output: Record<string, unknown>) => ({
        job_id: jobId,
        owner_id: current.owner_id,
        kind: text(output.kind, 30) ?? "project",
        storage_path: text(output.storagePath, 500),
        mime_type: text(output.mimeType, 120) ?? "application/octet-stream",
        size_bytes: Number(output.sizeBytes ?? 0) || null,
        duration_seconds: Number(output.durationSeconds ?? 0) || null,
        width: Number(output.width ?? 0) || null,
        height: Number(output.height ?? 0) || null,
        metadata:
          output.metadata && typeof output.metadata === "object" ? output.metadata : {},
      }));

      const { error: outputError } = await service.from("media_job_outputs").insert(rows);
      if (outputError) throw new ApiError(502, "MEDIA_OUTPUT_SAVE_FAILED");
    }

    await service.rpc("append_media_job_event", {
      p_job_id: jobId,
      p_event_type: `job.${body.status}`,
      p_payload: { progress, outputCount: outputs.length, error: update.error ?? null },
    });

    if (current.reservation_id && body.status === "succeeded") {
      await service.rpc("capture_credit_reservation", {
        p_reservation_id: current.reservation_id,
        p_actual_amount: Math.max(0, Number(body.actualCredits ?? current.estimated_credits)),
      });
    }

    if (current.reservation_id && ["failed", "cancelled"].includes(body.status)) {
      await service.rpc("release_credit_reservation", {
        p_reservation_id: current.reservation_id,
        p_reason: `media job ${body.status}`,
      });
    }

    return c.json({ job: updated });
  });
}
