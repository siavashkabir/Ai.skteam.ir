import type { Hono } from "hono";
import type { AppEnv } from "../env";
import { env } from "../env";
import { ApiError, requireAdmin } from "../lib/api";
import { createServiceRoleClient } from "../supabase";

export const MONITORING_STALE_AFTER_HOURS = 24;

export function splitActionableCount(total: number, recent: number): { actionable: number; stale: number } {
  const actionable = Math.min(Math.max(Math.trunc(recent), 0), Math.max(Math.trunc(total), 0));
  const stale = Math.max(Math.trunc(total) - actionable, 0);
  return { actionable, stale };
}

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
    const actionableSince = new Date(Date.now() - MONITORING_STALE_AFTER_HOURS * 60 * 60 * 1000).toISOString();

    const [activeRuns, failedMedia, actionableFailedMedia, pendingOrders, actionablePendingOrders, openIncidents] = await Promise.all([
      service
        .from("agent_runs")
        .select("id", { count: "exact", head: true })
        .in("status", ["queued", "running", "waiting_approval"]),
      service.from("media_jobs").select("id", { count: "exact", head: true }).eq("status", "failed"),
      service.from("media_jobs").select("id", { count: "exact", head: true }).eq("status", "failed").gte("created_at", actionableSince),
      service
        .from("payment_orders")
        .select("id", { count: "exact", head: true })
        .in("status", ["pending", "redirected"]),
      service
        .from("payment_orders")
        .select("id", { count: "exact", head: true })
        .in("status", ["pending", "redirected"])
        .gte("created_at", actionableSince),
      service
        .from("system_incidents")
        .select("id", { count: "exact", head: true })
        .neq("status", "resolved"),
    ]);

    const failed = [activeRuns.error, failedMedia.error, actionableFailedMedia.error, pendingOrders.error, actionablePendingOrders.error, openIncidents.error].filter(
      Boolean,
    );
    if (failed.length > 0) throw new ApiError(502, "MONITORING_READ_FAILED");

    const mediaCounts = splitActionableCount(failedMedia.count ?? 0, actionableFailedMedia.count ?? 0);
    const paymentCounts = splitActionableCount(pendingOrders.count ?? 0, actionablePendingOrders.count ?? 0);
    return c.json({
      summary: {
        activeRuns: activeRuns.count ?? 0,
        failedMediaJobs: failedMedia.count ?? 0,
        actionableFailedMediaJobs: mediaCounts.actionable,
        staleFailedMediaJobs: mediaCounts.stale,
        pendingPaymentOrders: pendingOrders.count ?? 0,
        actionablePendingPaymentOrders: paymentCounts.actionable,
        stalePendingPaymentOrders: paymentCounts.stale,
        openIncidents: openIncidents.count ?? 0,
      },
      staleAfterHours: MONITORING_STALE_AFTER_HOURS,
      generatedAt: new Date().toISOString(),
    });
  });
}
