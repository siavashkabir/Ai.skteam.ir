import type { Hono } from "hono";
import type { AppEnv } from "../env";
import { env } from "../env";
import { ApiError, requireAdmin } from "../lib/api";
import { createServiceRoleClient } from "../supabase";

export function registerMonitoringRoutes(app: Hono<AppEnv>): void {
  app.get("/api/health/live", (c) => {
    return c.json({ status: "ok", timestamp: new Date().toISOString() });
  });

  app.get("/api/health/ready", async (c) => {
    const checks: Record<string, boolean> = {
      supabaseUrl: Boolean(env.SUPABASE_URL),
      publishableKey: Boolean(env.SUPABASE_PUBLISHABLE_KEY),
      serviceRole: Boolean(env.SUPABASE_SERVICE_ROLE_KEY),
      providerEncryption: Boolean(env.SK_PROVIDER_ENCRYPTION_KEY),
      runnerSecret: Boolean(env.SK_RUNNER_SECRET),
    };

    if (checks.serviceRole) {
      try {
        const service = createServiceRoleClient();
        const { error } = await service.from("profiles").select("id", { head: true, count: "exact" });
        checks.database = !error;
      } catch {
        checks.database = false;
      }
    } else {
      checks.database = false;
    }

    const ready = Object.values(checks).every(Boolean);

    return c.json(
      { status: ready ? "ready" : "degraded", checks, timestamp: new Date().toISOString() },
      ready ? 200 : 503,
    );
  });

  app.get("/api/admin/monitoring/summary", async (c) => {
    await requireAdmin(c);
    const service = createServiceRoleClient();

    const [activeRuns, failedMedia, pendingOrders, openIncidents] = await Promise.all([
      service
        .from("agent_runs")
        .select("id", { count: "exact", head: true })
        .in("status", ["queued", "running", "waiting_approval"]),
      service.from("media_jobs").select("id", { count: "exact", head: true }).eq("status", "failed"),
      service
        .from("payment_orders")
        .select("id", { count: "exact", head: true })
        .in("status", ["pending", "redirected"]),
      service
        .from("system_incidents")
        .select("id", { count: "exact", head: true })
        .neq("status", "resolved"),
    ]);

    const failed = [activeRuns.error, failedMedia.error, pendingOrders.error, openIncidents.error].filter(
      Boolean,
    );
    if (failed.length > 0) throw new ApiError(502, "MONITORING_READ_FAILED");

    return c.json({
      summary: {
        activeRuns: activeRuns.count ?? 0,
        failedMediaJobs: failedMedia.count ?? 0,
        pendingPaymentOrders: pendingOrders.count ?? 0,
        openIncidents: openIncidents.count ?? 0,
      },
      generatedAt: new Date().toISOString(),
    });
  });
}
