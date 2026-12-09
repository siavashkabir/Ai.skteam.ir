import type { Hono } from "hono";
import { createClient } from "@supabase/supabase-js";
import type { AppEnv } from "../env";
import { env } from "../env";
import { isUuid, readBody, requireUser } from "../lib/api";
import { estimateMediaCredits, isMediaKind } from "./cost";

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

  app.post("/api/media/jobs", async (c) => {
    const auth = await requireUser(c);
    const body = await readBody(c);
    const kind = body.kind;
    const idempotencyKey = text(body.idempotencyKey, 200);
    const prompt = text(body.prompt, 8_000);
    const variants = Number(body.variants ?? 1);

    if (!isMediaKind(kind)) return c.json({ error: "INVALID_MEDIA_KIND" }, 400);
    if (!idempotencyKey) return c.json({ error: "IDEMPOTENCY_KEY_REQUIRED" }, 400);
    if (kind !== "image.edit" && !prompt) return c.json({ error: "PROMPT_REQUIRED" }, 400);

    const workspaceId = text(body.workspaceId, 64);
    if (workspaceId && !isUuid(workspaceId)) return c.json({ error: "INVALID_WORKSPACE" }, 400);

    const estimate = estimateMediaCredits(kind, variants);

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
        params: { variants: Math.max(1, Math.min(4, variants)) },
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

    if (error || !job) return c.json({ error: "JOB_CREATE_FAILED" }, 502);

    // Reserve credits with the service role; without it the job stays queued.
    const service = serviceClient();
    if (!service) {
      return c.json(
        { job, reservation: { configured: false, message: "CREDIT_RESERVATION_UNAVAILABLE" } },
        201,
      );
    }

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
      await service
        .from("media_jobs")
        .update({ status: "failed", error: reserveError.message, completed_at: new Date().toISOString() })
        .eq("id", job.id);
      return c.json({ error: "INSUFFICIENT_CREDITS", jobId: job.id }, 402);
    }

    await service
      .from("media_jobs")
      .update({ status: "reserved", reservation_id: reservation?.id ?? null })
      .eq("id", job.id);

    return c.json(
      {
        job: { ...job, status: "reserved", reservation_id: reservation?.id ?? null },
        reservation: { configured: true, id: reservation?.id ?? null },
        worker: { connected: false, message: "MEDIA_WORKER_NOT_CONNECTED" },
      },
      201,
    );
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
