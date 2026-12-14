import type { Context, Hono } from "hono";
import type { AppEnv } from "./env";
import { env } from "./env";
import { ApiError, readBody, requireMember } from "./lib/api";
import { safeEqual } from "./providerSecrets";
import { createServiceRoleClient } from "./supabase";
import { runJob, type JobCategory } from "./jobRunner";

const JOB_COLUMNS =
  "id,owner_id,workspace_id,status,summary,visible_steps,changed_files,commands,tests,created_at,started_at,finished_at,cancelled_at";
const EXECUTION_STATUSES = new Set([
  "queued",
  "running",
  "waiting_approval",
  "completed",
  "failed",
  "cancelled",
]);
const TERMINAL_STATUSES = new Set(["completed", "failed", "cancelled"]);

type JsonList = unknown[];

function listValue(value: unknown): JsonList | undefined {
  return Array.isArray(value) ? value : undefined;
}

async function ownedJob(c: Context<AppEnv>) {
  const session = await requireMember(c);
  const { data: job, error } = await session.client
    .from("jobs")
    .select(JOB_COLUMNS)
    .eq("id", c.req.param("id"))
    .eq("owner_id", session.user.id)
    .maybeSingle();
  if (error) throw new ApiError(502, "JOB_READ_FAILED");
  if (!job) throw new ApiError(404, "JOB_NOT_FOUND");
  return { session, job };
}

export function registerJobRoutes(app: Hono<AppEnv>) {
  app.post("/api/v1/jobs", async c => {
    const reqBody = await readBody(c);
    const session = await requireMember(c);

    const summary =
      typeof reqBody?.summary === "string" ? reqBody.summary.trim() : null;
    const workspaceId =
      typeof reqBody?.workspaceId === "string" ? reqBody.workspaceId : null;
    const { data, error } = await session.client
      .from("jobs")
      .insert({
        owner_id: session.user.id,
        workspace_id: workspaceId,
        summary,
      })
      .select(JOB_COLUMNS)
      .single();
    if (error || !data) {
      return c.json({ error: "JOB_CREATE_FAILED" }, 409);
    }
    return c.json({ job: data }, 201);
  });

  /**
   * Starts a job that runs in the Worker, not in the open page. Closing the tab does not stop it:
   * the row keeps `running`, then `completed` or `failed`, and the steps stay for the next visit.
   */
  app.post("/api/v1/jobs/run", async c => {
    const session = await requireMember(c);
    const body = await readBody(c);
    const prompt = typeof body.prompt === "string" ? body.prompt.trim().slice(0, 20_000) : "";
    if (!prompt) return c.json({ error: "INVALID_PROMPT" }, 400);
    const category: JobCategory = body.category === "coding" ? "coding" : "chat";
    if (body.workspaceId !== undefined && typeof body.workspaceId === "string" && !/^[0-9a-f-]{36}$/i.test(body.workspaceId)) {
      return c.json({ error: "INVALID_WORKSPACE" }, 400);
    }
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const { data: job, error } = await svc
      .from("jobs")
      .insert({
        owner_id: session.user.id,
        workspace_id: typeof body.workspaceId === "string" ? body.workspaceId : null,
        status: "running",
        summary: prompt.slice(0, 200),
        visible_steps: ["درخواست ثبت شد."],
        started_at: new Date().toISOString(),
      })
      .select(JOB_COLUMNS)
      .single();
    if (error || !job) return c.json({ error: "JOB_CREATE_FAILED" }, 502);
    c.executionCtx.waitUntil(runJob({ svc, jobId: String(job.id), ownerId: session.user.id, prompt, category }));
    return c.json({ job }, 201);
  });

  /** Manual cleanup for old finished jobs (the cron trigger does the same on a schedule). */
  app.post("/api/internal/jobs/cleanup", async c => {
    const secret = env.SK_RUNNER_SECRET?.trim() ?? "";
    const provided = c.req.header("x-sk-runner-secret") ?? "";
    if (!secret || secret.length < 32 || !(await safeEqual(provided, secret))) return c.json({ error: "UNAUTHORIZED" }, 401);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const { cleanupOldJobs } = await import("./jobRunner");
    return c.json({ removed: await cleanupOldJobs(svc) });
  });

  app.get("/api/v1/jobs", async c => {
    const session = await requireMember(c);
    const rawLimit = Number(c.req.query("limit") ?? 50);
    const limit = Number.isInteger(rawLimit)
      ? Math.min(Math.max(rawLimit, 1), 100)
      : 50;
    const offset = Math.max(Number(c.req.query("offset") ?? 0) || 0, 0);
    const { data, error } = await session.client
      .from("jobs")
      .select(JOB_COLUMNS)
      .eq("owner_id", session.user.id)
      .order("created_at", { ascending: false })
      .range(offset, offset + limit - 1);
    if (error) {
      return c.json({ error: "JOBS_READ_FAILED" }, 502);
    }
    return c.json({ jobs: data ?? [], limit, offset });
  });

  app.get("/api/v1/jobs/:id", async c => {
    const result = await ownedJob(c);
    return c.json({ job: result.job });
  });

  app.get("/api/v1/jobs/:id/execution", async c => {
    const result = await ownedJob(c);
    const job = result.job as Record<string, unknown>;
    return c.json({
      execution: Object.fromEntries(
        Object.keys({
          id: job.id,
          status: job.status,
          visible_steps: job.visible_steps,
          changed_files: job.changed_files,
          commands: job.commands,
          tests: job.tests,
          started_at: job.started_at,
          finished_at: job.finished_at,
          cancelled_at: job.cancelled_at,
        }).map(key => [key, job[key]])
      ),
    });
  });

  // Execution evidence may only be written by the trusted runner (server side), never by the
  // member who owns the job. The runner authenticates with SK_RUNNER_SECRET.
  app.patch("/api/internal/jobs/:id/execution", async c => {
    const reqBody = await readBody(c);
    const secret = env.SK_RUNNER_SECRET?.trim() ?? "";
    const provided = c.req.header("x-sk-runner-secret") ?? "";
    if (!secret || secret.length < 32 || !(await safeEqual(provided, secret))) {
      return c.json({ error: "UNAUTHORIZED" }, 401);
    }
    const service = createServiceRoleClient();
    if (!service) {
      return c.json({ error: "SERVER_EXECUTION_UPDATES_UNAVAILABLE" }, 503);
    }
    const { data: job, error: readError } = await service.from("jobs").select(JOB_COLUMNS).eq("id", c.req.param("id")).maybeSingle();
    if (readError || !job) {
      return c.json({ error: "JOB_NOT_FOUND" }, 404);
    }
    const status = typeof reqBody?.status === "string" ? reqBody.status : "";
    if (!EXECUTION_STATUSES.has(status)) {
      return c.json({ error: "INVALID_JOB_STATUS" }, 400);
    }
    if (TERMINAL_STATUSES.has(job.status) && status !== job.status) {
      return c.json({ error: "JOB_ALREADY_FINISHED" }, 409);
    }
    const update: Record<string, unknown> = { status };
    for (const field of ["visible_steps", "changed_files", "commands", "tests"] as const) {
      const value = listValue(reqBody?.[field]);
      if (value === undefined) continue;
      if (value.length > 500 || JSON.stringify(value).length > 200_000) {
        return c.json({ error: "JOB_EVIDENCE_TOO_LARGE" }, 413);
      }
      update[field] = value;
    }
    if (status === "running" && !job.started_at) update.started_at = new Date().toISOString();
    if (TERMINAL_STATUSES.has(status)) update.finished_at = new Date().toISOString();
    if (status === "cancelled") update.cancelled_at = new Date().toISOString();
    const { data, error } = await service.from("jobs").update(update).eq("id", job.id).select(JOB_COLUMNS).single();
    if (error || !data) {
      return c.json({ error: "JOB_EXECUTION_UPDATE_FAILED" }, 502);
    }
    return c.json({ job: data });
  });

  app.post("/api/v1/jobs/:id/cancel", async c => {
    const result = await ownedJob(c);
    if (TERMINAL_STATUSES.has(result.job.status)) {
      return c.json({ error: "JOB_ALREADY_FINISHED" }, 409);
    }
    const service = createServiceRoleClient();
    if (!service) {
      return c.json({ error: "SERVER_JOB_CANCEL_UNAVAILABLE" }, 503);
    }
    const now = new Date().toISOString();
    const { data, error } = await service
      .from("jobs")
      .update({ status: "cancelled", cancelled_at: now, finished_at: now })
      .eq("id", result.job.id)
      .eq("owner_id", result.session.user.id)
      .select(JOB_COLUMNS)
      .single();
    if (error || !data) {
      return c.json({ error: "JOB_CANCEL_FAILED" }, 502);
    }
    return c.json({ job: data });
  });
}
