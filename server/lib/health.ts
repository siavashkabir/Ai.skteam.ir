/** Shared rules for the admin health page: how a probe result becomes a colour. */
export type CheckStatus = "ok" | "warn" | "fail";

export type HealthCheck = {
  name: string;
  status: CheckStatus;
  detail: string;
  code?: number | string;
};

/**
 * Routes that are public by design. They answer 200 without a token, so the inspector must expect
 * that. One list, used by the inspector and by the tests, so a public route is never a false alarm.
 */
/** Public by design: health, mobile meta, catalog, price list, guest status, media quote, push key and shared chats. */
export const PUBLIC_API_ROUTES: ReadonlyArray<string> = [
  "/api/health", "/api/health/live", "/api/v1/meta", "/api/models", "/api/billing/packages",
  "/api/guest/status", "/api/media/order-quote", "/api/push/vapid", "/api/public/share/:token",
  "/api/v1/trade/health", "/api/v1/trade/prices",
];

/**
 * Readiness answers 200 (ready) or 503 (an honest "not ready"), so 503 is not a broken route.
 */
export const READINESS_API_ROUTES: ReadonlyArray<string> = ["/api/health/ready"];

export function isReadinessRoute(path: string): boolean {
  return READINESS_API_ROUTES.includes(path);
}

export function isPublicApiRoute(path: string): boolean {
  return PUBLIC_API_ROUTES.includes(path);
}

export type RouteInfo = { path?: string; method?: string; /** The handler answered 404 itself (for example SHARE_NOT_FOUND), so the route exists. */ handledNotFound?: boolean };

/** Fills route parameters with a harmless sample, so a probe tests the handler not a literal `:id`. */
export function probePath(path: string): string {
  return path
    .replace(/:token\b/g, "healthcheck0000")
    .replace(/:[A-Za-z0-9_]+/g, "00000000-0000-0000-0000-000000000000");
}

/**
 * A route without a token must answer 401 (or 403). A public route must answer 2xx. A write route
 * that validates its body first answers 400/422: the route exists and rejects the empty probe, so it
 * is healthy, not a warning. 404 and 5xx mean the route is missing or broken.
 */
export function routeStatus(code: number, route: RouteInfo = {}): { status: CheckStatus; detail: string } {
  const isPublic = route.path ? isPublicApiRoute(route.path) : false;
  const method = (route.method ?? "GET").toUpperCase();
  if (route.path && isReadinessRoute(route.path)) {
    if (code === 200) return { status: "ok", detail: "همه چیز آماده است." };
    if (code === 503 || code === 500) return { status: "warn", detail: "آماده نیست: یک متغیر محیطی یا اتصال تنظیم نشده است." };
    if (code === 404) return { status: "fail", detail: "مسیر آمادگی روی این نسخه ثبت نشده است (۴۰۴)." };
    return { status: "warn", detail: `پاسخ غیرمنتظرهٔ آمادگی ${code}.` };
  }
  if (isPublic) {
    if (code >= 200 && code < 300) return { status: "ok", detail: "مسیر عمومی است و بدون توکن پاسخ کوتاه می‌دهد." };
    if (code === 404 && route.handledNotFound) return { status: "ok", detail: "مسیر عمومی هست و نمونهٔ آزمایشی را ۴۰۴ پاسخ می‌دهد." };
    if (code === 404) return { status: "fail", detail: "مسیر عمومی روی این نسخه ثبت نشده است (۴۰۴)." };
    if (code >= 500) return { status: "fail", detail: `مسیر عمومی خطای سرور داد (${code}).` };
    return { status: "warn", detail: `مسیر عمومی پاسخ غیرمنتظره ${code} داد.` };
  }
  if (code === 401 || code === 403) return { status: "ok", detail: "بدون توکن ۴۰۱ می‌دهد؛ مسیر ثبت شده است." };
  if (code === 400 || code === 422) {
    return {
      status: "ok",
      detail: method === "GET" ? "مسیر هست و بدون توکن ورودی را رد می‌کند." : "مسیر هست و بدنهٔ خالی را رد می‌کند؛ پیش از هر کاری احراز هویت می‌شود.",
    };
  }
  if (code >= 200 && code < 300) return { status: "warn", detail: "بدون توکن پاسخ موفق داد؛ این مسیر نباید عمومی باشد." };
  // A redirect (3xx) is a normal answer for a payment callback or a download route.
  if (code >= 300 && code < 400) return { status: "ok", detail: `مسیر هست و به ${code} هدایت می‌کند.` };
  if (code === 405) return { status: "warn", detail: "این متد روی مسیر پذیرفته نمی‌شود." };
  if (code === 404) return { status: "fail", detail: "مسیر روی این نسخه ثبت نشده است (۴۰۴)." };
  if (code >= 500) return { status: "fail", detail: "مسیر خطای سرور داد (۵۰۰)." };
  return { status: "warn", detail: `پاسخ غیرمنتظره ${code}.` };
}

/** Weighted score: ok = 1, warn = 0.5, fail = 0. */
export function healthPercent(checks: HealthCheck[]): number {
  if (checks.length === 0) return 0;
  const score = checks.reduce((sum, check) => sum + (check.status === "ok" ? 1 : check.status === "warn" ? 0.5 : 0), 0);
  return Math.round((score / checks.length) * 100);
}

export function worstStatus(checks: HealthCheck[]): CheckStatus {
  if (checks.some(check => check.status === "fail")) return "fail";
  if (checks.some(check => check.status === "warn")) return "warn";
  return "ok";
}
