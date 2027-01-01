/**
 * Persistent browser module: pure schema and policy helpers.
 *
 * This file has no I/O and never sees a secret value. Every route validates its input here, and
 * every browser session is keyed by (owner, site) so one user can never reach another user's
 * browser or cookies.
 */
import { entitlementState, SUBSCRIPTION_REQUIRED_MESSAGE, type EntitlementReason } from "../social/entitlement";
import { profileKindFor } from "../lib/roles";

/** Settings the module needs. Without any of them every action route is disabled with a clear message. */
export const BROWSER_SETTING_NAMES = ["BROWSER_SERVICE_URL", "BROWSER_SERVICE_TOKEN", "SK_PROVIDER_ENCRYPTION_KEY"] as const;

export const BROWSER_LIMITS = {
  maxUrlLength: 2048,
  maxTextChars: 20_000,
  defaultTextChars: 8_000,
  maxTypeChars: 4_000,
  maxSelectorChars: 300,
  maxFormFields: 50,
  maxTabs: 20,
  maxScreenshotChars: 4_500_000,
  maxScrollAmount: 5_000,
  defaultScrollAmount: 600,
  maxCookieCount: 500,
  maxStoredStateChars: 300_000,
  loginCardTtlMs: 15 * 60_000,
} as const;

export const BROWSER_MESSAGES = {
  notConfigured: (missing: string[]) => `ماژول «مرورگر پایدار» غیرفعال است. این تنظیم‌ها روی سرور کم است: ${missing.join("، ")}.`,
  encryptionMissing: "کلید رمزنگاری روی سرور تنظیم نشده است؛ نشست سایت ذخیره نمی‌شود.",
  loginCard: "این سایت ورود لازم دارد. در همین کارت خودت وارد شو. رمز عبور یا کد دومرحله‌ای را در چت نفرست؛ پنل آن را نمی‌پرسد و ذخیره نمی‌کند.",
  credentialsRejected: "رمز عبور یا کد دومرحله‌ای از این مسیر پذیرفته نمی‌شود. ورود را خودت در کارت تأیید ورود انجام بده.",
  loginNotCompleted: "ورود هنوز کامل نشده است. در کارت وارد شو و دوباره تأیید کن.",
  loginCardExpired: "زمان کارت تأیید ورود گذشته است؛ صفحه را دوباره باز کن تا کارت تازه ساخته شود.",
  sensitiveField: "رمز عبور یا کد دومرحله‌ای از این مسیر پر نمی‌شود. ورود را خودت در کارت تأیید ورود انجام بده.",
} as const;

// ---- Runtime configuration -------------------------------------------------------------------------

export type BrowserConfigState = {
  configured: boolean;
  missing: string[];
  serviceUrl: string;
  serviceToken: string;
  message: string | null;
};

/** Reads the required settings from a plain name/value map (Worker bindings or process.env). */
export function browserConfigState(values: Record<string, string | undefined>): BrowserConfigState {
  const read = (name: string) => (typeof values[name] === "string" ? values[name]!.trim() : "");
  const serviceUrl = read("BROWSER_SERVICE_URL").replace(/\/+$/, "");
  const serviceToken = read("BROWSER_SERVICE_TOKEN");
  const missing: string[] = [];
  let invalidUrl = false;
  if (!serviceUrl) missing.push("BROWSER_SERVICE_URL");
  else if (!/^https?:\/\/[^\s]+$/i.test(serviceUrl)) {
    missing.push("BROWSER_SERVICE_URL");
    invalidUrl = true;
  }
  if (!serviceToken) missing.push("BROWSER_SERVICE_TOKEN");
  if (!read("SK_PROVIDER_ENCRYPTION_KEY")) missing.push("SK_PROVIDER_ENCRYPTION_KEY");
  const configured = missing.length === 0;
  const message = configured
    ? null
    : `${BROWSER_MESSAGES.notConfigured(missing)}${invalidUrl ? " نشانی سرویس مرورگر معتبر نیست (باید با http یا https شروع شود)." : ""}`;
  return { configured, missing, serviceUrl, serviceToken, message };
}

// ---- Access: same role gate and same plan gate as the rest of the panel ---------------------------

export type BrowserPlanState = {
  allowed: boolean;
  reason: EntitlementReason;
  message: string | null;
};

export type BrowserAccess = {
  allowed: boolean;
  role: "member" | "admin" | "owner";
  reason: "active" | EntitlementReason | "NOT_CONFIGURED";
  message: string | null;
  missing: string[];
  config: { configured: boolean; missing: string[] };
};

/**
 * The panel gate, unchanged: any signed-in, non-suspended member (member, admin or owner) needs the
 * same active subscription the panel already requires for premium modules. Then the browser service
 * and encryption key must be configured, otherwise the route stays disabled and says what is missing.
 */
export function browserAccessState(input: {
  role: string | null | undefined;
  entitlement: BrowserPlanState | null | undefined;
  config: BrowserConfigState;
}): BrowserAccess {
  const role = profileKindFor(input.role);
  const entitlement = input.entitlement ?? entitlementState(null);
  const config = { configured: input.config.configured, missing: [...input.config.missing] };
  if (!entitlement.allowed) {
    return {
      allowed: false,
      role,
      reason: entitlement.reason,
      message: entitlement.message ?? SUBSCRIPTION_REQUIRED_MESSAGE,
      missing: [],
      config,
    };
  }
  if (!input.config.configured) {
    return {
      allowed: false,
      role,
      reason: "NOT_CONFIGURED",
      message: input.config.message ?? BROWSER_MESSAGES.notConfigured(input.config.missing),
      missing: [...input.config.missing],
      config,
    };
  }
  return { allowed: true, role, reason: "active", message: null, missing: [], config };
}

// ---- URL validation ---------------------------------------------------------------------------------

export type Normalized<T> = { ok: true; value: T } | { ok: false; code: string; message: string };
export type UrlResult = { ok: true; url: string; site: string } | { ok: false; code: string; message: string };

const fail = (code: string, message: string): { ok: false; code: string; message: string } => ({ ok: false, code, message });
const ok = <T>(value: T): Normalized<T> => ({ ok: true, value });

function isPrivateHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/\.$/, "");
  if (!host) return true;
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return true;
  if (host === "::1" || host === "[::1]" || host === "::" || host === "[::]" || host === "0.0.0.0") return true;
  if (host.startsWith("[fc") || host.startsWith("[fd") || host.startsWith("[fe80")) return true;
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  // A single-label host has no public TLD; treat it as an internal name.
  if (!host.includes(".") && !host.startsWith("[")) return true;
  return false;
}

/** Accepts only public http/https URLs. The site key is the host (+ port), never a path or query. */
export function normalizeBrowserUrl(raw: unknown): UrlResult {
  if (typeof raw !== "string") return fail("INVALID_URL", "نشانی صفحه لازم است.");
  const value = raw.trim();
  if (!value) return fail("INVALID_URL", "نشانی صفحه خالی است.");
  if (value.length > BROWSER_LIMITS.maxUrlLength) return fail("INVALID_URL", "نشانی صفحه خیلی بلند است.");
  let url: URL;
  try { url = new URL(value); } catch { return fail("INVALID_URL", "نشانی صفحه معتبر نیست."); }
  if (url.protocol !== "http:" && url.protocol !== "https:") return fail("INVALID_URL", "فقط نشانی http یا https مجاز است.");
  if (url.username || url.password) return fail("INVALID_URL", "نشانی با نام کاربری یا رمز مجاز نیست.");
  if (isPrivateHost(url.hostname)) return fail("URL_NOT_ALLOWED", "نشانی‌های محلی و داخلی در مرورگر پنل باز نمی‌شوند.");
  return { ok: true, url: url.toString(), site: url.host.toLowerCase() };
}

// ---- Element, typing, form and scroll input ---------------------------------------------------------

const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;
const SENSITIVE_SELECTOR = /(password|passwd|passcode|one[-_ ]?time|two[-_ ]?factor|\botp\b|\b2fa\b|\btotp\b|verification[-_ ]?code|auth[-_ ]?code|sms[-_ ]?code|security[-_ ]?code)/i;

/** True for selectors that point at a password or one-time-code field. Those are never filled here. */
export function isSensitiveSelector(selector: string): boolean {
  return SENSITIVE_SELECTOR.test(selector);
}

function selectorValue(raw: unknown, label = "selector"): Normalized<string> {
  if (typeof raw !== "string") return fail("INVALID_SELECTOR", `${label} لازم است.`);
  const value = raw.trim();
  if (!value) return fail("INVALID_SELECTOR", `${label} خالی است.`);
  if (value.length > BROWSER_LIMITS.maxSelectorChars) return fail("INVALID_SELECTOR", `${label} خیلی بلند است.`);
  if (CONTROL_CHARS.test(value)) return fail("INVALID_SELECTOR", `${label} نویسهٔ نامعتبر دارد.`);
  return ok(value);
}

export type ClickInput = { selector?: string; text?: string };
export function normalizeClickInput(body: Record<string, unknown>): Normalized<ClickInput> {
  const selector = typeof body.selector === "string" && body.selector.trim() ? body.selector : "";
  const text = typeof body.text === "string" && body.text.trim() ? body.text.trim().slice(0, 200) : "";
  if (selector && text) return fail("INVALID_CLICK", "فقط یکی از selector یا text را بده.");
  if (!selector && !text) return fail("CLICK_TARGET_REQUIRED", "برای کلیک، selector یا متن المان لازم است.");
  if (selector) {
    const checked = selectorValue(selector);
    if (!checked.ok) return checked;
    return ok({ selector: checked.value });
  }
  if (CONTROL_CHARS.test(text)) return fail("INVALID_CLICK", "متن کلیک نویسهٔ نامعتبر دارد.");
  return ok({ text });
}

export type TypeInput = { selector: string; text: string; submit: boolean };
export function normalizeTypeInput(body: Record<string, unknown>): Normalized<TypeInput> {
  const selector = selectorValue(body.selector);
  if (!selector.ok) return selector;
  if (isSensitiveSelector(selector.value)) return fail("SENSITIVE_FIELD_BLOCKED", BROWSER_MESSAGES.sensitiveField);
  if (typeof body.text !== "string" || body.text.length === 0) return fail("TEXT_REQUIRED", "متن برای تایپ خالی است.");
  if (body.text.length > BROWSER_LIMITS.maxTypeChars) return fail("TEXT_TOO_LONG", "متن برای تایپ خیلی بلند است.");
  if (body.text.includes("\u0000")) return fail("TEXT_REQUIRED", "متن برای تایپ نویسهٔ نامعتبر دارد.");
  return ok({ selector: selector.value, text: body.text, submit: body.submit === true });
}

export type ScrollInput = { direction: "up" | "down"; amount: number };
export function normalizeScrollInput(body: Record<string, unknown>): Normalized<ScrollInput> {
  const rawDirection = body.direction;
  if (rawDirection !== undefined && rawDirection !== "up" && rawDirection !== "down") {
    return fail("INVALID_SCROLL", "جهت اسکرول باید up یا down باشد.");
  }
  const direction = rawDirection === "up" ? "up" : "down";
  let amount: number = BROWSER_LIMITS.defaultScrollAmount;
  if (body.amount !== undefined) {
    const parsed = Number(body.amount);
    if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < 1 || parsed > BROWSER_LIMITS.maxScrollAmount) {
      return fail("INVALID_SCROLL", "مقدار اسکرول باید عدد صحیح بین ۱ تا ۵۰۰۰ باشد.");
    }
    amount = parsed;
  }
  return ok({ direction, amount });
}

export type OpenInput = { url: string; site: string; newTab: boolean };
export function normalizeOpenInput(body: Record<string, unknown>): Normalized<OpenInput> {
  const url = normalizeBrowserUrl(body.url);
  if (!url.ok) return url;
  return ok({ url: url.url, site: url.site, newTab: body.newTab === true });
}

export type ScreenshotInput = { fullPage: boolean };
export function normalizeScreenshotInput(body: Record<string, unknown>): Normalized<ScreenshotInput> {
  return ok({ fullPage: body.fullPage === true });
}

export type FormReadInput = { formSelector?: string };
export function normalizeFormReadInput(body: Record<string, unknown>): Normalized<FormReadInput> {
  if (body.formSelector === undefined || body.formSelector === "") return ok({});
  const selector = selectorValue(body.formSelector, "formSelector");
  if (!selector.ok) return selector;
  return ok({ formSelector: selector.value });
}

export type FormFillField = { selector: string; value: string };
export type FormFillInput = { formSelector?: string; fields: FormFillField[]; submit: boolean };
export function normalizeFormFillInput(body: Record<string, unknown>): Normalized<FormFillInput> {
  if (!Array.isArray(body.fields) || body.fields.length === 0) return fail("FORM_FIELDS_REQUIRED", "فهرست فیلدهای فرم خالی است.");
  if (body.fields.length > BROWSER_LIMITS.maxFormFields) return fail("FORM_TOO_LARGE", "تعداد فیلدهای فرم خیلی زیاد است.");
  let formSelector: string | undefined;
  if (body.formSelector !== undefined && body.formSelector !== "") {
    const checked = selectorValue(body.formSelector, "formSelector");
    if (!checked.ok) return checked;
    formSelector = checked.value;
  }
  const fields: FormFillField[] = [];
  for (const item of body.fields) {
    if (!item || typeof item !== "object") return fail("INVALID_FORM_FIELD", "فیلد فرم معتبر نیست.");
    const row = item as Record<string, unknown>;
    const selector = selectorValue(row.selector);
    if (!selector.ok) return selector;
    if (isSensitiveSelector(selector.value)) return fail("SENSITIVE_FIELD_BLOCKED", BROWSER_MESSAGES.sensitiveField);
    if (typeof row.value !== "string") return fail("INVALID_FORM_FIELD", "مقدار فیلد فرم باید متن باشد.");
    if (row.value.length > BROWSER_LIMITS.maxTypeChars) return fail("TEXT_TOO_LONG", "مقدار فیلد فرم خیلی بلند است.");
    fields.push({ selector: selector.value, value: row.value });
  }
  return ok({ ...(formSelector ? { formSelector } : {}), fields, submit: body.submit === true });
}

export function normalizeTextInput(body: Record<string, unknown>): Normalized<{ maxChars: number }> {
  let maxChars: number = BROWSER_LIMITS.defaultTextChars;
  if (body.maxChars !== undefined) {
    const parsed = Number(body.maxChars);
    if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < 100 || parsed > BROWSER_LIMITS.maxTextChars) {
      return fail("INVALID_TEXT_LIMIT", "سقف متن باید عدد صحیح بین ۱۰۰ تا ۲۰۰۰۰ باشد.");
    }
    maxChars = parsed;
  }
  return ok({ maxChars });
}

export function normalizeTabId(raw: unknown): Normalized<string> {
  if (typeof raw !== "string" || !/^[A-Za-z0-9_-]{4,80}$/.test(raw)) return fail("INVALID_TAB", "شناسهٔ تب معتبر نیست.");
  return ok(raw);
}

export function isBrowserUuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

// ---- Tabs ---------------------------------------------------------------------------------------

export type BrowserTab = { id: string; url: string; title: string; createdAt: string };

export function newBrowserTabId(): string {
  const random = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID().replace(/-/g, "").slice(0, 16)
    : Math.random().toString(36).slice(2, 18);
  return `tab_${random}`;
}

export function normalizeTabs(raw: unknown): BrowserTab[] {
  const list = Array.isArray(raw) ? raw : [];
  const tabs: BrowserTab[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    if (typeof row.id !== "string" || !row.id || typeof row.url !== "string") continue;
    tabs.push({
      id: row.id.slice(0, 80),
      url: row.url.slice(0, BROWSER_LIMITS.maxUrlLength),
      title: typeof row.title === "string" ? row.title.slice(0, 300) : "",
      createdAt: typeof row.createdAt === "string" ? row.createdAt : "",
    });
    if (tabs.length >= BROWSER_LIMITS.maxTabs) break;
  }
  return tabs;
}

/** Updates the active tab with the new page, or opens a fresh tab when `mode` is "new". */
export function applyPageToTabs(
  tabs: BrowserTab[],
  activeTabId: string | null,
  page: { url: string; title: string },
  mode: "replace" | "new",
  nowIso: string,
): { tabs: BrowserTab[]; activeTabId: string } {
  if (mode === "new") {
    const tab: BrowserTab = { id: newBrowserTabId(), url: page.url, title: page.title, createdAt: nowIso };
    return { tabs: [...tabs, tab].slice(-BROWSER_LIMITS.maxTabs), activeTabId: tab.id };
  }
  const active = tabs.find(tab => tab.id === activeTabId);
  if (active) {
    return { tabs: tabs.map(tab => tab.id === active.id ? { ...tab, url: page.url, title: page.title } : tab), activeTabId: active.id };
  }
  const tab: BrowserTab = { id: newBrowserTabId(), url: page.url, title: page.title, createdAt: nowIso };
  return { tabs: [...tabs, tab].slice(-BROWSER_LIMITS.maxTabs), activeTabId: tab.id };
}

/** The tab that was active before the current one, so "back" can return to earlier tabs. */
export function previousTab(tabs: BrowserTab[], activeTabId: string | null): BrowserTab | null {
  const index = tabs.findIndex(tab => tab.id === activeTabId);
  if (index <= 0) return null;
  return tabs[index - 1] ?? null;
}

// ---- Login wall and the login card ----------------------------------------------------------------

const LOGIN_URL_PATTERN = /\/(?:login|signin|sign-in|sign_in|auth|oauth|accounts\/login|session\/new)(?:[/?#]|$)/i;
const LOGIN_TEXT_PATTERN = /(ورود|ثبت نام|ثبت‌نام|رمز عبور|کد تأیید|کد تایید|password|passcode|sign in|log in|login|one-time|verification code|\botp\b|\b2fa\b|two-factor)/i;

export type BrowserPageLike = {
  url?: string | null;
  title?: string | null;
  text?: string | null;
  hasPasswordField?: boolean | null;
  loginRequired?: boolean | null;
};

/** Pure login-wall check: the engine's explicit flag first, then URL, title/text and a password field. */
export function detectsLoginWall(page: BrowserPageLike): boolean {
  if (page.loginRequired === true) return true;
  const url = typeof page.url === "string" ? page.url : "";
  const title = typeof page.title === "string" ? page.title : "";
  const text = typeof page.text === "string" ? page.text.slice(0, 4_000) : "";
  const urlLooksLogin = LOGIN_URL_PATTERN.test(url);
  const textLooksLogin = LOGIN_TEXT_PATTERN.test(title) || LOGIN_TEXT_PATTERN.test(text);
  if (page.hasPasswordField === true) return urlLooksLogin || textLooksLogin;
  return urlLooksLogin && page.hasPasswordField !== false && textLooksLogin;
}

export type PublicLoginCard = {
  id: string;
  kind: "browser_login";
  sessionId: string;
  site: string;
  loginUrl: string;
  liveViewUrl: string | null;
  status: string;
  message: string | null;
  createdAt: string | null;
  expiresAt: string | null;
  resolvedAt: string | null;
};

/** Only safe columns leave the server for a login card. No credential or cookie field exists in it. */
export function publicLoginCard(row: Record<string, unknown>): PublicLoginCard {
  return {
    id: String(row.id ?? ""),
    kind: "browser_login",
    sessionId: String(row.session_id ?? ""),
    site: String(row.site ?? ""),
    loginUrl: String(row.login_url ?? ""),
    liveViewUrl: typeof row.live_view_url === "string" ? row.live_view_url : null,
    status: String(row.status ?? "pending"),
    message: typeof row.message === "string" ? row.message : null,
    createdAt: typeof row.created_at === "string" ? row.created_at : null,
    expiresAt: typeof row.expires_at === "string" ? row.expires_at : null,
    resolvedAt: typeof row.resolved_at === "string" ? row.resolved_at : null,
  };
}

const CREDENTIAL_KEYS = new Set([
  "password", "passcode", "passwd", "pwd", "otp", "totp", "2fa", "mfa", "twofactor", "twofactorcode", "securitycode",
  "verificationcode", "authcode", "smscode", "code", "captcha", "secret", "cookie", "cookies",
  "session", "sessionid", "token", "accesstoken", "refreshtoken", "credential", "credentials",
]);

/** True when a request body carries a password, a 2FA/verification code, a cookie or a token. */
export function containsCredentialFields(body: unknown): boolean {
  if (!body || typeof body !== "object") return false;
  if (Array.isArray(body)) return body.some(containsCredentialFields);
  for (const [key, value] of Object.entries(body as Record<string, unknown>)) {
    const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (CREDENTIAL_KEYS.has(normalized)) return true;
    if (value && typeof value === "object" && containsCredentialFields(value)) return true;
  }
  return false;
}

/** Trims page text to the requested limit; keeps the response small and bounded. */
export function boundText(text: unknown, maxChars: number): string {
  const value = typeof text === "string" ? text : "";
  return value.length > maxChars ? value.slice(0, maxChars) : value;
}

/** Public page shape returned to the panel. `hasPasswordField` stays internal. */
export function publicPage(page: { url: string; title: string; text?: string; loginRequired?: boolean | null }) {
  return {
    url: page.url,
    title: page.title,
    ...(typeof page.text === "string" ? { text: page.text } : {}),
    loginRequired: page.loginRequired === true,
  };
}
