import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Hono } from "hono";
import type { AppEnv } from "../env";
import { env } from "../env";
import { SUBSCRIPTION_REQUIRED_MESSAGE } from "../social/entitlement";
import { BROWSER_SETTING_NAMES, browserConfigState, type BrowserConfigState } from "./schema";
import { registerBrowserRoutes } from "./routes";
import type { BrowserEngine, BrowserPage } from "./service";

const HEX_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";
const USER_C = "33333333-3333-4333-8333-333333333333";
const USER_D = "44444444-4444-4444-8444-444444444444";

type Row = Record<string, any>;
type Seed = Record<string, Row[]>;

const fake = vi.hoisted(() => ({
  users: {} as Record<string, { id: string; client: unknown }>,
}));

vi.mock("../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/api")>();
  return {
    ...actual,
    requireMember: async (c: any) => {
      const header = String(c.req.header("authorization") ?? "");
      const token = header.replace(/^Bearer\s+/i, "").trim();
      const user = fake.users[token];
      if (!user) throw new actual.ApiError(401, "UNAUTHORIZED");
      return { user: { id: user.id }, client: user.client };
    },
  };
});

// ---- Shared in-memory tables with an RLS-like owner filter ------------------------------------------

function makeFakeClient(tables: Seed, viewerId: string) {
  const ownerTables = new Set(["browser_sessions", "browser_site_sessions", "browser_login_cards"]);
  const from = (table: string) => {
    const rows = () => (tables[table] ??= []);
    const state = {
      op: "select",
      payload: undefined as Row | undefined,
      filters: [] as Array<(row: Row) => boolean>,
      orders: [] as Array<{ column: string; ascending: boolean }>,
      limit: null as number | null,
      mode: "many" as "many" | "single" | "maybe",
    };
    if (ownerTables.has(table)) state.filters.push(row => row.owner_id === viewerId);
    const execute = (): unknown => {
      if (state.op === "insert") {
        const next = { ...(state.payload ?? {}) };
        if (!next.id) next.id = crypto.randomUUID();
        if (!next.created_at) next.created_at = new Date().toISOString();
        rows().push(next);
        return state.mode === "many" ? [{ ...next }] : { ...next };
      }
      if (state.op === "update") {
        const changed = rows().filter(row => state.filters.every(filter => filter(row)));
        for (const row of changed) Object.assign(row, state.payload ?? {});
        const copies = changed.map(row => ({ ...row }));
        return state.mode === "many" ? copies : (copies[0] ?? null);
      }
      if (state.op === "upsert") {
        const payload = state.payload ?? {};
        const existing = rows().find(row => table === "browser_site_sessions"
          ? row.owner_id === payload.owner_id && row.site === payload.site
          : Boolean(row.id) && row.id === payload.id);
        if (existing) Object.assign(existing, payload);
        else rows().push({ ...payload });
        const saved = { ...(existing ?? payload) };
        return state.mode === "many" ? [saved] : saved;
      }
      if (state.op === "delete") {
        const removed = rows().filter(row => state.filters.every(filter => filter(row)));
        tables[table] = rows().filter(row => !state.filters.every(filter => filter(row)));
        return removed.map(row => ({ ...row }));
      }
      let result = rows().filter(row => state.filters.every(filter => filter(row)));
      for (const order of state.orders) {
        result = [...result].sort((a, b) => {
          const left = String(a[order.column] ?? "");
          const right = String(b[order.column] ?? "");
          return (left < right ? -1 : left > right ? 1 : 0) * (order.ascending ? 1 : -1);
        });
      }
      if (state.limit !== null) result = result.slice(0, state.limit);
      const copies = result.map(row => ({ ...row }));
      if (state.mode === "single" || state.mode === "maybe") return copies[0] ?? null;
      return copies;
    };
    const run = () => {
      try { return { data: execute(), error: null }; }
      catch (error) { return { data: null, error }; }
    };
    const query: any = {
      select() { return query; },
      insert(payload: Row) { state.op = "insert"; state.payload = payload; return query; },
      update(payload: Row) { state.op = "update"; state.payload = payload; return query; },
      upsert(payload: Row) { state.op = "upsert"; state.payload = payload; return query; },
      delete() { state.op = "delete"; return query; },
      eq(column: string, value: unknown) { state.filters.push(row => row[column] === value); return query; },
      order(column: string, opts?: { ascending?: boolean }) { state.orders.push({ column, ascending: opts?.ascending !== false }); return query; },
      limit(count: number) { state.limit = count; return query; },
      single() { state.mode = "single"; return Promise.resolve(run()); },
      maybeSingle() { state.mode = "maybe"; return Promise.resolve(run()); },
      then(resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) {
        state.mode = "many";
        return Promise.resolve(run()).then(resolve, reject);
      },
    };
    return query;
  };
  return { from } as unknown as SupabaseClient;
}

let tables: Seed = {};
let engine: ReturnType<typeof makeEngine>;

function makeEngine() {
  let login = false;
  let wentBack = false;
  const calls: string[] = [];
  const page = (url: string, title: string, extra: Partial<BrowserPage> = {}): BrowserPage => ({ url, title, ...extra });
  const instance: BrowserEngine = {
    provider: "fake",
    async createSession(input) {
      calls.push("createSession");
      return { id: "engine-session-1", liveViewUrl: "https://live.browser.test/view/1", page: page(input.url ?? "https://site.test/", "Home") };
    },
    async closeSession() { calls.push("closeSession"); },
    async navigate(_id, input) {
      calls.push(`navigate:${input.url}`);
      if (login) return page("https://site.test/login", "Sign in", { hasPasswordField: true });
      return page(input.url, "Page");
    },
    async text() {
      calls.push("text");
      if (login) return { ...page("https://site.test/login", "Sign in", { hasPasswordField: true }), text: "Sign in with password" };
      return { ...page("https://site.test/home", "Home"), text: "Hello from the real page" };
    },
    async click() { calls.push("click"); return page("https://site.test/after-click", "After click"); },
    async type() { calls.push("type"); return page("https://site.test/home", "Home"); },
    async scroll() { calls.push("scroll"); return page("https://site.test/home", "Home"); },
    async screenshot() { calls.push("screenshot"); return { mimeType: "image/png", base64: "iVBORw0KGgo=", width: 800, height: 600 }; },
    async readForm() {
      calls.push("readForm");
      return {
        forms: [{
          selector: "form#profile",
          fields: [
            { selector: "#user", name: "user", type: "text", label: "User", value: "ali" },
            { selector: "input[type=password]", name: "password", type: "password", label: "Password", value: "never-leave-this" },
          ],
        }],
      };
    },
    async fillForm() { calls.push("fillForm"); return page("https://site.test/form-done", "Done"); },
    async back() {
      calls.push("back");
      return { ...page("https://site.test/previous", "Previous"), ...(wentBack ? {} : { wentBack: false }) };
    },
    async cookies() { calls.push("cookies"); return { cookies: [{ name: "sessionid", value: "secret-cookie-value-123", domain: "site.test" }] }; },
  };
  return {
    instance,
    calls,
    setLogin(value: boolean) { login = value; },
  };
}

const READY_CONFIG: BrowserConfigState = browserConfigState({
  BROWSER_SERVICE_URL: "https://browser.test",
  BROWSER_SERVICE_TOKEN: "service-token",
  SK_PROVIDER_ENCRYPTION_KEY: HEX_KEY,
});
const MISSING_CONFIG: BrowserConfigState = browserConfigState({});

function makeApp(config: BrowserConfigState) {
  const app = new Hono<AppEnv>();
  app.onError((error, c) => {
    const known = error as { status?: unknown; code?: unknown; extra?: Record<string, unknown> };
    if (typeof known.status === "number" && typeof known.code === "string") {
      return c.json({ error: known.code, ...(known.extra ?? {}) }, known.status as 400);
    }
    return c.json({ error: "INTERNAL_ERROR" }, 500);
  });
  registerBrowserRoutes(app, { engine: engine.instance, config: () => config });
  return app;
}

async function call(
  app: Hono<AppEnv>,
  path: string,
  options: { token?: string; method?: string; body?: unknown } = {},
) {
  const headers: Record<string, string> = {};
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  const response = await app.request(`https://ai.skteam.ir${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const text = await response.text();
  let json: any = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = null; }
  return { status: response.status, json, text };
}

beforeEach(() => {
  env.SK_PROVIDER_ENCRYPTION_KEY = HEX_KEY;
  engine = makeEngine();
  tables = {
    profiles: [
      { id: USER_A, role: "member" },
      { id: USER_B, role: "super_admin" },
      { id: USER_C, role: "member" },
      { id: USER_D, role: "admin" },
    ],
    instagram_entitlements: [
      { owner_id: USER_A, plan_code: "panel_subscription", status: "active", token_limit: 1000, tokens_used: 5, expires_at: null },
      { owner_id: USER_B, plan_code: "panel_subscription", status: "active", token_limit: 1000, tokens_used: 0, expires_at: null },
      { owner_id: USER_D, plan_code: "panel_subscription", status: "active", token_limit: 10, tokens_used: 10, expires_at: null },
    ],
  };
  fake.users = {
    "token-a": { id: USER_A, client: makeFakeClient(tables, USER_A) },
    "token-b": { id: USER_B, client: makeFakeClient(tables, USER_B) },
    "token-c": { id: USER_C, client: makeFakeClient(tables, USER_C) },
    "token-d": { id: USER_D, client: makeFakeClient(tables, USER_D) },
  };
});

describe("browser routes: access and disabled state", () => {
  it("refuses an anonymous call with 401", async () => {
    const app = makeApp(READY_CONFIG);
    expect((await call(app, "/api/browser/status")).status).toBe(401);
    expect((await call(app, "/api/browser/sessions")).status).toBe(401);
    expect((await call(app, "/api/browser/sessions", { method: "POST", body: { url: "https://site.test/" } })).status).toBe(401);
  });

  it("shows the lock for a member without the panel plan, exactly like the panel", async () => {
    const app = makeApp(READY_CONFIG);
    const status = await call(app, "/api/browser/status", { token: "token-c" });
    expect(status.status).toBe(200);
    expect(status.json).toMatchObject({ enabled: false, configured: true, reason: "SUBSCRIPTION_REQUIRED", role: "member" });
    const create = await call(app, "/api/browser/sessions", { token: "token-c", method: "POST", body: { url: "https://site.test/" } });
    expect(create.status).toBe(403);
    expect(create.json).toMatchObject({ error: "SUBSCRIPTION_REQUIRED", message: SUBSCRIPTION_REQUIRED_MESSAGE });
    const exhausted = await call(app, "/api/browser/sessions", { token: "token-d", method: "POST", body: { url: "https://site.test/" } });
    expect(exhausted.status).toBe(402);
    expect(exhausted.json.error).toBe("TOKEN_LIMIT_REACHED");
  });

  it("disables every action route with the exact missing names when settings are absent", async () => {
    const app = makeApp(MISSING_CONFIG);
    const status = await call(app, "/api/browser/status", { token: "token-a" });
    expect(status.status).toBe(200);
    expect(status.json).toMatchObject({ enabled: false, configured: false, reason: "NOT_CONFIGURED", missing: [...BROWSER_SETTING_NAMES] });
    expect(status.json.message).toContain("SK_PROVIDER_ENCRYPTION_KEY");
    for (const [method, path, body] of [
      ["GET", "/api/browser/sessions", undefined],
      ["POST", "/api/browser/sessions", { url: "https://site.test/" }],
      ["POST", "/api/browser/sessions/11111111-1111-4111-8111-111111111111/open", { url: "https://site.test/" }],
      ["GET", "/api/browser/login-cards", undefined],
    ] as const) {
      const response = await call(app, path, { token: "token-a", method, body });
      expect(response.status, path).toBe(503);
      expect(response.json.error, path).toBe("BROWSER_NOT_CONFIGURED");
      expect(response.json.missing, path).toEqual([...BROWSER_SETTING_NAMES]);
      expect(response.json.message, path).toContain("BROWSER_SERVICE_URL");
    }
  });
});

describe("browser routes: real panel flow", () => {
  it("runs open, read, click, type, scroll, screenshot, form, back, tabs and login card through HTTP", async () => {
    const app = makeApp(READY_CONFIG);

    const created = await call(app, "/api/browser/sessions", { token: "token-a", method: "POST", body: { url: "https://site.test/home" } });
    expect(created.status).toBe(201);
    const sessionId = created.json.session.id as string;
    expect(created.json.session).toMatchObject({ site: "site.test", status: "active", currentUrl: "https://site.test/home" });
    expect(created.json.session.tabs).toHaveLength(1);
    expect(created.text).not.toContain("engine-session-1");
    expect(created.text).not.toContain("secret-cookie-value-123");

    const list = await call(app, "/api/browser/sessions", { token: "token-a" });
    expect(list.status).toBe(200);
    expect(list.json.sessions).toHaveLength(1);
    const single = await call(app, `/api/browser/sessions/${sessionId}`, { token: "token-a" });
    expect(single.status).toBe(200);
    expect(single.json.session.id).toBe(sessionId);

    const newTab = await call(app, `/api/browser/sessions/${sessionId}/open`, { token: "token-a", method: "POST", body: { url: "https://site.test/second", newTab: true } });
    expect(newTab.status).toBe(200);
    expect(newTab.json.session.tabs).toHaveLength(2);
    const firstTabId = newTab.json.session.tabs[0].id as string;
    const secondTabId = newTab.json.session.tabs[1].id as string;

    const wrongSite = await call(app, `/api/browser/sessions/${sessionId}/open`, { token: "token-a", method: "POST", body: { url: "https://other.test/" } });
    expect(wrongSite.status).toBe(400);
    expect(wrongSite.json.error).toBe("SITE_MISMATCH");

    const text = await call(app, `/api/browser/sessions/${sessionId}/text`, { token: "token-a", method: "POST", body: {} });
    expect(text.status).toBe(200);
    expect(text.json.page.text).toBe("Hello from the real page");

    const click = await call(app, `/api/browser/sessions/${sessionId}/click`, { token: "token-a", method: "POST", body: { selector: "a.next" } });
    expect(click.status).toBe(200);
    expect(click.json.page.url).toBe("https://site.test/after-click");

    const typed = await call(app, `/api/browser/sessions/${sessionId}/type`, { token: "token-a", method: "POST", body: { selector: "#search", text: "hello" } });
    expect(typed.status).toBe(200);
    const passwordType = await call(app, `/api/browser/sessions/${sessionId}/type`, { token: "token-a", method: "POST", body: { selector: "#password", text: "hunter2" } });
    expect(passwordType.status).toBe(403);
    expect(passwordType.json.error).toBe("SENSITIVE_FIELD_BLOCKED");
    expect(passwordType.text).not.toContain("hunter2");

    const scroll = await call(app, `/api/browser/sessions/${sessionId}/scroll`, { token: "token-a", method: "POST", body: { direction: "down", amount: 500 } });
    expect(scroll.status).toBe(200);

    const shot = await call(app, `/api/browser/sessions/${sessionId}/screenshot`, { token: "token-a", method: "POST", body: {} });
    expect(shot.status).toBe(200);
    expect(shot.json.screenshot).toMatchObject({ mimeType: "image/png", base64: "iVBORw0KGgo=" });

    const form = await call(app, `/api/browser/sessions/${sessionId}/form`, { token: "token-a" });
    expect(form.status).toBe(200);
    expect(form.text).not.toContain("never-leave-this");
    const passwordField = form.json.form.forms[0].fields.find((field: any) => field.type === "password");
    expect(passwordField.value).toBeNull();

    const filled = await call(app, `/api/browser/sessions/${sessionId}/form/fill`, { token: "token-a", method: "POST", body: { fields: [{ selector: "#user", value: "ali" }] } });
    expect(filled.status).toBe(200);
    expect(filled.json.page.url).toBe("https://site.test/form-done");

    const tabs = await call(app, `/api/browser/sessions/${sessionId}/tabs`, { token: "token-a" });
    expect(tabs.status).toBe(200);
    expect(tabs.json.tabs).toHaveLength(2);
    const activated = await call(app, `/api/browser/sessions/${sessionId}/tabs/${secondTabId}/activate`, { token: "token-a", method: "POST" });
    expect(activated.status).toBe(200);
    expect(activated.json.tabId).toBe(secondTabId);
    const back = await call(app, `/api/browser/sessions/${sessionId}/back`, { token: "token-a", method: "POST" });
    expect(back.status).toBe(200);
    expect(back.json.switchedTab).toBe(true);
    expect(back.json.tabId).toBe(firstTabId);

    // Login wall: the card is sent to the member; no credential is accepted over the API.
    engine.setLogin(true);
    const wall = await call(app, `/api/browser/sessions/${sessionId}/open`, { token: "token-a", method: "POST", body: { url: "https://site.test/login" } });
    expect(wall.status).toBe(200);
    expect(wall.json.loginRequired).toBe(true);
    const cardId = wall.json.loginCard.id as string;
    expect(wall.json.loginCard.kind).toBe("browser_login");
    expect(wall.json.loginCard.liveViewUrl).toBeTruthy();
    const cards = await call(app, "/api/browser/login-cards", { token: "token-a" });
    expect(cards.status).toBe(200);
    expect(cards.json.cards.map((card: any) => card.id)).toContain(cardId);

    const rejected = await call(app, `/api/browser/login-cards/${cardId}/complete`, { token: "token-a", method: "POST", body: { password: "hunter2" } });
    expect(rejected.status).toBe(400);
    expect(rejected.json.error).toBe("CREDENTIALS_NOT_ACCEPTED");
    const stillLocked = await call(app, `/api/browser/login-cards/${cardId}/complete`, { token: "token-a", method: "POST", body: {} });
    expect(stillLocked.status).toBe(409);
    expect(stillLocked.json.error).toBe("LOGIN_NOT_COMPLETED");

    engine.setLogin(false);
    const complete = await call(app, `/api/browser/login-cards/${cardId}/complete`, { token: "token-a", method: "POST", body: {} });
    expect(complete.status).toBe(200);
    expect(complete.json.card.status).toBe("completed");
    expect(complete.json.storedCookies).toBe(1);
    expect(complete.text).not.toContain("secret-cookie-value-123");
    const cardsAfter = await call(app, "/api/browser/login-cards", { token: "token-a" });
    expect(cardsAfter.json.cards).toEqual([]);

    // Another user (even the owner) cannot read or drive this member's session.
    const otherGet = await call(app, `/api/browser/sessions/${sessionId}`, { token: "token-b" });
    expect(otherGet.status).toBe(404);
    expect(otherGet.json.error).toBe("BROWSER_SESSION_NOT_FOUND");
    const otherDrive = await call(app, `/api/browser/sessions/${sessionId}/text`, { token: "token-b", method: "POST", body: {} });
    expect(otherDrive.status).toBe(404);

    const closed = await call(app, `/api/browser/sessions/${sessionId}`, { token: "token-a", method: "DELETE" });
    expect(closed.status).toBe(200);
    expect(closed.json.closed).toBe(true);
    const afterClose = await call(app, `/api/browser/sessions/${sessionId}`, { token: "token-a" });
    expect(afterClose.status).toBe(200);
    expect(afterClose.json.session.status).toBe("closed");
    const driveClosed = await call(app, `/api/browser/sessions/${sessionId}/text`, { token: "token-a", method: "POST", body: {} });
    expect(driveClosed.status).toBe(409);
    expect(driveClosed.json.error).toBe("BROWSER_SESSION_CLOSED");
  });

  it("rejects credential fields on session creation and invalid ids", async () => {
    const app = makeApp(READY_CONFIG);
    const withPassword = await call(app, "/api/browser/sessions", { token: "token-a", method: "POST", body: { url: "https://site.test/", password: "hunter2" } });
    expect(withPassword.status).toBe(400);
    expect(withPassword.json.error).toBe("CREDENTIALS_NOT_ACCEPTED");
    expect(withPassword.text).not.toContain("hunter2");
    const badId = await call(app, "/api/browser/sessions/not-a-uuid", { token: "token-a" });
    expect(badId.status).toBe(400);
    expect(badId.json.error).toBe("INVALID_SESSION");
  });
});
