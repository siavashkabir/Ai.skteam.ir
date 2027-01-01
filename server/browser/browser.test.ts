import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { env } from "../env";
import { decryptSecret, encryptSecret } from "../providerSecrets";
import { entitlementState, SUBSCRIPTION_REQUIRED_MESSAGE } from "../social/entitlement";
import {
  BROWSER_LIMITS,
  BROWSER_MESSAGES,
  BROWSER_SETTING_NAMES,
  applyPageToTabs,
  browserAccessState,
  browserConfigState,
  containsCredentialFields,
  detectsLoginWall,
  isSensitiveSelector,
  normalizeBrowserUrl,
  normalizeClickInput,
  normalizeFormFillInput,
  normalizeFormReadInput,
  normalizeOpenInput,
  normalizeScreenshotInput,
  normalizeScrollInput,
  normalizeTabId,
  normalizeTabs,
  normalizeTextInput,
  normalizeTypeInput,
  previousTab,
  publicLoginCard,
  publicPage,
  type BrowserTab,
} from "./schema";
import {
  BrowserEngineError,
  activateSessionTab,
  browserSiteAad,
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
  loadSiteState,
  openUrl,
  readPageForm,
  readPageText,
  remoteBrowserEngine,
  saveSiteState,
  scrollPage,
  takeScreenshot,
  typeInField,
  type BrowserEngine,
  type BrowserPage,
  type BrowserServiceContext,
} from "./service";

const HEX_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const OWNER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

beforeEach(() => {
  env.SK_PROVIDER_ENCRYPTION_KEY = HEX_KEY;
});

// ---- In-memory Supabase fake (RLS-like owner visibility when viewerId is given) ---------------------

type Row = Record<string, any>;
type Seed = Record<string, Row[]>;

function fakeClient(seed: Seed = {}, options: { viewerId?: string } = {}) {
  const tables: Record<string, Row[]> = {};
  for (const [name, rows] of Object.entries(seed)) tables[name] = rows.map(row => ({ ...row }));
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
    if (options.viewerId && ownerTables.has(table)) state.filters.push(row => row.owner_id === options.viewerId);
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
      if (state.op === "delete") {
        const removed = rows().filter(row => state.filters.every(filter => filter(row)));
        tables[table] = rows().filter(row => !state.filters.every(filter => filter(row)));
        const copies = removed.map(row => ({ ...row }));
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
  return { client: { from } as unknown as SupabaseClient, tables };
}

const COOKIES = [{ name: "sessionid", value: "secret-cookie-value-123", domain: "site.test", path: "/" }];

function fakeEngine() {
  const calls: Array<{ method: string; args: unknown[] }> = [];
  let cookieState: unknown[] = [...COOKIES];
  let nextPage: BrowserPage | null = null;
  let textPage: (BrowserPage & { text: string }) | null = null;
  let wentBack = true;
  let typePasswordField = false;

  const basePage = (url: string, title: string, extra: Partial<BrowserPage> = {}): BrowserPage => ({ url, title, ...extra });
  const engine: BrowserEngine = {
    provider: "fake",
    async createSession(input) {
      calls.push({ method: "createSession", args: [input] });
      return {
        id: "engine-session-1",
        liveViewUrl: "https://live.browser.test/view/1",
        page: nextPage ?? basePage(input.url ?? "https://site.test/", "Home"),
      };
    },
    async closeSession(id) { calls.push({ method: "closeSession", args: [id] }); },
    async navigate(id, input) {
      calls.push({ method: "navigate", args: [id, input] });
      return nextPage ?? basePage(input.url, "Page");
    },
    async text(id, input) {
      calls.push({ method: "text", args: [id, input] });
      if (textPage) return textPage;
      if (nextPage) return { ...nextPage, text: nextPage.text ?? "Page text" };
      return { ...basePage("https://site.test/home", "Home"), text: "Hello from the real page" };
    },
    async click(id, input) {
      calls.push({ method: "click", args: [id, input] });
      return nextPage ?? basePage("https://site.test/after-click", "After click");
    },
    async type(id, input) {
      calls.push({ method: "type", args: [id, input] });
      return { ...(nextPage ?? basePage("https://site.test/home", "Home")), ...(typePasswordField ? { passwordField: true } : {}) };
    },
    async scroll(id, input) {
      calls.push({ method: "scroll", args: [id, input] });
      return nextPage ?? basePage("https://site.test/home", "Home");
    },
    async screenshot(id, input) {
      calls.push({ method: "screenshot", args: [id, input] });
      return { mimeType: "image/png", base64: "iVBORw0KGgo=", width: 800, height: 600 };
    },
    async readForm(id, input) {
      calls.push({ method: "readForm", args: [id, input] });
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
    async fillForm(id, input) {
      calls.push({ method: "fillForm", args: [id, input] });
      return nextPage ?? basePage("https://site.test/form-done", "Done");
    },
    async back(id) {
      calls.push({ method: "back", args: [id] });
      return { ...(nextPage ?? basePage("https://site.test/previous", "Previous")), ...(wentBack ? {} : { wentBack: false }) };
    },
    async cookies(id) {
      calls.push({ method: "cookies", args: [id] });
      return { cookies: cookieState };
    },
  };
  return {
    engine,
    calls,
    setCookies(next: unknown[]) { cookieState = next; },
    setNextPage(page: BrowserPage | null) { nextPage = page; },
    setTextPage(page: (BrowserPage & { text: string }) | null) { textPage = page; },
    setWentBack(value: boolean) { wentBack = value; },
    setTypePasswordField(value: boolean) { typePasswordField = value; },
  };
}

function ctxFor(client: SupabaseClient, engine: BrowserEngine, ownerId = OWNER): BrowserServiceContext {
  return { client, ownerId, engine, now: () => Date.UTC(2027, 0, 1, 12, 0, 0) };
}

// ---- Schema ----------------------------------------------------------------------------------------

describe("browser schema and URL safety", () => {
  it("accepts only public http/https URLs and keeps the site key to host+port", () => {
    expect(normalizeBrowserUrl("https://Example.com/login?next=1")).toEqual({ ok: true, url: "https://example.com/login?next=1", site: "example.com" });
    expect(normalizeBrowserUrl("http://example.com:8080/a")).toMatchObject({ ok: true, site: "example.com:8080" });
    for (const bad of ["ftp://example.com/file", "javascript:alert(1)", "file:///etc/passwd", "data:text/html,hi"]) {
      expect(normalizeBrowserUrl(bad), bad).toMatchObject({ ok: false, code: "INVALID_URL" });
    }
    for (const local of ["http://localhost:3000/", "http://127.0.0.1/", "http://10.0.0.8/", "http://192.168.1.5/", "http://172.20.1.1/", "http://169.254.169.254/", "http://[::1]/", "http://printer.local/", "http://intranet/"]) {
      expect(normalizeBrowserUrl(local), local).toMatchObject({ ok: false, code: "URL_NOT_ALLOWED" });
    }
    expect(normalizeBrowserUrl("https://user:pass@example.com/")).toMatchObject({ ok: false, code: "INVALID_URL" });
    expect(normalizeBrowserUrl("")).toMatchObject({ ok: false, code: "INVALID_URL" });
    expect(normalizeBrowserUrl(`https://example.com/${"a".repeat(BROWSER_LIMITS.maxUrlLength)}`)).toMatchObject({ ok: false, code: "INVALID_URL" });
  });

  it("validates typing, clicking, scrolling, screenshot and tab inputs", () => {
    expect(normalizeTypeInput({ selector: "#search", text: "hello", submit: true })).toEqual({ ok: true, value: { selector: "#search", text: "hello", submit: true } });
    expect(normalizeTypeInput({ selector: "#password", text: "secret" })).toMatchObject({ ok: false, code: "SENSITIVE_FIELD_BLOCKED" });
    expect(normalizeTypeInput({ selector: "input[name=otp]", text: "123456" })).toMatchObject({ ok: false, code: "SENSITIVE_FIELD_BLOCKED" });
    expect(normalizeTypeInput({ selector: "#search", text: "" })).toMatchObject({ ok: false, code: "TEXT_REQUIRED" });
    expect(isSensitiveSelector("#user")).toBe(false);
    expect(isSensitiveSelector("input[autocomplete=one-time-code]")).toBe(true);

    expect(normalizeClickInput({ selector: "button.next" })).toEqual({ ok: true, value: { selector: "button.next" } });
    expect(normalizeClickInput({ text: "ادامه" })).toEqual({ ok: true, value: { text: "ادامه" } });
    expect(normalizeClickInput({})).toMatchObject({ ok: false, code: "CLICK_TARGET_REQUIRED" });
    expect(normalizeClickInput({ selector: "a", text: "b" })).toMatchObject({ ok: false, code: "INVALID_CLICK" });

    expect(normalizeScrollInput({ direction: "up", amount: 300 })).toEqual({ ok: true, value: { direction: "up", amount: 300 } });
    expect(normalizeScrollInput({})).toEqual({ ok: true, value: { direction: "down", amount: BROWSER_LIMITS.defaultScrollAmount } });
    expect(normalizeScrollInput({ direction: "left" })).toMatchObject({ ok: false, code: "INVALID_SCROLL" });
    expect(normalizeScrollInput({ amount: 0 })).toMatchObject({ ok: false, code: "INVALID_SCROLL" });

    expect(normalizeScreenshotInput({ fullPage: true })).toEqual({ ok: true, value: { fullPage: true } });
    expect(normalizeTextInput({ maxChars: 500 })).toEqual({ ok: true, value: { maxChars: 500 } });
    expect(normalizeTextInput({ maxChars: 50 })).toMatchObject({ ok: false, code: "INVALID_TEXT_LIMIT" });
    expect(normalizeTabId("tab_abc123")).toEqual({ ok: true, value: "tab_abc123" });
    expect(normalizeTabId("bad tab!")).toMatchObject({ ok: false, code: "INVALID_TAB" });
    expect(normalizeOpenInput({ url: "https://example.com/", newTab: true })).toMatchObject({ ok: true, value: { site: "example.com", newTab: true } });
  });

  it("validates forms and never allows a password field to be filled", () => {
    expect(normalizeFormReadInput({ formSelector: "form#profile" })).toEqual({ ok: true, value: { formSelector: "form#profile" } });
    expect(normalizeFormReadInput({})).toEqual({ ok: true, value: {} });
    expect(normalizeFormFillInput({ fields: [{ selector: "#user", value: "ali" }] })).toEqual({ ok: true, value: { fields: [{ selector: "#user", value: "ali" }], submit: false } });
    expect(normalizeFormFillInput({ fields: [{ selector: "#password", value: "x" }] })).toMatchObject({ ok: false, code: "SENSITIVE_FIELD_BLOCKED" });
    expect(normalizeFormFillInput({ fields: [] })).toMatchObject({ ok: false, code: "FORM_FIELDS_REQUIRED" });
    const tooMany = Array.from({ length: BROWSER_LIMITS.maxFormFields + 1 }, (_, index) => ({ selector: `#f${index}`, value: "v" }));
    expect(normalizeFormFillInput({ fields: tooMany })).toMatchObject({ ok: false, code: "FORM_TOO_LARGE" });
  });

  it("rejects password, 2FA, cookie and token fields in request bodies", () => {
    for (const body of [{ password: "x" }, { code: "123456" }, { otp: "1" }, { twoFactorCode: "9" }, { cookies: "a=b" }, { sessionId: "s" }, { nested: { access_token: "t" } }, [{ verificationCode: "3" }]]) {
      expect(containsCredentialFields(body), JSON.stringify(body)).toBe(true);
    }
    for (const body of [{ url: "https://example.com" }, { selector: "#user", text: "ali" }, { fields: [{ selector: "#user", value: "ali" }] }, {}]) {
      expect(containsCredentialFields(body), JSON.stringify(body)).toBe(false);
    }
  });

  it("detects a login wall from a password field, login URL or explicit engine flag", () => {
    expect(detectsLoginWall({ loginRequired: true })).toBe(true);
    expect(detectsLoginWall({ url: "https://site.test/login", title: "Sign in", hasPasswordField: true })).toBe(true);
    expect(detectsLoginWall({ url: "https://site.test/account/login", title: "ورود", text: "رمز عبور", hasPasswordField: true })).toBe(true);
    expect(detectsLoginWall({ url: "https://site.test/", title: "Home", text: "Welcome", hasPasswordField: false })).toBe(false);
    expect(detectsLoginWall({ url: "https://site.test/", title: "Shop", text: "log in for offers", hasPasswordField: false })).toBe(false);
  });

  it("keeps tabs bounded and returns to the previous tab", () => {
    const nowIso = "2027-01-01T12:00:00.000Z";
    let state = applyPageToTabs([], null, { url: "https://site.test/a", title: "A" }, "new", nowIso);
    expect(state.tabs).toHaveLength(1);
    const firstId = state.activeTabId;
    state = applyPageToTabs(state.tabs, firstId, { url: "https://site.test/b", title: "B" }, "replace", nowIso);
    expect(state.tabs[0]).toMatchObject({ url: "https://site.test/b", title: "B" });
    state = applyPageToTabs(state.tabs, firstId, { url: "https://site.test/c", title: "C" }, "new", nowIso);
    expect(state.tabs).toHaveLength(2);
    expect(previousTab(state.tabs, state.activeTabId)?.id).toBe(firstId);
    expect(previousTab(state.tabs, firstId)).toBeNull();
    const many: BrowserTab[] = Array.from({ length: BROWSER_LIMITS.maxTabs + 5 }, (_, i) => ({ id: `tab_${i}`, url: `https://site.test/${i}`, title: "t", createdAt: nowIso }));
    expect(normalizeTabs(many)).toHaveLength(BROWSER_LIMITS.maxTabs);
    expect(normalizeTabs("junk")).toEqual([]);
  });

  it("exposes only safe fields for pages and login cards", () => {
    const page = publicPage({ url: "https://site.test/", title: "Home", text: "hi", loginRequired: true });
    expect(page).toEqual({ url: "https://site.test/", title: "Home", text: "hi", loginRequired: true });
    const card = publicLoginCard({
      id: "card-1", session_id: "s", site: "site.test", login_url: "https://site.test/login",
      live_view_url: "https://live/view", status: "pending", message: BROWSER_MESSAGES.loginCard,
      created_at: "t", expires_at: "t2", resolved_at: null,
      password: "must-not-leak", state_cipher: "must-not-leak", cookies: "must-not-leak",
    });
    expect(card).toEqual({
      id: "card-1", kind: "browser_login", sessionId: "s", site: "site.test",
      loginUrl: "https://site.test/login", liveViewUrl: "https://live/view", status: "pending",
      message: BROWSER_MESSAGES.loginCard, createdAt: "t", expiresAt: "t2", resolvedAt: null,
    });
    expect(JSON.stringify(card)).not.toContain("must-not-leak");
  });
});

// ---- Config and access gate --------------------------------------------------------------------------

describe("browser configuration and panel gate", () => {
  const ALL = {
    BROWSER_SERVICE_URL: "https://browser.example.test/",
    BROWSER_SERVICE_TOKEN: "service-token",
    SK_PROVIDER_ENCRYPTION_KEY: HEX_KEY,
  };

  it("lists every missing setting with a clear Persian message", () => {
    const state = browserConfigState({});
    expect(state.configured).toBe(false);
    expect(state.missing).toEqual([...BROWSER_SETTING_NAMES]);
    expect(state.message).toContain("BROWSER_SERVICE_URL");
    expect(state.message).toContain("BROWSER_SERVICE_TOKEN");
    expect(state.message).toContain("SK_PROVIDER_ENCRYPTION_KEY");
    expect(state.message).toContain("مرورگر پایدار");
    const partial = browserConfigState({ BROWSER_SERVICE_URL: "not-a-url", SK_PROVIDER_ENCRYPTION_KEY: HEX_KEY });
    expect(partial.missing).toEqual(["BROWSER_SERVICE_URL", "BROWSER_SERVICE_TOKEN"]);
    expect(partial.message).toContain("معتبر نیست");
    const ready = browserConfigState(ALL);
    expect(ready).toMatchObject({ configured: true, missing: [], message: null, serviceUrl: "https://browser.example.test" });
  });

  it("uses the same subscription plan gate as the panel, for every role", () => {
    const config = browserConfigState(ALL);
    const free = browserAccessState({ role: "member", entitlement: entitlementState(null), config });
    expect(free.allowed).toBe(false);
    expect(free.reason).toBe("SUBSCRIPTION_REQUIRED");
    expect(free.message).toBe(SUBSCRIPTION_REQUIRED_MESSAGE);
    const expired = browserAccessState({
      role: "admin",
      entitlement: entitlementState({ status: "active", token_limit: 100, tokens_used: 0, expires_at: "2020-01-01T00:00:00Z" }, Date.UTC(2027, 0, 1)),
      config,
    });
    expect(expired).toMatchObject({ allowed: false, reason: "EXPIRED", role: "admin" });
    const active = entitlementState({ status: "active", token_limit: 100, tokens_used: 5, expires_at: null });
    expect(browserAccessState({ role: "member", entitlement: active, config })).toMatchObject({ allowed: true, role: "member", reason: "active" });
    expect(browserAccessState({ role: "super_admin", entitlement: active, config }).role).toBe("owner");
    const missingConfig = browserAccessState({ role: "member", entitlement: active, config: browserConfigState({}) });
    expect(missingConfig).toMatchObject({ allowed: false, reason: "NOT_CONFIGURED" });
    expect(missingConfig.missing).toEqual([...BROWSER_SETTING_NAMES]);
    expect(missingConfig.message).toContain("SK_PROVIDER_ENCRYPTION_KEY");
  });
});

// ---- Migration contract ------------------------------------------------------------------------------

describe("persistent browser migration", () => {
  const sql = readFileSync(path.join(import.meta.dirname, "../../supabase/migrations/20270101_1200_persistent_browser.sql"), "utf8");

  it("creates the three browser tables additively with owner-only RLS", () => {
    for (const table of ["browser_sessions", "browser_site_sessions", "browser_login_cards"]) {
      expect(sql).toMatch(new RegExp(`create table if not exists public\\.${table}`, "i"));
      expect(sql).toMatch(new RegExp(`alter table public\\.${table} enable row level security`, "i"));
      expect(sql).toMatch(new RegExp(`create policy ${table}_owner_all on public\\.${table}[\\s\\S]*?using \\(owner_id = \\(select auth\\.uid\\(\\)\\)\\)[\\s\\S]*?with check \\(owner_id = \\(select auth\\.uid\\(\\)\\)\\)`, "i"));
      expect(sql).toMatch(new RegExp(`revoke all on table public\\.${table} from anon`, "i"));
      expect(sql).toMatch(new RegExp(`grant select, insert, update, delete on table public\\.${table} to authenticated`, "i"));
    }
    expect(sql).not.toMatch(/drop\s+(table|column)/i);
    for (const line of sql.split("\n").filter(item => /drop\s+policy/i.test(item))) {
      expect(line).toMatch(/drop policy if exists/i);
    }
    expect(sql).toMatch(/unique \(owner_id, site\)/i);
    expect(sql).toMatch(/owner_id uuid not null references public\.profiles\(id\) on delete cascade/i);
  });

  it("never gives the login card a password, 2FA code, cookie or token column", () => {
    const cards = sql.slice(sql.indexOf("create table if not exists public.browser_login_cards"), sql.indexOf("alter table public.browser_sessions"));
    for (const forbidden of ["password", "passcode", "otp", "2fa", "code ", "cookie", "token", "secret"]) {
      expect(cards.toLowerCase(), forbidden).not.toContain(forbidden);
    }
    expect(cards).toContain("login_url");
    expect(cards).toContain("live_view_url");
    expect(cards).toContain("status");
  });
});

// ---- Encrypted per-user, per-site cookie storage -----------------------------------------------------

describe("encrypted site sessions", () => {
  it("stores cookies encrypted and restores them for the same owner and site", async () => {
    const fake = fakeClient();
    const saved = await saveSiteState(fake.client, OWNER, "site.test", COOKIES);
    expect(saved).toMatchObject({ ok: true, cookieCount: 1 });
    const row = fake.tables.browser_site_sessions[0];
    expect(row.owner_id).toBe(OWNER);
    expect(row.site).toBe("site.test");
    expect(row.state_cipher.startsWith("v2:")).toBe(true);
    expect(row.state_cipher).not.toContain("secret-cookie-value-123");
    expect(JSON.stringify(row)).not.toContain("secret-cookie-value-123");
    const loaded = await loadSiteState(fake.client, OWNER, "site.test");
    expect(loaded.ok).toBe(true);
    if (loaded.ok) {
      expect(loaded.cookieCount).toBe(1);
      expect(loaded.state).toContain("secret-cookie-value-123");
    }
  });

  it("keeps one row per owner and site and overwrites it on the next save", async () => {
    const fake = fakeClient();
    const first = await saveSiteState(fake.client, OWNER, "site.test", COOKIES);
    const second = await saveSiteState(fake.client, OWNER, "site.test", [...COOKIES, { name: "theme", value: "dark", domain: "site.test" }]);
    const third = await saveSiteState(fake.client, OWNER, "other.test", COOKIES);
    expect(first.ok && second.ok && third.ok).toBe(true);
    if (first.ok && second.ok && third.ok) {
      expect(second.id).toBe(first.id);
      expect(third.id).not.toBe(first.id);
    }
    expect(fake.tables.browser_site_sessions).toHaveLength(2);
    const loaded = await loadSiteState(fake.client, OWNER, "site.test");
    expect(loaded.ok && loaded.cookieCount).toBe(2);
  });

  it("isolates users and sites: another owner or another site never decrypts the ciphertext", async () => {
    const fake = fakeClient({}, { viewerId: OWNER });
    const saved = await saveSiteState(fake.client, OWNER, "site.test", COOKIES);
    expect(saved.ok).toBe(true);
    const row = fake.tables.browser_site_sessions[0];
    // The RLS-scoped client of another user cannot even read the row.
    const otherClient = fakeClient(fake.tables, { viewerId: OTHER }).client;
    expect(await loadSiteState(otherClient, OTHER, "site.test")).toEqual({ ok: true, state: null, cookieCount: 0 });
    // The same ciphertext copied to another user/site row does not decrypt (AAD mismatch).
    expect(await decryptSecret(row.state_cipher, browserSiteAad(row.id, OTHER, "site.test"))).toBeNull();
    expect(await decryptSecret(row.state_cipher, browserSiteAad(row.id, OWNER, "other.test"))).toBeNull();
    expect(await decryptSecret(row.state_cipher, browserSiteAad(crypto.randomUUID(), OWNER, "site.test"))).toBeNull();
    expect(await decryptSecret(row.state_cipher, browserSiteAad(row.id, OWNER, "site.test"))).toContain("secret-cookie-value-123");
    // A service client without RLS still scopes every query by owner_id.
    const unscoped = fakeClient(fake.tables).client;
    expect(await loadSiteState(unscoped, OTHER, "site.test")).toEqual({ ok: true, state: null, cookieCount: 0 });
    expect((await loadSiteState(unscoped, OWNER, "site.test")).ok).toBe(true);
  });

  it("refuses to save without the encryption key and says what is missing", async () => {
    env.SK_PROVIDER_ENCRYPTION_KEY = "";
    const fake = fakeClient();
    const saved = await saveSiteState(fake.client, OWNER, "site.test", COOKIES);
    expect(saved).toMatchObject({ ok: false, code: "ENCRYPTION_NOT_CONFIGURED" });
    if (!saved.ok) expect(saved.message).toContain("کلید رمزنگاری");
    expect(fake.tables.browser_site_sessions ?? []).toHaveLength(0);
    // A ciphertext written with another key cannot be read with the current one.
    env.SK_PROVIDER_ENCRYPTION_KEY = HEX_KEY;
    const good = await saveSiteState(fake.client, OWNER, "site.test", COOKIES);
    expect(good.ok).toBe(true);
    env.SK_PROVIDER_ENCRYPTION_KEY = "ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff";
    expect(await loadSiteState(fake.client, OWNER, "site.test")).toEqual({ ok: false, code: "STATE_UNREADABLE" });
  });
});

// ---- Service: full real page actions ---------------------------------------------------------------

describe("persistent browser service", () => {
  it("opens a session, runs every page action and returns no engine id or secret", async () => {
    const fake = fakeClient();
    const engine = fakeEngine();
    const ctx = ctxFor(fake.client, engine.engine);

    const created = await createOrOpenSession(ctx, { url: "https://site.test/home" });
    expect(created.created).toBe(true);
    expect(created.loginRequired).toBe(false);
    expect(created.session).toMatchObject({ site: "site.test", status: "active", currentUrl: "https://site.test/home" });
    expect(JSON.stringify(created)).not.toContain("engine-session-1");
    expect(JSON.stringify(created)).not.toContain("secret-cookie-value-123");
    expect(engine.calls[0]).toEqual({ method: "createSession", args: [{ url: "https://site.test/home", storageState: null }] });
    // The cookie state is persisted encrypted after the page action.
    expect(fake.tables.browser_site_sessions).toHaveLength(1);
    expect(JSON.stringify(fake.tables.browser_site_sessions[0])).not.toContain("secret-cookie-value-123");

    const sessionId = created.session.id;
    const text = await readPageText(ctx, sessionId, {});
    expect(text.page.text).toBe("Hello from the real page");
    const clicked = await clickElement(ctx, sessionId, { selector: "a.next" });
    expect(clicked.page.url).toBe("https://site.test/after-click");
    const typed = await typeInField(ctx, sessionId, { selector: "#search", text: "hello", submit: false });
    expect(typed.loginRequired).toBe(false);
    const scrolled = await scrollPage(ctx, sessionId, { direction: "down", amount: 400 });
    expect(scrolled.page.title).toBe("Home");
    const shot = await takeScreenshot(ctx, sessionId, { fullPage: true });
    expect(shot.screenshot).toMatchObject({ mimeType: "image/png", base64: "iVBORw0KGgo=" });
    const back = await goBack(ctx, sessionId);
    expect(back.page.url).toBe("https://site.test/previous");

    expect(engine.calls.some(call => call.method === "click" && JSON.stringify(call.args).includes("a.next"))).toBe(true);
    expect(engine.calls.some(call => call.method === "scroll" && JSON.stringify(call.args).includes("400"))).toBe(true);
  });

  it("reuses the saved encrypted login state when the session is opened again", async () => {
    const fake = fakeClient();
    const engine = fakeEngine();
    const ctx = ctxFor(fake.client, engine.engine);
    const first = await createOrOpenSession(ctx, { url: "https://site.test/home" });
    const closed = await closeBrowserSession(ctx, first.session.id);
    expect(closed.closed).toBe(true);
    expect(engine.calls.some(call => call.method === "closeSession")).toBe(true);
    expect(fake.tables.browser_sessions[0].status).toBe("closed");

    const reopened = await createOrOpenSession(ctx, { url: "https://site.test/home" });
    expect(reopened.created).toBe(true);
    expect(reopened.session.id).toBe(first.session.id);
    const createCall = [...engine.calls].reverse().find(call => call.method === "createSession");
    const input = createCall?.args[0] as { url?: string; storageState?: string | null };
    expect(input.storageState).toContain("secret-cookie-value-123");
    expect(input.storageState).not.toBeNull();
  });

  it("reads a form without password values and fills normal fields only", async () => {
    const fake = fakeClient();
    const engine = fakeEngine();
    const ctx = ctxFor(fake.client, engine.engine);
    const created = await createOrOpenSession(ctx, { url: "https://site.test/profile" });
    const form = await readPageForm(ctx, created.session.id, { formSelector: "form#profile" });
    const fields = form.form.forms[0].fields;
    expect(fields.find(field => field.selector === "#user")?.value).toBe("ali");
    expect(fields.find(field => field.selector === "input[type=password]")?.value).toBeNull();
    expect(fields.find(field => field.selector === "input[type=password]")?.type).toBe("password");
    expect(JSON.stringify(form)).not.toContain("never-leave-this");

    const filled = await fillPageForm(ctx, created.session.id, { fields: [{ selector: "#user", value: "new-name" }], submit: true });
    expect(filled.page.url).toBe("https://site.test/form-done");
    await expect(fillPageForm(ctx, created.session.id, { fields: [{ selector: "#password", value: "x" }] })).rejects.toMatchObject({ status: 403, code: "SENSITIVE_FIELD_BLOCKED" });
  });

  it("refuses to type into a field the engine reports as a password field", async () => {
    const fake = fakeClient();
    const engine = fakeEngine();
    const ctx = ctxFor(fake.client, engine.engine);
    const created = await createOrOpenSession(ctx, { url: "https://site.test/home" });
    await expect(typeInField(ctx, created.session.id, { selector: "#secret", text: "hunter2" })).resolves.toMatchObject({ loginRequired: false });
    engine.setTypePasswordField(true);
    await expect(typeInField(ctx, created.session.id, { selector: "#secret", text: "hunter2" })).rejects.toMatchObject({ status: 403, code: "SENSITIVE_FIELD_BLOCKED" });
  });

  it("keeps new tabs, switches between them and falls back to the previous tab on back", async () => {
    const fake = fakeClient();
    const engine = fakeEngine();
    const ctx = ctxFor(fake.client, engine.engine);
    const created = await createOrOpenSession(ctx, { url: "https://site.test/a" });
    const firstTab = created.session.activeTabId;
    const second = await openUrl(ctx, created.session.id, { url: "https://site.test/b", newTab: true });
    expect(second.session.tabs).toHaveLength(2);
    expect(second.session.activeTabId).not.toBe(firstTab);
    const tabs = await listSessionTabs(ctx, created.session.id);
    expect(tabs.tabs).toHaveLength(2);
    expect(tabs.activeTabId).toBe(second.session.activeTabId);

    // Engine history has nowhere to go: back returns to the previous tab of this session.
    engine.setWentBack(false);
    const back = await goBack(ctx, created.session.id);
    expect(back.switchedTab).toBe(true);
    expect(back.tabId).toBe(firstTab);
    expect(back.session.activeTabId).toBe(firstTab);
    const lastNavigate = [...engine.calls].reverse().find(call => call.method === "navigate");
    expect(JSON.stringify(lastNavigate?.args)).toContain("https://site.test/a");

    // Switching to a tab that belongs to another session is a plain 404.
    await expect(activateSessionTab(ctx, created.session.id, "tab_missing")).rejects.toMatchObject({ status: 404, code: "BROWSER_TAB_NOT_FOUND" });
    const activated = await activateSessionTab(ctx, created.session.id, second.session.activeTabId);
    expect(activated.tabId).toBe(second.session.activeTabId);
  });

  it("refuses to open another site inside one site session", async () => {
    const fake = fakeClient();
    const engine = fakeEngine();
    const ctx = ctxFor(fake.client, engine.engine);
    const created = await createOrOpenSession(ctx, { url: "https://site.test/a" });
    await expect(openUrl(ctx, created.session.id, { url: "https://other.test/a" })).rejects.toMatchObject({ status: 400, code: "SITE_MISMATCH" });
  });

  it("isolates sessions between users: another user's session id is a plain 404", async () => {
    const tables: Seed = {};
    const ownerClient = fakeClient(tables, { viewerId: OWNER }).client;
    const engine = fakeEngine();
    const created = await createOrOpenSession(ctxFor(ownerClient, engine.engine, OWNER), { url: "https://site.test/home" });
    expect(created.session.id).toBeTruthy();
    const stored = fakeClient(tables).tables;
    const otherClient = fakeClient(stored, { viewerId: OTHER }).client;
    await expect(getBrowserSession(ctxFor(otherClient, engine.engine, OTHER), created.session.id)).rejects.toMatchObject({ status: 404, code: "BROWSER_SESSION_NOT_FOUND" });
    await expect(readPageText(ctxFor(otherClient, engine.engine, OTHER), created.session.id, {})).rejects.toMatchObject({ status: 404, code: "BROWSER_SESSION_NOT_FOUND" });
    const otherList = await listBrowserSessions(ctxFor(otherClient, engine.engine, OTHER));
    expect(otherList.sessions).toEqual([]);
    const ownerList = await listBrowserSessions(ctxFor(ownerClient, engine.engine, OWNER));
    expect(ownerList.sessions).toHaveLength(1);
  });
});

// ---- Login card flow --------------------------------------------------------------------------------

describe("login wall and the login confirmation card", () => {
  const loginPage: BrowserPage = { url: "https://site.test/login", title: "Sign in", hasPasswordField: true };
  const loggedInPage: BrowserPage & { text: string } = { url: "https://site.test/home", title: "Home", text: "Welcome back" };

  it("creates a login card on a login wall and never stores any credential", async () => {
    const fake = fakeClient();
    const engine = fakeEngine();
    engine.setNextPage(loginPage);
    const ctx = ctxFor(fake.client, engine.engine);
    const created = await createOrOpenSession(ctx, { url: "https://site.test/home" });
    expect(created.loginRequired).toBe(true);
    expect(created.loginCard).toMatchObject({ kind: "browser_login", site: "site.test", status: "pending", liveViewUrl: "https://live.browser.test/view/1" });
    expect(created.loginCard?.message).toContain("رمز عبور یا کد دومرحله‌ای را در چت نفرست");
    expect(created.session.status).toBe("login_required");
    const cardColumns = Object.keys(fake.tables.browser_login_cards[0]).sort();
    expect(cardColumns).toEqual(["created_at", "expires_at", "id", "live_view_url", "login_url", "message", "owner_id", "resolved_at", "session_id", "site", "status"].sort());
    expect(JSON.stringify(fake.tables.browser_login_cards[0])).not.toContain("secret-cookie-value-123");
    const pending = await listPendingLoginCards(ctx);
    expect(pending.cards).toHaveLength(1);
  });

  it("requires the login wall to be gone, then saves the cookies encrypted and completes the card", async () => {
    const fake = fakeClient();
    const engine = fakeEngine();
    engine.setNextPage(loginPage);
    const ctx = ctxFor(fake.client, engine.engine);
    const created = await createOrOpenSession(ctx, { url: "https://site.test/home" });
    const cardId = created.loginCard!.id;

    // Still on the login page: the card stays pending with a clear message.
    await expect(completeLoginCard(ctx, cardId, {})).rejects.toMatchObject({ status: 409, code: "LOGIN_NOT_COMPLETED" });
    expect(fake.tables.browser_login_cards[0].status).toBe("pending");

    // The member logged in themselves in the live browser view; the card now completes.
    engine.setTextPage(loggedInPage);
    const done = await completeLoginCard(ctx, cardId, {});
    expect(done.card.status).toBe("completed");
    expect(done.storedCookies).toBe(1);
    expect(done.session.status).toBe("active");
    expect(JSON.stringify(done)).not.toContain("secret-cookie-value-123");
    const stored = fake.tables.browser_site_sessions[0];
    expect(stored.state_cipher.startsWith("v2:")).toBe(true);
    expect(JSON.stringify(stored)).not.toContain("secret-cookie-value-123");
    expect((await listPendingLoginCards(ctx)).cards).toEqual([]);
  });

  it("rejects a password, 2FA code, cookie or token sent to the complete route", async () => {
    const fake = fakeClient();
    const engine = fakeEngine();
    engine.setNextPage(loginPage);
    const ctx = ctxFor(fake.client, engine.engine);
    const created = await createOrOpenSession(ctx, { url: "https://site.test/home" });
    engine.setTextPage(loggedInPage);
    for (const body of [{ password: "hunter2" }, { code: "123456" }, { otp: "999999" }, { cookies: "sessionid=abc" }, { twoFactor: "1" }]) {
      await expect(completeLoginCard(ctx, created.loginCard!.id, body)).rejects.toMatchObject({ status: 400, code: "CREDENTIALS_NOT_ACCEPTED" });
    }
    expect(fake.tables.browser_login_cards[0].status).toBe("pending");
    expect(fake.tables.browser_site_sessions ?? []).toHaveLength(0);
    expect(JSON.stringify(fake.tables)).not.toContain("hunter2");
    expect(JSON.stringify(fake.tables)).not.toContain("123456");
  });

  it("expires and cancels cards, and another user cannot complete or cancel them", async () => {
    const engine = fakeEngine();
    engine.setNextPage(loginPage);
    const owner = fakeClient({}, { viewerId: OWNER });
    const ctx = ctxFor(owner.client, engine.engine, OWNER);
    const created = await createOrOpenSession(ctx, { url: "https://site.test/home" });
    const cardId = created.loginCard!.id;
    const otherClient = fakeClient(owner.tables, { viewerId: OTHER }).client;
    await expect(completeLoginCard(ctxFor(otherClient, engine.engine, OTHER), cardId, {})).rejects.toMatchObject({ status: 404, code: "LOGIN_CARD_NOT_FOUND" });

    const cancelled = await cancelLoginCard(ctx, cardId);
    expect(cancelled.card.status).toBe("cancelled");

    // A fresh card that is past its deadline is expired, never accepted.
    const lateCtx: BrowserServiceContext = { ...ctx, now: () => Date.UTC(2027, 0, 1, 13, 0, 0) };
    const second = await createOrOpenSession(lateCtx, { url: "https://site.test/home" });
    const expiredCtx: BrowserServiceContext = { ...ctx, now: () => Date.UTC(2027, 0, 1, 14, 0, 0) };
    await expect(completeLoginCard(expiredCtx, second.loginCard!.id, {})).rejects.toMatchObject({ status: 410, code: "LOGIN_CARD_EXPIRED" });
  });
});

// ---- Remote HTTP engine contract ---------------------------------------------------------------------

describe("remote browser engine", () => {
  it("sends authenticated requests and maps every action to the documented endpoint", async () => {
    const requests: Array<{ url: string; method: string; headers: Record<string, string>; body: string | null }> = [];
    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      requests.push({ url, method, headers: (init?.headers ?? {}) as Record<string, string>, body: typeof init?.body === "string" ? init.body : null });
      if (url.endsWith("/v1/sessions") && method === "POST") return new Response(JSON.stringify({ id: "eng-1", liveViewUrl: "https://live/1", page: { url: "https://site.test/", title: "Home" } }), { status: 200 });
      if (url.endsWith("/cookies")) return new Response(JSON.stringify({ cookies: [{ name: "a", value: "b" }] }), { status: 200 });
      if (url.endsWith("/screenshot")) return new Response(JSON.stringify({ mimeType: "image/png", base64: "iVBORw0KGgo=", width: 10, height: 20 }), { status: 200 });
      if (url.endsWith("/form/read")) return new Response(JSON.stringify({ forms: [{ selector: "form", fields: [{ selector: "#a", name: "a", type: "text", label: "A", value: "v" }] }] }), { status: 200 });
      if (url.endsWith("/type")) return new Response(JSON.stringify({ url: "https://site.test/", title: "Home", passwordField: true }), { status: 200 });
      if (url.endsWith("/back")) return new Response(JSON.stringify({ url: "https://site.test/back", title: "Back", wentBack: false }), { status: 200 });
      if (method === "DELETE") return new Response(null, { status: 204 });
      return new Response(JSON.stringify({ url: "https://site.test/page", title: "Page", text: "hello", hasPasswordField: false }), { status: 200 });
    }) as unknown as typeof fetch;

    const engine = remoteBrowserEngine({ baseUrl: "https://browser.example.test/", token: "top-secret-token", fetchImpl: mockFetch });
    const created = await engine.createSession({ url: "https://site.test/", storageState: "{\"cookies\":[]}" });
    expect(created).toMatchObject({ id: "eng-1", liveViewUrl: "https://live/1", page: { url: "https://site.test/", title: "Home" } });
    expect(requests[0]).toMatchObject({ url: "https://browser.example.test/v1/sessions", method: "POST" });
    expect(requests[0].headers.Authorization).toBe("Bearer top-secret-token");
    expect(JSON.parse(requests[0].body!)).toEqual({ url: "https://site.test/", storageState: "{\"cookies\":[]}" });

    const navigated = await engine.navigate("eng-1", { url: "https://site.test/page" });
    expect(navigated.title).toBe("Page");
    const text = await engine.text("eng-1", { maxChars: 500 });
    expect(text.text).toBe("hello");
    expect(JSON.stringify(requests)).not.toContain("secret-cookie");
    const type = await engine.type("eng-1", { selector: "#password", text: "x", submit: false });
    expect(type.passwordField).toBe(true);
    const form = await engine.readForm("eng-1", {});
    expect(form.forms[0].fields[0]).toMatchObject({ selector: "#a", value: "v" });
    const shot = await engine.screenshot("eng-1", { fullPage: false });
    expect(shot).toMatchObject({ mimeType: "image/png", base64: "iVBORw0KGgo=" });
    const back = await engine.back("eng-1");
    expect(back.wentBack).toBe(false);
    const cookies = await engine.cookies("eng-1");
    expect(cookies.cookies).toHaveLength(1);
    await expect(engine.closeSession("eng-1")).resolves.toBeUndefined();
    expect(requests.some(request => request.method === "DELETE" && request.url.endsWith("/v1/sessions/eng-1"))).toBe(true);

    // The token never appears in an error message.
    const failing = remoteBrowserEngine({
      baseUrl: "https://browser.example.test",
      token: "top-secret-token",
      fetchImpl: (async () => new Response(JSON.stringify({ error: "BOOM" }), { status: 500 })) as unknown as typeof fetch,
    });
    let caught: unknown;
    try { await failing.navigate("eng-1", { url: "https://site.test/" }); } catch (error) { caught = error; }
    expect(caught).toBeInstanceOf(BrowserEngineError);
    expect(String((caught as Error).message)).not.toContain("top-secret-token");
    expect((caught as BrowserEngineError).code).toBe("BROWSER_SERVICE_ERROR");
  });

  it("maps a lost remote session and a password field refusal to explicit engine codes", async () => {
    const lost = remoteBrowserEngine({
      baseUrl: "https://browser.example.test",
      token: "t",
      fetchImpl: (async () => new Response(JSON.stringify({ error: "not_found" }), { status: 404 })) as unknown as typeof fetch,
    });
    await expect(lost.navigate("eng-1", { url: "https://site.test/" })).rejects.toMatchObject({ code: "BROWSER_SESSION_LOST" });
    const blocked = remoteBrowserEngine({
      baseUrl: "https://browser.example.test",
      token: "t",
      fetchImpl: (async () => new Response(JSON.stringify({ error: "PASSWORD_FIELD" }), { status: 409 })) as unknown as typeof fetch,
    });
    await expect(blocked.type("eng-1", { selector: "#password", text: "x", submit: false })).rejects.toMatchObject({ code: "PASSWORD_FIELD" });
    const offline = remoteBrowserEngine({
      baseUrl: "https://browser.example.test",
      token: "t",
      fetchImpl: (async () => { throw new Error("network down"); }) as unknown as typeof fetch,
    });
    await expect(offline.navigate("eng-1", { url: "https://site.test/" })).rejects.toMatchObject({ code: "BROWSER_SERVICE_UNREACHABLE" });
    const badShot = remoteBrowserEngine({
      baseUrl: "https://browser.example.test",
      token: "t",
      fetchImpl: (async () => new Response(JSON.stringify({ mimeType: "text/html", base64: "not-image" }), { status: 200 })) as unknown as typeof fetch,
    });
    await expect(badShot.screenshot("eng-1", {})).rejects.toMatchObject({ code: "BROWSER_SERVICE_BAD_RESPONSE" });
  });
});

// ---- Routes registered in the shared worker app ------------------------------------------------------

describe("browser routes registration", () => {
  it("registers every browser route in the shared app and refuses an anonymous call", async () => {
    const { app } = await import("../worker");
    const routes = (app as unknown as { routes: Array<{ path: string; method: string }> }).routes;
    const registered = new Set(routes.map(route => `${route.method} ${route.path}`));
    const required = [
      "GET /api/browser/status",
      "GET /api/browser/sessions",
      "POST /api/browser/sessions",
      "GET /api/browser/sessions/:id",
      "DELETE /api/browser/sessions/:id",
      "POST /api/browser/sessions/:id/open",
      "POST /api/browser/sessions/:id/text",
      "POST /api/browser/sessions/:id/click",
      "POST /api/browser/sessions/:id/type",
      "POST /api/browser/sessions/:id/scroll",
      "POST /api/browser/sessions/:id/screenshot",
      "GET /api/browser/sessions/:id/form",
      "POST /api/browser/sessions/:id/form/fill",
      "POST /api/browser/sessions/:id/back",
      "GET /api/browser/sessions/:id/tabs",
      "POST /api/browser/sessions/:id/tabs/:tabId/activate",
      "GET /api/browser/login-cards",
      "POST /api/browser/login-cards/:id/complete",
      "POST /api/browser/login-cards/:id/cancel",
    ];
    for (const route of required) expect(registered.has(route), route).toBe(true);
    const status = await app.request("https://ai.skteam.ir/api/browser/status");
    expect(status.status).toBe(401);
    const create = await app.request("https://ai.skteam.ir/api/browser/sessions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: "https://example.com" }),
    });
    expect(create.status).toBe(401);
  });
});
