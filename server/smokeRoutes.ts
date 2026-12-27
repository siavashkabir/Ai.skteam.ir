import type { Hono } from "hono";
import type { AppEnv } from "./env";
import { readBody, requireAdmin } from "./lib/api";
import { createServiceRoleClient } from "./supabase";

export type SmokeState = "passed" | "failed" | "skipped" | "offline" | "rejected";

export type SmokeResult = {
  name: string;
  ok: boolean;
  /** Short reason in Persian: what happened, or why it is red. */
  reason: string;
  /** The saved value was read again after the action. */
  persisted?: boolean;
  /** This check needs a person or a device, so it cannot run headless. */
  skipped?: boolean;
  /** offline = no provider/invoice needed; rejected = provider refused with a reason. Neither is red. */
  state?: SmokeState;
};

const SMOKE_STATES = new Set<SmokeState>(["passed", "failed", "skipped", "offline", "rejected"]);

/** Stores the result of the post-deploy smoke run and returns the last two runs. */
export function registerSmokeRoutes(app: Hono<AppEnv>): void {
  app.post("/api/admin/smoke", async c => {
    const auth = await requireAdmin(c);
    const body = await readBody(c);
    const results = Array.isArray(body.results) ? (body.results as SmokeResult[]).slice(0, 200) : [];
    const clean = results
      .filter(item => item && typeof item.name === "string")
      .map(item => {
        const state: SmokeState = item.state && SMOKE_STATES.has(item.state)
          ? item.state
          : item.skipped === true ? "skipped" : item.ok === true ? "passed" : "failed";
        return {
          name: String(item.name).slice(0, 120),
          ok: item.ok === true && state === "passed",
          state,
          skipped: state === "skipped",
          persisted: item.persisted === true,
          reason: typeof item.reason === "string" ? item.reason.slice(0, 300) : "",
        };
      });
    const passed = clean.filter(item => item.state === "passed").length;
    const failed = clean.filter(item => item.state === "failed").length;

    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const { data, error } = await svc
      .from("smoke_runs")
      .insert({
        started_at: typeof body.startedAt === "string" ? body.startedAt : new Date().toISOString(),
        finished_at: typeof body.finishedAt === "string" ? body.finishedAt : new Date().toISOString(),
        target: typeof body.target === "string" ? body.target.slice(0, 40) : "web",
        passed,
        failed,
        results: clean,
        actor_id: auth.user.id,
      })
      .select("id,started_at,finished_at,target,passed,failed,results")
      .single();
    if (error || !data) return c.json({ error: "SMOKE_SAVE_FAILED", detail: error?.message }, 502);
    return c.json({ run: data }, 201);
  });

  app.get("/api/admin/smoke/latest", async c => {
    await requireAdmin(c);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const { data, error } = await svc
      .from("smoke_runs")
      .select("id,started_at,finished_at,target,passed,failed,results")
      .order("created_at", { ascending: false })
      .limit(3);
    if (error) return c.json({ error: "SMOKE_READ_FAILED", detail: error.message }, 502);
    return c.json({ runs: data ?? [] });
  });
}
