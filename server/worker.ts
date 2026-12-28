import { bindEnv, type Env } from "./env";
import { app } from "./app";
import { runScheduledCatalogRefresh } from "./admin";
import { runHealthAlerts } from "./monitoring/healthAlerts";
import { runScheduledUnrestrictedModelCheck } from "./unrestrictedModels";
import { runScheduledModelTestRun } from "./modelTestRuns";
import { runSocialScheduler } from "./social/service";
import { cleanupMediaUploads } from "./social/mediaUploads";
import { cleanupOldJobs } from "./jobRunner";
import { createServiceRoleClient } from "./supabase";
import { pingRenderBackup } from "./renderBackup";

export { app };

/**
 * Cloudflare Worker entry. Static files (the React app) are served by Workers Static Assets;
 * this Worker only receives `/api/*` (see `run_worker_first` in wrangler.toml) and the cron trigger.
 */
export default {
  fetch: app.fetch,
  // Three triggers: every minute for due Instagram/social schedules, every five minutes for the
  // existing health, catalog and background jobs, and every ten minutes for the Render backup
  // watchdog so the free Node service never sleeps.
  async scheduled(event: { cron?: string } | undefined, env: Env, ctx: { waitUntil(promise: Promise<unknown>): void }) {
    bindEnv(env);
    if (event?.cron === "*/10 * * * *") {
      if (env.RENDER_BACKUP_URL?.trim()) {
        ctx.waitUntil(pingRenderBackup(env).catch(() => ({ ok: false })));
      }
      return;
    }
    const svc = createServiceRoleClient();
    if (event?.cron === "*/1 * * * *") {
      if (svc) ctx.waitUntil(runSocialScheduler(svc).catch(() => ({ claimed: 0, published: 0, failed: 0, needsReview: 0 })));
      return;
    }
    // Every five minutes: cheap health checks, one open alert per problem, and the model catalog
    // refresh only when its own daily schedule says it is due.
    ctx.waitUntil(runHealthAlerts().catch(() => ({ opened: 0, closed: 0 })));
    ctx.waitUntil(runScheduledCatalogRefresh());
    // Continue the owner's background model check run (a bounded batch per tick), even when no
    // browser is open. The run row keeps the remaining ids and the progress counters.
    ctx.waitUntil(runScheduledUnrestrictedModelCheck().catch(() => null));
    // Continue a running admin model-test run in the background too, one bounded batch per tick.
    ctx.waitUntil(runScheduledModelTestRun().catch(() => null));
    // Old finished jobs are removed after a week, so the table never grows without a limit.
    if (svc) ctx.waitUntil(cleanupOldJobs(svc).catch(() => 0));
    // Expired, orphan and already-published Instagram upload files are removed here.
    if (svc) ctx.waitUntil(cleanupMediaUploads(svc).catch(() => ({ expired: 0, orphans: 0, deleted: 0 })));
  },
};
