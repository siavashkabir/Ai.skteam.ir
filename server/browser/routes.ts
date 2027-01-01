/**
 * Routes of the persistent browser module. Every route is signed-in only and passes the same role
 * and plan gate as the rest of the panel. When the browser service or the encryption key is not
 * configured, every action route answers 503 BROWSER_NOT_CONFIGURED with the exact missing names.
 */
import type { Context, Hono } from "hono";
import type { AppEnv } from "../env";
import { ApiError, allow, readBody, requireMember } from "../lib/api";
import { loadSocialEntitlement } from "../social/entitlement";
import {
  browserAccessState,
  browserConfigState,
  isBrowserUuid,
  type BrowserConfigState,
} from "./schema";
import {
  activateSessionTab,
  browserSettingsFromEnv,
  cancelLoginCard,
  clickElement,
  closeBrowserSession,
  completeLoginCard,
  createOrOpenSession,
  fillPageForm,
  getBrowserSession,
  goBack,
  listBrowserSessions,
  listPendingLoginCards,
  listSessionTabs,
  openUrl,
  readPageForm,
  readPageText,
  remoteBrowserEngine,
  scrollPage,
  takeScreenshot,
  typeInField,
  type BrowserEngine,
  type BrowserServiceContext,
} from "./service";

export type BrowserRouteOptions = {
  /** Injected engine for tests; in production the remote HTTP engine is built from the settings. */
  engine?: BrowserEngine;
  /** Injected settings for tests; in production the Worker bindings / process env are read. */
  config?: () => BrowserConfigState;
};

type AccessContext = Awaited<ReturnType<typeof resolveAccess>>;

async function resolveAccess(c: Context<AppEnv>, options: BrowserRouteOptions) {
  const session = await requireMember(c);
  allow(c, `browser:${session.user.id}`, { limit: 120, windowMs: 60_000 });
  const config = options.config ? options.config() : browserConfigState(browserSettingsFromEnv());
  let role: string | null = null;
  try {
    const { data } = await session.client.from("profiles").select("role").eq("id", session.user.id).maybeSingle();
    role = (data as { role?: string | null } | null)?.role ?? null;
  } catch {
    role = null;
  }
  const entitlement = await loadSocialEntitlement(session.client, session.user.id);
  const access = browserAccessState({ role, entitlement, config });
  return { session, config, access };
}

function assertAllowed(access: AccessContext["access"]): void {
  if (access.allowed) return;
  if (access.reason === "NOT_CONFIGURED") {
    throw new ApiError(503, "BROWSER_NOT_CONFIGURED", {}, {
      missing: access.missing,
      message: access.message,
      detail: access.message,
    });
  }
  throw new ApiError(access.reason === "TOKEN_LIMIT_REACHED" ? 402 : 403, access.reason, {}, {
    message: access.message,
  });
}

function buildContext(context: AccessContext, options: BrowserRouteOptions): BrowserServiceContext {
  const { session, config } = context;
  const engine = options.engine ?? (config.configured
    ? remoteBrowserEngine({ baseUrl: config.serviceUrl, token: config.serviceToken })
    : null);
  if (!engine) {
    throw new ApiError(503, "BROWSER_NOT_CONFIGURED", {}, {
      missing: config.missing,
      message: config.message,
      detail: config.message,
    });
  }
  return { client: session.client, ownerId: session.user.id, engine };
}

function sessionIdOf(c: Context<AppEnv>): string {
  const id = c.req.param("id") ?? "";
  if (!isBrowserUuid(id)) throw new ApiError(400, "INVALID_SESSION", {}, { message: "شناسهٔ نشست مرورگر معتبر نیست." });
  return id;
}

export function registerBrowserRoutes(app: Hono<AppEnv>, options: BrowserRouteOptions = {}): void {
  const openContext = async (c: Context<AppEnv>) => {
    const context = await resolveAccess(c, options);
    assertAllowed(context.access);
    return buildContext(context, options);
  };

  // Panel status: always readable for a signed-in member so the panel can show the lock or the
  // exact missing configuration instead of an empty screen.
  app.get("/api/browser/status", async c => {
    const { config, access } = await resolveAccess(c, options);
    return c.json({
      enabled: access.allowed,
      configured: config.configured,
      missing: config.missing,
      message: access.message,
      role: access.role,
      reason: access.reason,
      config: { configured: config.configured, missing: config.missing, message: config.message },
    });
  });

  // ---- Sessions -----------------------------------------------------------------------------------
  app.get("/api/browser/sessions", async c => {
    const ctx = await openContext(c);
    return c.json(await listBrowserSessions(ctx));
  });

  app.post("/api/browser/sessions", async c => {
    const ctx = await openContext(c);
    const body = await readBody(c);
    const result = await createOrOpenSession(ctx, body && typeof body === "object" ? body : {});
    return c.json(result, result.created ? 201 : 200);
  });

  app.get("/api/browser/sessions/:id", async c => {
    const ctx = await openContext(c);
    return c.json(await getBrowserSession(ctx, sessionIdOf(c)));
  });

  app.delete("/api/browser/sessions/:id", async c => {
    const ctx = await openContext(c);
    return c.json(await closeBrowserSession(ctx, sessionIdOf(c)));
  });

  // ---- Page actions: open, read, click, type, scroll, screenshot, form, back, tabs ---------------
  app.post("/api/browser/sessions/:id/open", async c => {
    const ctx = await openContext(c);
    const body = await readBody(c);
    return c.json(await openUrl(ctx, sessionIdOf(c), body && typeof body === "object" ? body : {}));
  });

  app.post("/api/browser/sessions/:id/text", async c => {
    const ctx = await openContext(c);
    const body = await readBody(c);
    return c.json(await readPageText(ctx, sessionIdOf(c), body && typeof body === "object" ? body : {}));
  });

  app.post("/api/browser/sessions/:id/click", async c => {
    const ctx = await openContext(c);
    const body = await readBody(c);
    return c.json(await clickElement(ctx, sessionIdOf(c), body && typeof body === "object" ? body : {}));
  });

  app.post("/api/browser/sessions/:id/type", async c => {
    const ctx = await openContext(c);
    const body = await readBody(c);
    return c.json(await typeInField(ctx, sessionIdOf(c), body && typeof body === "object" ? body : {}));
  });

  app.post("/api/browser/sessions/:id/scroll", async c => {
    const ctx = await openContext(c);
    const body = await readBody(c);
    return c.json(await scrollPage(ctx, sessionIdOf(c), body && typeof body === "object" ? body : {}));
  });

  app.post("/api/browser/sessions/:id/screenshot", async c => {
    const ctx = await openContext(c);
    const body = await readBody(c);
    return c.json(await takeScreenshot(ctx, sessionIdOf(c), body && typeof body === "object" ? body : {}));
  });

  app.get("/api/browser/sessions/:id/form", async c => {
    const ctx = await openContext(c);
    return c.json(await readPageForm(ctx, sessionIdOf(c), {}));
  });

  app.post("/api/browser/sessions/:id/form/fill", async c => {
    const ctx = await openContext(c);
    const body = await readBody(c);
    return c.json(await fillPageForm(ctx, sessionIdOf(c), body && typeof body === "object" ? body : {}));
  });

  app.post("/api/browser/sessions/:id/back", async c => {
    const ctx = await openContext(c);
    return c.json(await goBack(ctx, sessionIdOf(c)));
  });

  app.get("/api/browser/sessions/:id/tabs", async c => {
    const ctx = await openContext(c);
    return c.json(await listSessionTabs(ctx, sessionIdOf(c)));
  });

  app.post("/api/browser/sessions/:id/tabs/:tabId/activate", async c => {
    const ctx = await openContext(c);
    return c.json(await activateSessionTab(ctx, sessionIdOf(c), c.req.param("tabId")));
  });

  // ---- Login cards: the member logs in themselves; no credential passes through these routes -----
  app.get("/api/browser/login-cards", async c => {
    const ctx = await openContext(c);
    return c.json(await listPendingLoginCards(ctx));
  });

  app.post("/api/browser/login-cards/:id/complete", async c => {
    const ctx = await openContext(c);
    const body = await readBody(c);
    return c.json(await completeLoginCard(ctx, c.req.param("id") ?? "", body && typeof body === "object" ? body : {}));
  });

  app.post("/api/browser/login-cards/:id/cancel", async c => {
    const ctx = await openContext(c);
    return c.json(await cancelLoginCard(ctx, c.req.param("id") ?? ""));
  });
}
