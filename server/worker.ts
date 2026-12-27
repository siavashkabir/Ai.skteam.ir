import { Hono } from "hono";
import { createClient } from "@libsql/client/web";
import { bindEnv, type AppEnv, type Env } from "./env";
import { allow, clientIp } from "./lib/api";
import { registerAccountRoutes } from "./account";
import { registerAdminRoutes, runScheduledCatalogRefresh } from "./admin";
import { requireOwner } from "./lib/api";
import { adminAllowedPath } from "./lib/roles";
import { readMediaHealthCache } from "./media/mediaHealth";
import { registerChatRoutes } from "./chat";
import { registerChatToolRoutes } from "./tools/chatToolRoutes";
import { registerDataRoutes } from "./data";
import { registerJobRoutes } from "./jobs";
import { registerFileRoutes } from "./files";
import { registerPersonaRoutes } from "./personas";
import { registerRouterAdminRoutes } from "./routerAdmin";
import { registerAdminEnhancementRoutes } from "./adminEnhancements";
import { registerAdminConsoleRoutes } from "./adminConsoleRoutes";
import { registerModelCatalogRoutes } from "./modelCatalog";
import { registerAdminHealthRoutes } from "./healthRoutes";
import { registerSmokeRoutes } from "./smokeRoutes";
import { registerGithubRoutes } from "./integrations/githubRoutes";
import { registerLocalModelRoutes } from "./localModelRoutes";
import { registerCodingRoutes } from "./coding/codingRoutes";
import { registerCodingAgentRoutes } from "./coding/agentRoutes";
import { registerTursoRoutes } from "./coding/tursoRoutes";
import { APP_VERSION } from "./lib/version";
import { registerProviderDetectRoutes } from "./providers/detectRoutes";
import { registerRunRoutes } from "./runRoutes";
import { registerAgentRoutes } from "./agent/agentRoutes";
import { registerBillingRoutes } from "./billing/billingRoutes";
import { registerVoiceRoutes } from "./voice/voiceRoutes";
import { registerTranscribeRoutes } from "./voice/transcribeRoutes";
import { registerMediaRoutes } from "./media/mediaRoutes";
import { registerMediaWorkerRoutes } from "./media/mediaWorkerRoutes";
import { registerPaymentRoutes } from "./payments/paymentRoutes";
import { registerTeamRoutes } from "./teams/teamRoutes";
import { registerMonitoringRoutes } from "./monitoring/monitoringRoutes";
import { runHealthAlerts } from "./monitoring/healthAlerts";
import { registerInviteRoutes } from "./inviteRoutes";
import { registerMediaProviderRoutes } from "./media/mediaProviderRoutes";
import { registerAdminModelTestRoutes } from "./adminModelTest";
import { registerModelTestRoutes } from "./modelTestRoutes";
import { registerUnrestrictedModelRoutes, runScheduledUnrestrictedModelCheck } from "./unrestrictedModels";
import { runScheduledModelTestRun } from "./modelTestRuns";
import { registerPushRoutes } from "./push/pushRoutes";
import { registerSearchRoutes } from "./searchRoutes";
import { registerSessionRoutes } from "./sessionRoutes";
import { registerBackupRoutes } from "./backupRoutes";
import { registerShareRoutes } from "./shareRoutes";
import { registerDownloadRoutes } from "./downloadRoutes";
import { registerMemoryRoutes } from "./memoryRoutes";
import { registerSocialRoutes } from "./social/routes";
import { runSocialScheduler } from "./social/service";
import { cleanupMediaUploads } from "./social/mediaUploads";
import { cacheInvalidate, setTursoFactory, type SqlRunner } from "./turso";
import { cleanupOldJobs } from "./jobRunner";
import { createServiceRoleClient } from "./supabase";

/**
 * Cloudflare Worker entry. Static files (the React app) are served by Workers Static Assets;
 * this Worker only receives `/api/*` (see `run_worker_first` in wrangler.toml) and the cron trigger.
 */
// Turso over HTTP (Edge-compatible). Optional: without TURSO_* variables logging and caching are skipped.
setTursoFactory((url, authToken) => createClient({ url, authToken }) as unknown as SqlRunner);

const app = new Hono<AppEnv>();
export { app };

app.use("*", async (c, next) => {
  bindEnv(c.env);
  await next();
});

// The Android app calls this Worker from https://localhost, so those origins need CORS.
// No wildcard, no credentials (the token travels in the Authorization header).
const CORS_ORIGINS = new Set(["https://ai.skteam.ir", "https://localhost", "capacitor://localhost"]);
app.use("*", async (c, next) => {
  const origin = c.req.header("origin");
  const path = new URL(c.req.url).pathname;
  const allowed = typeof origin === "string"
    && CORS_ORIGINS.has(origin)
    && !path.startsWith("/api/internal/")
    && !path.startsWith("/api/payments/callback");
  if (allowed) {
    c.header("Access-Control-Allow-Origin", origin);
    c.header("Vary", "Origin");
    c.header("Access-Control-Allow-Headers", "authorization,content-type");
    c.header("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
    c.header("Access-Control-Max-Age", "600");
  }
  if (allowed && c.req.method === "OPTIONS") return c.body(null, 204);
  await next();
});

// Cheap first line of defence before any authentication. (Per Worker instance; add a Cloudflare
// rate-limiting rule in the dashboard for a limit that is shared across all instances.)
app.use("/api/*", async (c, next) => {
  allow(c, `global:${clientIp(c)}`, { limit: 1200, windowMs: 60_000 });
  await next();
  c.header("X-Content-Type-Options", "nosniff");
  if (!c.res.headers.has("Cache-Control")) c.header("Cache-Control", "no-store");
});

// The admin API is split: orders, credit and the inbox belong to an admin; model providers, keys,
// routing, prompts, model tests and backup belong to the owner (super_admin) alone.
app.use("/api/admin/*", async (c, next) => {
  const path = new URL(c.req.url).pathname;
  if (!adminAllowedPath(path)) await requireOwner(c);
  await next();
});

// Any change made by an admin (providers, keys, prompts, routing, billing) drops the cached runtime config.
app.use("/api/admin/*", async (c, next) => {
  await next();
  if (c.req.method !== "GET" && c.res.status < 300) c.executionCtx.waitUntil(cacheInvalidate("runtime:"));
});

// Public liveness summary: status and version only. Every other fact needs a token.
app.get("/api/health", async c => {
  c.header("Cache-Control", "public, max-age=60");
  // The media line is the last REAL media check; "unknown" is honest before one runs.
  const media = await readMediaHealthCache();
  return c.json({ status: "ok", version: APP_VERSION, media: media?.state ?? "unknown" });
});
registerAccountRoutes(app);
registerSmokeRoutes(app);
registerGithubRoutes(app);
registerLocalModelRoutes(app);
registerCodingRoutes(app);
registerCodingAgentRoutes(app);
registerTursoRoutes(app);
registerChatRoutes(app);
registerChatToolRoutes(app);
registerDataRoutes(app);
registerAdminRoutes(app);
registerJobRoutes(app);
registerFileRoutes(app);
registerPersonaRoutes(app);
registerRouterAdminRoutes(app);
registerAdminEnhancementRoutes(app);
registerAdminConsoleRoutes(app);
registerModelCatalogRoutes(app);
registerProviderDetectRoutes(app);
registerRunRoutes(app);
registerAgentRoutes(app);
registerBillingRoutes(app);
registerVoiceRoutes(app);
registerTranscribeRoutes(app);
registerMediaRoutes(app);
registerMediaWorkerRoutes(app);
registerMediaProviderRoutes(app);
registerAdminModelTestRoutes(app);
registerModelTestRoutes(app);
registerUnrestrictedModelRoutes(app);
registerInviteRoutes(app);
registerPaymentRoutes(app);
registerTeamRoutes(app);
registerMonitoringRoutes(app);
registerPushRoutes(app);
registerSearchRoutes(app);
registerSessionRoutes(app);
registerBackupRoutes(app);
registerShareRoutes(app);
registerDownloadRoutes(app);
registerMemoryRoutes(app);
registerSocialRoutes(app);
// Registered last so it can see every route above it.
registerAdminHealthRoutes(app);

// `/api/v1/<name>` is the stable path for mobile clients; it maps to the same handlers as `/api/<name>`.
for (const name of ["profile", "workspaces", "inbox", "usage", "orders", "packages"]) {
  app.all(`/api/v1/${name}/*`, c => app.fetch(new Request(new URL(c.req.path.replace("/api/v1/", "/api/") + new URL(c.req.url).search, c.req.url), c.req.raw), c.env, c.executionCtx));
  app.all(`/api/v1/${name}`, c => app.fetch(new Request(new URL(`/api/${name}` + new URL(c.req.url).search, c.req.url), c.req.raw), c.env, c.executionCtx));
}

app.notFound(c => c.json({ error: "NOT_FOUND" }, 404));

app.onError((error, c) => {
  const known = error as { status?: unknown; code?: unknown; headers?: Record<string, string>; extra?: Record<string, unknown> };
  if (typeof known.status === "number" && typeof known.code === "string") {
    for (const [key, value] of Object.entries(known.headers ?? {})) c.header(key, value);
    return c.json({ error: known.code, ...(known.extra ?? {}) }, known.status as 400);
  }
  console.error("[Worker] Unhandled error:", error instanceof Error ? error.message : "unknown error");
  return c.json({ error: "INTERNAL_ERROR" }, 500);
});

export default {
  fetch: app.fetch,
  // Two triggers: every minute for due Instagram/social schedules, every five minutes for the
  // existing health, catalog and background jobs.
  async scheduled(event: { cron?: string } | undefined, env: Env, ctx: { waitUntil(promise: Promise<unknown>): void }) {
    bindEnv(env);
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
