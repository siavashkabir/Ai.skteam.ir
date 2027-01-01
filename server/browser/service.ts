/**
 * Persistent browser service.
 *
 * The module owns its tables (browser_sessions, browser_site_sessions, browser_login_cards) and
 * uses the member's own RLS client for every read and write, always with an explicit owner filter.
 * Cookies are AES-256-GCM encrypted with AAD bound to the row id, owner id and site, so a ciphertext
 * copied to another user or another site can never be decrypted.
 *
 * A remote browser service does the real browser work over a small JSON contract:
 *   POST   {base}/v1/sessions                      { url?, storageState? } -> { id, liveViewUrl?, page }
 *   DELETE {base}/v1/sessions/{id}
 *   POST   {base}/v1/sessions/{id}/navigate        { url } -> page
 *   POST   {base}/v1/sessions/{id}/text            { maxChars? } -> page + text
 *   POST   {base}/v1/sessions/{id}/click           { selector? | text? } -> page
 *   POST   {base}/v1/sessions/{id}/type            { selector, text, submit? } -> page (+ passwordField)
 *   POST   {base}/v1/sessions/{id}/scroll          { direction, amount } -> page
 *   POST   {base}/v1/sessions/{id}/screenshot      { fullPage? } -> { mimeType, base64, width?, height? }
 *   POST   {base}/v1/sessions/{id}/form/read       { formSelector? } -> { forms: [...] }
 *   POST   {base}/v1/sessions/{id}/form/fill       { formSelector?, fields, submit? } -> page
 *   POST   {base}/v1/sessions/{id}/back            {} -> page (+ wentBack)
 *   GET    {base}/v1/sessions/{id}/cookies         -> { cookies: [...] }
 * Every request carries `Authorization: Bearer <BROWSER_SERVICE_TOKEN>`. The token is never logged
 * or returned.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { env } from "../env";
import { ApiError } from "../lib/api";
import { CURRENT_KEY_VERSION, decryptSecret, encryptSecret } from "../providerSecrets";
import {
  BROWSER_LIMITS,
  BROWSER_MESSAGES,
  BROWSER_SETTING_NAMES,
  applyPageToTabs,
  boundText,
  containsCredentialFields,
  detectsLoginWall,
  isBrowserUuid,
  isSensitiveSelector,
  newBrowserTabId,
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
  type BrowserConfigState,
  type BrowserTab,
  type ClickInput,
  type FormFillInput,
  type FormReadInput,
  type OpenInput,
  type PublicLoginCard,
  type ScreenshotInput,
  type ScrollInput,
  type TypeInput,
} from "./schema";

// ---- Engine types ---------------------------------------------------------------------------------

export type BrowserPage = {
  url: string;
  title: string;
  text?: string;
  hasPasswordField?: boolean;
  loginRequired?: boolean;
};

export type BrowserFormField = {
  selector: string;
  name: string | null;
  type: string;
  label: string | null;
  value: string | null;
};

export type BrowserForm = { forms: Array<{ selector: string; fields: BrowserFormField[] }> };

export type BrowserScreenshot = { mimeType: string; base64: string; width: number | null; height: number | null };

export type BrowserEngine = {
  provider: string;
  createSession(input: { url?: string; storageState?: string | null }): Promise<{ id: string; liveViewUrl: string | null; page: BrowserPage }>;
  closeSession(sessionId: string): Promise<void>;
  navigate(sessionId: string, input: { url: string }): Promise<BrowserPage>;
  text(sessionId: string, input: { maxChars?: number }): Promise<BrowserPage & { text: string }>;
  click(sessionId: string, input: ClickInput): Promise<BrowserPage>;
  type(sessionId: string, input: TypeInput): Promise<BrowserPage & { passwordField?: boolean }>;
  scroll(sessionId: string, input: ScrollInput): Promise<BrowserPage>;
  screenshot(sessionId: string, input: ScreenshotInput): Promise<BrowserScreenshot>;
  readForm(sessionId: string, input: FormReadInput): Promise<BrowserForm>;
  fillForm(sessionId: string, input: FormFillInput): Promise<BrowserPage & { passwordField?: boolean }>;
  back(sessionId: string): Promise<BrowserPage & { wentBack?: boolean }>;
  cookies(sessionId: string): Promise<{ cookies: unknown[] }>;
};

export class BrowserEngineError extends Error {
  constructor(public code: string, message: string, public status = 502) {
    super(message);
  }
}

function normalizePage(raw: unknown, fallbackUrl: string): BrowserPage {
  const row = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const url = typeof row.url === "string" && row.url ? row.url.slice(0, BROWSER_LIMITS.maxUrlLength) : fallbackUrl;
  const page: BrowserPage = { url, title: typeof row.title === "string" ? row.title.slice(0, 300) : "" };
  if (typeof row.text === "string") page.text = boundText(row.text, BROWSER_LIMITS.maxTextChars);
  if (row.hasPasswordField === true) page.hasPasswordField = true;
  if (row.loginRequired === true) page.loginRequired = true;
  return page;
}

function normalizeScreenshot(raw: unknown): BrowserScreenshot {
  const row = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const mimeType = typeof row.mimeType === "string" && row.mimeType.startsWith("image/") ? row.mimeType.slice(0, 80) : "";
  const base64 = typeof row.base64 === "string" ? row.base64.replace(/^data:[^,]+,/, "") : "";
  if (!mimeType || !base64 || base64.length > BROWSER_LIMITS.maxScreenshotChars || !/^[A-Za-z0-9+/=]+$/.test(base64)) {
    throw new BrowserEngineError("BROWSER_SERVICE_BAD_RESPONSE", "تصویر برگشتی از سرویس مرورگر معتبر نیست.");
  }
  const width = Number.isFinite(Number(row.width)) ? Math.max(0, Math.trunc(Number(row.width))) : null;
  const height = Number.isFinite(Number(row.height)) ? Math.max(0, Math.trunc(Number(row.height))) : null;
  return { mimeType, base64, width, height };
}

function normalizeForm(raw: unknown): BrowserForm {
  const row = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const rawForms = Array.isArray(row.forms) ? row.forms.slice(0, 20) : [];
  const forms: BrowserForm["forms"] = [];
  for (const item of rawForms) {
    if (!item || typeof item !== "object") continue;
    const formRow = item as Record<string, unknown>;
    const rawFields = Array.isArray(formRow.fields) ? formRow.fields.slice(0, 100) : [];
    const fields: BrowserFormField[] = [];
    for (const field of rawFields) {
      if (!field || typeof field !== "object") continue;
      const fieldRow = field as Record<string, unknown>;
      const selector = typeof fieldRow.selector === "string" ? fieldRow.selector.slice(0, BROWSER_LIMITS.maxSelectorChars) : "";
      if (!selector) continue;
      const name = typeof fieldRow.name === "string" ? fieldRow.name.slice(0, 120) : null;
      const label = typeof fieldRow.label === "string" ? fieldRow.label.slice(0, 200) : null;
      const rawType = typeof fieldRow.type === "string" ? fieldRow.type.slice(0, 40).toLowerCase() : "text";
      const sensitive = rawType === "password" || isSensitiveSelector(selector) || isSensitiveSelector(name ?? "");
      // A password or one-time-code value never leaves the page, even when the form is only read.
      const value = sensitive ? null : (typeof fieldRow.value === "string" ? fieldRow.value.slice(0, 300) : null);
      fields.push({ selector, name, type: sensitive ? "password" : rawType, label, value });
    }
    forms.push({
      selector: typeof formRow.selector === "string" ? formRow.selector.slice(0, BROWSER_LIMITS.maxSelectorChars) : "form",
      fields,
    });
  }
  return { forms };
}

/** HTTP adapter for a remote browser gateway. Every call validates the response before use. */
export function remoteBrowserEngine(options: { baseUrl: string; token: string; fetchImpl?: typeof fetch }): BrowserEngine {
  const baseUrl = options.baseUrl.replace(/\/+$/, "");
  const fetchImpl = options.fetchImpl ?? fetch;

  async function call<T>(method: "GET" | "POST" | "DELETE", path: string, body?: unknown): Promise<T> {
    let response: Response;
    try {
      response = await fetchImpl(`${baseUrl}/v1${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${options.token}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch {
      throw new BrowserEngineError("BROWSER_SERVICE_UNREACHABLE", "سرویس مرورگر در دسترس نیست.");
    }
    if (!response.ok) {
      const payload = await response.json().catch(() => null) as { error?: unknown } | null;
      const remoteCode = typeof payload?.error === "string" ? payload.error.slice(0, 60) : "";
      if (response.status === 404) throw new BrowserEngineError("BROWSER_SESSION_LOST", "نشست مرورگر در سرویس پیدا نشد.", 409);
      if (remoteCode === "PASSWORD_FIELD") throw new BrowserEngineError("PASSWORD_FIELD", "فیلد رمز عبور پذیرفته نشد.", 403);
      throw new BrowserEngineError("BROWSER_SERVICE_ERROR", `سرویس مرورگر خطا داد (HTTP ${response.status}).`);
    }
    if (response.status === 204) return undefined as T;
    const payload = await response.json().catch(() => null);
    if (!payload || typeof payload !== "object") {
      throw new BrowserEngineError("BROWSER_SERVICE_BAD_RESPONSE", "پاسخ سرویس مرورگر معتبر نیست.");
    }
    return payload as T;
  }

  const sessionPath = (id: string, suffix = "") => `/sessions/${encodeURIComponent(id)}${suffix}`;

  return {
    provider: "remote-http",
    async createSession(input) {
      const payload = await call<Record<string, unknown>>("POST", "/sessions", {
        url: input.url,
        ...(input.storageState ? { storageState: input.storageState } : {}),
      });
      if (typeof payload.id !== "string" || !payload.id) {
        throw new BrowserEngineError("BROWSER_SERVICE_BAD_RESPONSE", "سرویس مرورگر شناسهٔ نشست نداد.");
      }
      return {
        id: payload.id,
        liveViewUrl: typeof payload.liveViewUrl === "string" && payload.liveViewUrl ? payload.liveViewUrl : null,
        page: normalizePage(payload.page, input.url ?? ""),
      };
    },
    async closeSession(sessionId) {
      await call<unknown>("DELETE", sessionPath(sessionId));
    },
    async navigate(sessionId, input) {
      const payload = await call<Record<string, unknown>>("POST", sessionPath(sessionId, "/navigate"), { url: input.url });
      return normalizePage(payload, input.url);
    },
    async text(sessionId, input) {
      const payload = await call<Record<string, unknown>>("POST", sessionPath(sessionId, "/text"), { maxChars: input.maxChars });
      const page = normalizePage(payload, "");
      return { ...page, text: boundText(payload.text, input.maxChars ?? BROWSER_LIMITS.defaultTextChars) };
    },
    async click(sessionId, input) {
      const payload = await call<Record<string, unknown>>("POST", sessionPath(sessionId, "/click"), input);
      return normalizePage(payload, "");
    },
    async type(sessionId, input) {
      const payload = await call<Record<string, unknown>>("POST", sessionPath(sessionId, "/type"), input);
      const page = normalizePage(payload, "");
      return { ...page, ...(payload.passwordField === true ? { passwordField: true } : {}) };
    },
    async scroll(sessionId, input) {
      const payload = await call<Record<string, unknown>>("POST", sessionPath(sessionId, "/scroll"), input);
      return normalizePage(payload, "");
    },
    async screenshot(sessionId, input) {
      const payload = await call<Record<string, unknown>>("POST", sessionPath(sessionId, "/screenshot"), input);
      return normalizeScreenshot(payload);
    },
    async readForm(sessionId, input) {
      const payload = await call<Record<string, unknown>>("POST", sessionPath(sessionId, "/form/read"), input);
      return normalizeForm(payload);
    },
    async fillForm(sessionId, input) {
      const payload = await call<Record<string, unknown>>("POST", sessionPath(sessionId, "/form/fill"), input);
      const page = normalizePage(payload, "");
      return { ...page, ...(payload.passwordField === true ? { passwordField: true } : {}) };
    },
    async back(sessionId) {
      const payload = await call<Record<string, unknown>>("POST", sessionPath(sessionId, "/back"), {});
      const page = normalizePage(payload, "");
      return { ...page, ...(payload.wentBack === false ? { wentBack: false } : {}) };
    },
    async cookies(sessionId) {
      const payload = await call<Record<string, unknown>>("GET", sessionPath(sessionId, "/cookies"));
      return { cookies: Array.isArray(payload.cookies) ? payload.cookies.slice(0, BROWSER_LIMITS.maxCookieCount) : [] };
    },
  };
}

// ---- Settings ---------------------------------------------------------------------------------------

/** Reads browser settings from Worker bindings first, then the Node process environment. */
export function browserSettingsFromEnv(): Record<string, string | undefined> {
  const values: Record<string, string | undefined> = {};
  const bindings = env as unknown as Record<string, unknown>;
  for (const name of BROWSER_SETTING_NAMES) {
    const bound = bindings[name];
    if (typeof bound === "string" && bound.trim()) {
      values[name] = bound.trim();
      continue;
    }
    const fromProcess = typeof process !== "undefined" && process.env ? process.env[name] : undefined;
    values[name] = typeof fromProcess === "string" && fromProcess.trim() ? fromProcess.trim() : undefined;
  }
  return values;
}

// ---- Storage: sessions, encrypted site cookies, login cards -----------------------------------------

export const BROWSER_SESSION_COLUMNS =
  "id,owner_id,site,status,engine_session_id,current_url,current_title,tabs,active_tab_id,live_view_url,last_error,last_used_at,created_at,updated_at,expires_at";
export const BROWSER_CARD_COLUMNS = "id,owner_id,session_id,site,login_url,live_view_url,status,message,created_at,expires_at,resolved_at";

export type BrowserSessionRow = {
  id: string;
  owner_id: string;
  site: string;
  status: "active" | "login_required" | "expired" | "closed";
  engine_session_id: string;
  current_url: string | null;
  current_title: string | null;
  tabs: unknown;
  active_tab_id: string | null;
  live_view_url: string | null;
  last_error: string | null;
  last_used_at: string;
  created_at: string;
  updated_at: string;
  expires_at: string | null;
};

export type BrowserCardRow = {
  id: string;
  owner_id: string;
  session_id: string;
  site: string;
  login_url: string;
  live_view_url: string | null;
  status: "pending" | "completed" | "cancelled" | "expired";
  message: string | null;
  created_at: string;
  expires_at: string;
  resolved_at: string | null;
};

export type BrowserServiceContext = {
  client: SupabaseClient;
  ownerId: string;
  engine: BrowserEngine;
  now?: () => number;
};

/** AAD binds a stored cookie state to exactly one row, one owner and one site. */
export const browserSiteAad = (rowId: string, ownerId: string, site: string) =>
  `sk|browser_site_sessions|${rowId}|${ownerId}|${site}`;

export type SaveSiteStateResult =
  | { ok: true; id: string; cookieCount: number }
  | { ok: false; code: "ENCRYPTION_NOT_CONFIGURED" | "STATE_SAVE_FAILED"; message: string };

/** Saves the cookie state of one (owner, site) pair encrypted; a row never holds plaintext. */
export async function saveSiteState(client: SupabaseClient, ownerId: string, site: string, cookies: unknown[]): Promise<SaveSiteStateResult> {
  const list = Array.isArray(cookies) ? cookies.slice(0, BROWSER_LIMITS.maxCookieCount) : [];
  const encoded = JSON.stringify({ cookies: list });
  if (encoded.length > BROWSER_LIMITS.maxStoredStateChars) {
    return { ok: false, code: "STATE_SAVE_FAILED", message: "حجم کوکی‌های این سایت برای ذخیره زیاد است." };
  }
  let rowId = crypto.randomUUID();
  try {
    const { data, error } = await client.from("browser_site_sessions").select("id").eq("owner_id", ownerId).eq("site", site).maybeSingle();
    if (error) return { ok: false, code: "STATE_SAVE_FAILED", message: "خواندن نشست ذخیره‌شده انجام نشد." };
    if (data && typeof (data as { id?: unknown }).id === "string") rowId = (data as { id: string }).id;
  } catch {
    return { ok: false, code: "STATE_SAVE_FAILED", message: "خواندن نشست ذخیره‌شده انجام نشد." };
  }
  const cipher = await encryptSecret(encoded, browserSiteAad(rowId, ownerId, site));
  if (!cipher) return { ok: false, code: "ENCRYPTION_NOT_CONFIGURED", message: BROWSER_MESSAGES.encryptionMissing };
  try {
    const { error } = await client.from("browser_site_sessions").upsert({
      id: rowId,
      owner_id: ownerId,
      site,
      state_cipher: cipher,
      key_version: CURRENT_KEY_VERSION,
      cookie_count: list.length,
      updated_at: new Date().toISOString(),
    }, { onConflict: "owner_id,site" });
    if (error) return { ok: false, code: "STATE_SAVE_FAILED", message: "ذخیرهٔ نشست سایت انجام نشد." };
  } catch {
    return { ok: false, code: "STATE_SAVE_FAILED", message: "ذخیرهٔ نشست سایت انجام نشد." };
  }
  return { ok: true, id: rowId, cookieCount: list.length };
}

export type LoadSiteStateResult =
  | { ok: true; state: string | null; cookieCount: number }
  | { ok: false; code: "STATE_UNREADABLE" | "STATE_READ_FAILED" };

/** Decrypts the saved cookie state for one (owner, site) pair. Never returns another user's row. */
export async function loadSiteState(client: SupabaseClient, ownerId: string, site: string): Promise<LoadSiteStateResult> {
  let data: unknown;
  try {
    const result = await client.from("browser_site_sessions").select("id,state_cipher,cookie_count").eq("owner_id", ownerId).eq("site", site).maybeSingle();
    if (result.error) return { ok: false, code: "STATE_READ_FAILED" };
    data = result.data;
  } catch {
    return { ok: false, code: "STATE_READ_FAILED" };
  }
  if (!data) return { ok: true, state: null, cookieCount: 0 };
  const row = data as { id?: unknown; state_cipher?: unknown; cookie_count?: unknown };
  if (typeof row.id !== "string" || typeof row.state_cipher !== "string") return { ok: false, code: "STATE_UNREADABLE" };
  const plain = await decryptSecret(row.state_cipher, browserSiteAad(row.id, ownerId, site));
  if (!plain) return { ok: false, code: "STATE_UNREADABLE" };
  const cookieCount = Number(row.cookie_count ?? 0) || 0;
  return { ok: true, state: plain, cookieCount };
}

/** Safe session shape for the panel: no engine session id and no secret material. */
export function publicBrowserSession(row: BrowserSessionRow, extra: { storedLogin?: boolean } = {}) {
  return {
    id: row.id,
    site: row.site,
    status: row.status,
    currentUrl: row.current_url ?? null,
    currentTitle: row.current_title ?? null,
    tabs: normalizeTabs(row.tabs),
    activeTabId: row.active_tab_id ?? null,
    lastError: row.last_error ?? null,
    lastUsedAt: row.last_used_at ?? null,
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
    expiresAt: row.expires_at ?? null,
    ...(extra.storedLogin !== undefined ? { storedLogin: extra.storedLogin } : {}),
  };
}

const nowOf = (ctx: BrowserServiceContext) => (ctx.now ? ctx.now() : Date.now());
const isoNow = (ctx: BrowserServiceContext) => new Date(nowOf(ctx)).toISOString();

function mapEngineError(error: unknown): never {
  if (error instanceof ApiError) throw error;
  if (error instanceof BrowserEngineError) {
    if (error.code === "PASSWORD_FIELD") throw new ApiError(403, "SENSITIVE_FIELD_BLOCKED", {}, { message: BROWSER_MESSAGES.sensitiveField });
    if (error.code === "BROWSER_SESSION_LOST") throw new ApiError(409, "BROWSER_SESSION_LOST", {}, { message: "نشست مرورگر در سرویس پیدا نشد؛ دوباره بازش کن." });
    if (error.code === "BROWSER_SERVICE_UNREACHABLE") throw new ApiError(502, "BROWSER_SERVICE_UNREACHABLE", {}, { message: "سرویس مرورگر در دسترس نیست؛ کمی بعد دوباره تلاش کن." });
    throw new ApiError(502, "BROWSER_SERVICE_ERROR", {}, { message: "عملیات مرورگر انجام نشد؛ کمی بعد دوباره تلاش کن." });
  }
  throw new ApiError(502, "BROWSER_ENGINE_ERROR", {}, { message: "عملیات مرورگر انجام نشد؛ کمی بعد دوباره تلاش کن." });
}

async function saveSessionPatch(
  ctx: BrowserServiceContext,
  sessionId: string,
  patch: Record<string, unknown>,
  fallback: BrowserSessionRow,
): Promise<BrowserSessionRow> {
  let data: unknown;
  try {
    const result = await ctx.client.from("browser_sessions").update(patch)
      .eq("id", sessionId).eq("owner_id", ctx.ownerId)
      .select(BROWSER_SESSION_COLUMNS).maybeSingle();
    if (result.error) throw result.error;
    data = result.data;
  } catch {
    throw new ApiError(502, "BROWSER_SESSION_SAVE_FAILED", {}, { message: "ذخیرهٔ وضعیت نشست مرورگر انجام نشد." });
  }
  return (data as BrowserSessionRow | null) ?? ({ ...fallback, ...patch } as BrowserSessionRow);
}

/** Loads a session only when it belongs to the caller. Another user's id is a plain 404. */
export async function requireOwnedSession(ctx: BrowserServiceContext, sessionId: string): Promise<BrowserSessionRow> {
  if (!isBrowserUuid(sessionId)) throw new ApiError(400, "INVALID_SESSION", {}, { message: "شناسهٔ نشست مرورگر معتبر نیست." });
  let data: unknown;
  try {
    const result = await ctx.client.from("browser_sessions").select(BROWSER_SESSION_COLUMNS)
      .eq("id", sessionId).eq("owner_id", ctx.ownerId).maybeSingle();
    if (result.error) throw result.error;
    data = result.data;
  } catch {
    throw new ApiError(502, "BROWSER_SESSION_READ_FAILED", {}, { message: "خواندن نشست مرورگر انجام نشد." });
  }
  if (!data) throw new ApiError(404, "BROWSER_SESSION_NOT_FOUND", {}, { message: "نشست مرورگر پیدا نشد." });
  const row = data as BrowserSessionRow;
  if (row.status === "closed" || !row.engine_session_id) {
    throw new ApiError(409, "BROWSER_SESSION_CLOSED", {}, { message: "این نشست مرورگر بسته است؛ دوباره بازش کن." });
  }
  if (row.expires_at && Date.parse(row.expires_at) <= nowOf(ctx)) {
    throw new ApiError(409, "BROWSER_SESSION_EXPIRED", {}, { message: "این نشست منقضی شده است؛ دوباره بازش کن." });
  }
  return row;
}

async function ensureLoginCard(ctx: BrowserServiceContext, session: BrowserSessionRow, page: BrowserPage): Promise<PublicLoginCard> {
  const nowMs = nowOf(ctx);
  const nowIso = new Date(nowMs).toISOString();
  let row: BrowserCardRow | null = null;
  try {
    const { data: existing } = await ctx.client.from("browser_login_cards").select(BROWSER_CARD_COLUMNS)
      .eq("owner_id", ctx.ownerId).eq("session_id", session.id).eq("status", "pending")
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (existing) {
      const card = existing as BrowserCardRow;
      if (!card.expires_at || Date.parse(card.expires_at) > nowMs) {
        const { data: touched } = await ctx.client.from("browser_login_cards").update({
          login_url: page.url,
          live_view_url: session.live_view_url ?? card.live_view_url ?? null,
          message: BROWSER_MESSAGES.loginCard,
        }).eq("id", card.id).eq("owner_id", ctx.ownerId).select(BROWSER_CARD_COLUMNS).maybeSingle();
        row = (touched as BrowserCardRow | null) ?? card;
      } else {
        await ctx.client.from("browser_login_cards").update({ status: "expired", resolved_at: nowIso }).eq("id", card.id).eq("owner_id", ctx.ownerId);
      }
    }
  } catch {
    row = null;
  }
  if (!row) {
    const id = crypto.randomUUID();
    let created: unknown;
    try {
      const result = await ctx.client.from("browser_login_cards").insert({
        id,
        owner_id: ctx.ownerId,
        session_id: session.id,
        site: session.site,
        login_url: page.url,
        live_view_url: session.live_view_url ?? null,
        status: "pending",
        message: BROWSER_MESSAGES.loginCard,
        created_at: nowIso,
        expires_at: new Date(nowMs + BROWSER_LIMITS.loginCardTtlMs).toISOString(),
        resolved_at: null,
      }).select(BROWSER_CARD_COLUMNS).single();
      if (result.error || !result.data) throw result.error ?? new Error("LOGIN_CARD_SAVE_FAILED");
      created = result.data;
    } catch {
      throw new ApiError(502, "LOGIN_CARD_SAVE_FAILED", {}, { message: "ساخت کارت تأیید ورود انجام نشد." });
    }
    row = created as BrowserCardRow;
  }
  return publicLoginCard(row as unknown as Record<string, unknown>);
}

type SettleResult = {
  session: ReturnType<typeof publicBrowserSession>;
  page: ReturnType<typeof publicPage>;
  loginRequired: boolean;
  loginCard: PublicLoginCard | null;
};

/** Applies one real page result: updates tabs/history, creates a login card when needed, saves cookies. */
async function settlePage(
  ctx: BrowserServiceContext,
  session: BrowserSessionRow,
  page: BrowserPage,
  options: { mode: "replace" | "new" },
): Promise<SettleResult> {
  const nowMs = nowOf(ctx);
  const nowIso = new Date(nowMs).toISOString();
  const tabs = normalizeTabs(session.tabs);
  const applied = applyPageToTabs(tabs, session.active_tab_id ?? null, { url: page.url, title: page.title }, options.mode, nowIso);
  const loginWall = detectsLoginWall(page);
  const updated = await saveSessionPatch(ctx, session.id, {
    status: loginWall ? "login_required" : "active",
    current_url: page.url,
    current_title: page.title,
    tabs: applied.tabs,
    active_tab_id: applied.activeTabId,
    last_error: null,
    last_used_at: nowIso,
    updated_at: nowIso,
  }, session);
  if (loginWall) {
    const loginCard = await ensureLoginCard(ctx, updated, page);
    return {
      session: publicBrowserSession(updated),
      page: publicPage({ ...page, loginRequired: true }),
      loginRequired: true,
      loginCard,
    };
  }
  let storedLogin: boolean | undefined;
  try {
    const { cookies } = await ctx.engine.cookies(updated.engine_session_id);
    const saved = await saveSiteState(ctx.client, ctx.ownerId, updated.site, cookies);
    if (saved.ok) storedLogin = saved.cookieCount > 0;
  } catch {
    // Cookie persistence is best effort after a successful page action; the page result still stands.
  }
  return {
    session: publicBrowserSession(updated, storedLogin !== undefined ? { storedLogin } : {}),
    page: publicPage({ ...page, loginRequired: false }),
    loginRequired: false,
    loginCard: null,
  };
}

// ---- Session actions --------------------------------------------------------------------------------

/** Opens the persistent browser of one site, restoring its encrypted cookies first. */
export async function createOrOpenSession(ctx: BrowserServiceContext, body: Record<string, unknown>) {
  if (containsCredentialFields(body)) {
    throw new ApiError(400, "CREDENTIALS_NOT_ACCEPTED", {}, { message: BROWSER_MESSAGES.credentialsRejected });
  }
  const parsed = normalizeOpenInput(body);
  if (!parsed.ok) throw new ApiError(400, parsed.code, {}, { message: parsed.message });
  const { url, site } = parsed.value;
  const nowIso = isoNow(ctx);
  let existing: BrowserSessionRow | null = null;
  try {
    const { data, error } = await ctx.client.from("browser_sessions").select(BROWSER_SESSION_COLUMNS)
      .eq("owner_id", ctx.ownerId).eq("site", site).maybeSingle();
    if (error) throw error;
    existing = (data as BrowserSessionRow | null) ?? null;
  } catch {
    throw new ApiError(502, "BROWSER_SESSION_READ_FAILED", {}, { message: "خواندن نشست مرورگر انجام نشد." });
  }
  if (existing && existing.status !== "closed" && existing.engine_session_id) {
    const result = await openUrl(ctx, existing.id, { url, newTab: false });
    return { ...result, created: false };
  }
  const saved = await loadSiteState(ctx.client, ctx.ownerId, site);
  const storageState = saved.ok ? saved.state : null;
  let created: { id: string; liveViewUrl: string | null; page: BrowserPage };
  try {
    created = await ctx.engine.createSession({ url, storageState });
  } catch (error) {
    mapEngineError(error);
  }
  const tab: BrowserTab = { id: newBrowserTabId(), url: created.page.url, title: created.page.title, createdAt: nowIso };
  const patch = {
    owner_id: ctx.ownerId,
    site,
    status: "active" as const,
    engine_session_id: created.id,
    current_url: created.page.url,
    current_title: created.page.title,
    tabs: [tab],
    active_tab_id: tab.id,
    live_view_url: created.liveViewUrl ?? null,
    last_error: null,
    last_used_at: nowIso,
    updated_at: nowIso,
  };
  let row: BrowserSessionRow;
  try {
    if (existing) {
      const { data, error } = await ctx.client.from("browser_sessions").update(patch)
        .eq("id", existing.id).eq("owner_id", ctx.ownerId)
        .select(BROWSER_SESSION_COLUMNS).maybeSingle();
      if (error || !data) throw error ?? new Error("SESSION_SAVE_FAILED");
      row = data as BrowserSessionRow;
    } else {
      const { data, error } = await ctx.client.from("browser_sessions")
        .insert({ id: crypto.randomUUID(), ...patch, created_at: nowIso })
        .select(BROWSER_SESSION_COLUMNS).single();
      if (error || !data) throw error ?? new Error("SESSION_SAVE_FAILED");
      row = data as BrowserSessionRow;
    }
  } catch {
    throw new ApiError(502, "BROWSER_SESSION_SAVE_FAILED", {}, { message: "ذخیرهٔ نشست مرورگر انجام نشد." });
  }
  const result = await settlePage(ctx, row, created.page, { mode: "replace" });
  return { ...result, created: true };
}

/** Opens a URL in one owned session. A session never leaves its own site. */
export async function openUrl(ctx: BrowserServiceContext, sessionId: string, body: Record<string, unknown>) {
  if (containsCredentialFields(body)) {
    throw new ApiError(400, "CREDENTIALS_NOT_ACCEPTED", {}, { message: BROWSER_MESSAGES.credentialsRejected });
  }
  const session = await requireOwnedSession(ctx, sessionId);
  const parsed = normalizeOpenInput(body);
  if (!parsed.ok) throw new ApiError(400, parsed.code, {}, { message: parsed.message });
  if (parsed.value.site !== session.site) {
    throw new ApiError(400, "SITE_MISMATCH", {}, { message: "این نشست برای سایت دیگری است؛ برای این آدرس یک نشست جدا باز کن." });
  }
  let page: BrowserPage;
  try {
    page = await ctx.engine.navigate(session.engine_session_id, { url: parsed.value.url });
  } catch (error) {
    mapEngineError(error);
  }
  return settlePage(ctx, session, page, { mode: parsed.value.newTab ? "new" : "replace" });
}

export async function readPageText(ctx: BrowserServiceContext, sessionId: string, body: Record<string, unknown>) {
  const session = await requireOwnedSession(ctx, sessionId);
  const parsed = normalizeTextInput(body);
  if (!parsed.ok) throw new ApiError(400, parsed.code, {}, { message: parsed.message });
  let page: BrowserPage & { text: string };
  try {
    page = await ctx.engine.text(session.engine_session_id, { maxChars: parsed.value.maxChars });
  } catch (error) {
    mapEngineError(error);
  }
  return settlePage(ctx, session, { ...page, text: boundText(page.text, parsed.value.maxChars) }, { mode: "replace" });
}

export async function clickElement(ctx: BrowserServiceContext, sessionId: string, body: Record<string, unknown>) {
  const session = await requireOwnedSession(ctx, sessionId);
  const parsed = normalizeClickInput(body);
  if (!parsed.ok) throw new ApiError(400, parsed.code, {}, { message: parsed.message });
  let page: BrowserPage;
  try {
    page = await ctx.engine.click(session.engine_session_id, parsed.value);
  } catch (error) {
    mapEngineError(error);
  }
  return settlePage(ctx, session, page, { mode: "replace" });
}

export async function typeInField(ctx: BrowserServiceContext, sessionId: string, body: Record<string, unknown>) {
  const session = await requireOwnedSession(ctx, sessionId);
  const parsed = normalizeTypeInput(body);
  if (!parsed.ok) throw new ApiError(parsed.code === "SENSITIVE_FIELD_BLOCKED" ? 403 : 400, parsed.code, {}, { message: parsed.message });
  let page: BrowserPage & { passwordField?: boolean };
  try {
    page = await ctx.engine.type(session.engine_session_id, parsed.value);
  } catch (error) {
    mapEngineError(error);
  }
  if (page.passwordField === true) throw new ApiError(403, "SENSITIVE_FIELD_BLOCKED", {}, { message: BROWSER_MESSAGES.sensitiveField });
  return settlePage(ctx, session, page, { mode: "replace" });
}

export async function scrollPage(ctx: BrowserServiceContext, sessionId: string, body: Record<string, unknown>) {
  const session = await requireOwnedSession(ctx, sessionId);
  const parsed = normalizeScrollInput(body);
  if (!parsed.ok) throw new ApiError(400, parsed.code, {}, { message: parsed.message });
  let page: BrowserPage;
  try {
    page = await ctx.engine.scroll(session.engine_session_id, parsed.value);
  } catch (error) {
    mapEngineError(error);
  }
  return settlePage(ctx, session, page, { mode: "replace" });
}

export async function takeScreenshot(ctx: BrowserServiceContext, sessionId: string, body: Record<string, unknown>) {
  const session = await requireOwnedSession(ctx, sessionId);
  const parsed = normalizeScreenshotInput(body);
  if (!parsed.ok) throw new ApiError(400, parsed.code, {}, { message: parsed.message });
  let raw: unknown;
  try {
    raw = await ctx.engine.screenshot(session.engine_session_id, parsed.value);
  } catch (error) {
    mapEngineError(error);
  }
  const screenshot = normalizeScreenshot(raw);
  const nowIso = isoNow(ctx);
  const updated = await saveSessionPatch(ctx, session.id, { last_used_at: nowIso, updated_at: nowIso }, session);
  return { session: publicBrowserSession(updated), screenshot };
}

export async function readPageForm(ctx: BrowserServiceContext, sessionId: string, body: Record<string, unknown>) {
  const session = await requireOwnedSession(ctx, sessionId);
  const parsed = normalizeFormReadInput(body);
  if (!parsed.ok) throw new ApiError(400, parsed.code, {}, { message: parsed.message });
  let raw: unknown;
  try {
    raw = await ctx.engine.readForm(session.engine_session_id, parsed.value);
  } catch (error) {
    mapEngineError(error);
  }
  return { session: publicBrowserSession(session), form: normalizeForm(raw) };
}

export async function fillPageForm(ctx: BrowserServiceContext, sessionId: string, body: Record<string, unknown>) {
  const session = await requireOwnedSession(ctx, sessionId);
  const parsed = normalizeFormFillInput(body);
  if (!parsed.ok) throw new ApiError(parsed.code === "SENSITIVE_FIELD_BLOCKED" ? 403 : 400, parsed.code, {}, { message: parsed.message });
  let page: BrowserPage & { passwordField?: boolean };
  try {
    page = await ctx.engine.fillForm(session.engine_session_id, parsed.value);
  } catch (error) {
    mapEngineError(error);
  }
  if (page.passwordField === true) throw new ApiError(403, "SENSITIVE_FIELD_BLOCKED", {}, { message: BROWSER_MESSAGES.sensitiveField });
  return settlePage(ctx, session, page, { mode: "replace" });
}

/** One step back: browser history first, then the previous tab of this session. */
export async function goBack(ctx: BrowserServiceContext, sessionId: string) {
  const session = await requireOwnedSession(ctx, sessionId);
  let page: BrowserPage & { wentBack?: boolean };
  try {
    page = await ctx.engine.back(session.engine_session_id);
  } catch (error) {
    mapEngineError(error);
  }
  if (page.wentBack === false) {
    const tabs = normalizeTabs(session.tabs);
    const previous = previousTab(tabs, session.active_tab_id ?? null);
    if (previous) {
      let navigated: BrowserPage;
      try {
        navigated = await ctx.engine.navigate(session.engine_session_id, { url: previous.url });
      } catch (error) {
        mapEngineError(error);
      }
      const switched: BrowserSessionRow = { ...session, tabs, active_tab_id: previous.id };
      const result = await settlePage(ctx, switched, navigated, { mode: "replace" });
      return { ...result, switchedTab: true, tabId: previous.id };
    }
  }
  const result = await settlePage(ctx, session, page, { mode: "replace" });
  return { ...result, switchedTab: false };
}

export async function listSessionTabs(ctx: BrowserServiceContext, sessionId: string) {
  const session = await requireOwnedSession(ctx, sessionId);
  return { session: publicBrowserSession(session), tabs: normalizeTabs(session.tabs), activeTabId: session.active_tab_id ?? null };
}

export async function activateSessionTab(ctx: BrowserServiceContext, sessionId: string, rawTabId: unknown) {
  const session = await requireOwnedSession(ctx, sessionId);
  const parsed = normalizeTabId(rawTabId);
  if (!parsed.ok) throw new ApiError(400, parsed.code, {}, { message: parsed.message });
  const tabs = normalizeTabs(session.tabs);
  const tab = tabs.find(item => item.id === parsed.value);
  if (!tab) throw new ApiError(404, "BROWSER_TAB_NOT_FOUND", {}, { message: "این تب در نشست مرورگر پیدا نشد." });
  let page: BrowserPage;
  try {
    page = await ctx.engine.navigate(session.engine_session_id, { url: tab.url });
  } catch (error) {
    mapEngineError(error);
  }
  const switched: BrowserSessionRow = { ...session, tabs, active_tab_id: tab.id };
  const result = await settlePage(ctx, switched, page, { mode: "replace" });
  return { ...result, tabId: tab.id };
}

export async function listBrowserSessions(ctx: BrowserServiceContext) {
  let data: unknown;
  try {
    const result = await ctx.client.from("browser_sessions").select(BROWSER_SESSION_COLUMNS)
      .eq("owner_id", ctx.ownerId).order("last_used_at", { ascending: false }).limit(50);
    if (result.error) throw result.error;
    data = result.data;
  } catch {
    throw new ApiError(502, "BROWSER_SESSIONS_READ_FAILED", {}, { message: "خواندن نشست‌های مرورگر انجام نشد." });
  }
  return { sessions: ((data ?? []) as BrowserSessionRow[]).map(row => publicBrowserSession(row)) };
}

export async function getBrowserSession(ctx: BrowserServiceContext, sessionId: string) {
  if (!isBrowserUuid(sessionId)) throw new ApiError(400, "INVALID_SESSION", {}, { message: "شناسهٔ نشست مرورگر معتبر نیست." });
  let data: unknown;
  try {
    const result = await ctx.client.from("browser_sessions").select(BROWSER_SESSION_COLUMNS)
      .eq("id", sessionId).eq("owner_id", ctx.ownerId).maybeSingle();
    if (result.error) throw result.error;
    data = result.data;
  } catch {
    throw new ApiError(502, "BROWSER_SESSION_READ_FAILED", {}, { message: "خواندن نشست مرورگر انجام نشد." });
  }
  if (!data) throw new ApiError(404, "BROWSER_SESSION_NOT_FOUND", {}, { message: "نشست مرورگر پیدا نشد." });
  return { session: publicBrowserSession(data as BrowserSessionRow) };
}

/** Closes the remote browser of one owned session and cancels its pending login cards. */
export async function closeBrowserSession(ctx: BrowserServiceContext, sessionId: string) {
  if (!isBrowserUuid(sessionId)) throw new ApiError(400, "INVALID_SESSION", {}, { message: "شناسهٔ نشست مرورگر معتبر نیست." });
  let data: unknown;
  try {
    const result = await ctx.client.from("browser_sessions").select(BROWSER_SESSION_COLUMNS)
      .eq("id", sessionId).eq("owner_id", ctx.ownerId).maybeSingle();
    if (result.error) throw result.error;
    data = result.data;
  } catch {
    throw new ApiError(502, "BROWSER_SESSION_READ_FAILED", {}, { message: "خواندن نشست مرورگر انجام نشد." });
  }
  if (!data) throw new ApiError(404, "BROWSER_SESSION_NOT_FOUND", {}, { message: "نشست مرورگر پیدا نشد." });
  const row = data as BrowserSessionRow;
  if (row.engine_session_id) {
    try { await ctx.engine.closeSession(row.engine_session_id); } catch { /* the remote session may already be gone */ }
  }
  const nowIso = isoNow(ctx);
  try {
    await ctx.client.from("browser_login_cards").update({ status: "cancelled", resolved_at: nowIso })
      .eq("session_id", sessionId).eq("owner_id", ctx.ownerId).eq("status", "pending");
  } catch { /* closing must still work when a card update fails */ }
  await saveSessionPatch(ctx, sessionId, {
    status: "closed", engine_session_id: "", live_view_url: null, last_used_at: nowIso, updated_at: nowIso,
  }, row);
  return { closed: true };
}

// ---- Login cards ------------------------------------------------------------------------------------

export async function listPendingLoginCards(ctx: BrowserServiceContext) {
  let data: unknown;
  try {
    const result = await ctx.client.from("browser_login_cards").select(BROWSER_CARD_COLUMNS)
      .eq("owner_id", ctx.ownerId).eq("status", "pending")
      .order("created_at", { ascending: false }).limit(20);
    if (result.error) throw result.error;
    data = result.data;
  } catch {
    throw new ApiError(502, "LOGIN_CARDS_READ_FAILED", {}, { message: "خواندن کارت‌های تأیید ورود انجام نشد." });
  }
  const nowMs = nowOf(ctx);
  const nowIso = new Date(nowMs).toISOString();
  const cards: PublicLoginCard[] = [];
  for (const item of (data ?? []) as BrowserCardRow[]) {
    if (item.expires_at && Date.parse(item.expires_at) <= nowMs) {
      try {
        await ctx.client.from("browser_login_cards").update({ status: "expired", resolved_at: nowIso })
          .eq("id", item.id).eq("owner_id", ctx.ownerId);
      } catch { /* best effort */ }
      continue;
    }
    cards.push(publicLoginCard(item as unknown as Record<string, unknown>));
  }
  return { cards };
}

/**
 * The member finished logging in themselves in the remote browser. The server only checks that the
 * login wall is gone, then encrypts and saves the site cookies for this owner and site.
 * A password, 2FA code, cookie or token in the request body is always rejected and never stored.
 */
export async function completeLoginCard(ctx: BrowserServiceContext, cardId: string, body: Record<string, unknown>) {
  if (containsCredentialFields(body)) {
    throw new ApiError(400, "CREDENTIALS_NOT_ACCEPTED", {}, { message: BROWSER_MESSAGES.credentialsRejected });
  }
  if (!isBrowserUuid(cardId)) throw new ApiError(400, "INVALID_CARD", {}, { message: "شناسهٔ کارت تأیید ورود معتبر نیست." });
  const nowMs = nowOf(ctx);
  const nowIso = new Date(nowMs).toISOString();
  let data: unknown;
  try {
    const result = await ctx.client.from("browser_login_cards").select(BROWSER_CARD_COLUMNS)
      .eq("id", cardId).eq("owner_id", ctx.ownerId).maybeSingle();
    if (result.error) throw result.error;
    data = result.data;
  } catch {
    throw new ApiError(502, "LOGIN_CARD_READ_FAILED", {}, { message: "خواندن کارت تأیید ورود انجام نشد." });
  }
  if (!data) throw new ApiError(404, "LOGIN_CARD_NOT_FOUND", {}, { message: "کارت تأیید ورود پیدا نشد." });
  const card = data as BrowserCardRow;
  if (card.status !== "pending") throw new ApiError(409, "LOGIN_CARD_NOT_PENDING", {}, { message: "این کارت تأیید ورود دیگر باز نیست." });
  if (card.expires_at && Date.parse(card.expires_at) <= nowMs) {
    try {
      await ctx.client.from("browser_login_cards").update({ status: "expired", resolved_at: nowIso })
        .eq("id", card.id).eq("owner_id", ctx.ownerId);
    } catch { /* best effort */ }
    throw new ApiError(410, "LOGIN_CARD_EXPIRED", {}, { message: BROWSER_MESSAGES.loginCardExpired });
  }
  const session = await requireOwnedSession(ctx, card.session_id);
  let page: BrowserPage & { text: string };
  try {
    page = await ctx.engine.text(session.engine_session_id, { maxChars: BROWSER_LIMITS.defaultTextChars });
  } catch (error) {
    mapEngineError(error);
  }
  if (detectsLoginWall(page)) {
    await saveSessionPatch(ctx, session.id, {
      status: "login_required", current_url: page.url, current_title: page.title, last_used_at: nowIso, updated_at: nowIso,
    }, session);
    throw new ApiError(409, "LOGIN_NOT_COMPLETED", {}, { message: BROWSER_MESSAGES.loginNotCompleted });
  }
  let cookies: unknown[];
  try {
    cookies = (await ctx.engine.cookies(session.engine_session_id)).cookies;
  } catch (error) {
    mapEngineError(error);
  }
  const saved = await saveSiteState(ctx.client, ctx.ownerId, session.site, cookies);
  if (!saved.ok) {
    throw new ApiError(saved.code === "ENCRYPTION_NOT_CONFIGURED" ? 503 : 502, saved.code, {}, { message: saved.message });
  }
  let updatedCard: unknown;
  try {
    const result = await ctx.client.from("browser_login_cards").update({ status: "completed", resolved_at: nowIso })
      .eq("id", card.id).eq("owner_id", ctx.ownerId).select(BROWSER_CARD_COLUMNS).maybeSingle();
    updatedCard = result.data;
  } catch { /* the session still becomes active; the card row is already pending->completed below */ }
  const tabs = normalizeTabs(session.tabs);
  const applied = applyPageToTabs(tabs, session.active_tab_id ?? null, { url: page.url, title: page.title }, "replace", nowIso);
  const updatedSession = await saveSessionPatch(ctx, session.id, {
    status: "active",
    current_url: page.url,
    current_title: page.title,
    tabs: applied.tabs,
    active_tab_id: applied.activeTabId,
    last_error: null,
    last_used_at: nowIso,
    updated_at: nowIso,
  }, session);
  const finalCard = (updatedCard as BrowserCardRow | null) ?? { ...card, status: "completed", resolved_at: nowIso };
  return {
    card: publicLoginCard(finalCard as unknown as Record<string, unknown>),
    session: publicBrowserSession(updatedSession, { storedLogin: true }),
    storedCookies: saved.cookieCount,
  };
}

export async function cancelLoginCard(ctx: BrowserServiceContext, cardId: string) {
  if (!isBrowserUuid(cardId)) throw new ApiError(400, "INVALID_CARD", {}, { message: "شناسهٔ کارت تأیید ورود معتبر نیست." });
  let data: unknown;
  try {
    const result = await ctx.client.from("browser_login_cards").select(BROWSER_CARD_COLUMNS)
      .eq("id", cardId).eq("owner_id", ctx.ownerId).maybeSingle();
    if (result.error) throw result.error;
    data = result.data;
  } catch {
    throw new ApiError(502, "LOGIN_CARD_READ_FAILED", {}, { message: "خواندن کارت تأیید ورود انجام نشد." });
  }
  if (!data) throw new ApiError(404, "LOGIN_CARD_NOT_FOUND", {}, { message: "کارت تأیید ورود پیدا نشد." });
  const card = data as BrowserCardRow;
  if (card.status !== "pending") return { card: publicLoginCard(card as unknown as Record<string, unknown>) };
  const nowIso = isoNow(ctx);
  let updated: unknown;
  try {
    const result = await ctx.client.from("browser_login_cards").update({ status: "cancelled", resolved_at: nowIso })
      .eq("id", cardId).eq("owner_id", ctx.ownerId).select(BROWSER_CARD_COLUMNS).maybeSingle();
    updated = result.data;
  } catch { /* return the local cancellation shape */ }
  const finalCard = (updated as BrowserCardRow | null) ?? { ...card, status: "cancelled", resolved_at: nowIso };
  return { card: publicLoginCard(finalCard as unknown as Record<string, unknown>) };
}

export type { BrowserConfigState };
