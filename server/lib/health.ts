/** Shared rules for the admin health page: how a probe result becomes a colour. */
export type CheckStatus = "ok" | "warn" | "fail";

export type HealthCheck = {
  name: string;
  status: CheckStatus;
  detail: string;
  code?: number | string;
};

/**
 * A route without a token must answer 401 (or 403). 400 means the route exists but validates the
 * body first, so it is only a warning. 404 and 500 mean the route is missing or broken.
 */
export function routeStatus(code: number): { status: CheckStatus; detail: string } {
  if (code === 401 || code === 403) return { status: "ok", detail: "بدون توکن ۴۰۱ می‌دهد؛ مسیر ثبت شده است." };
  if (code >= 200 && code < 300) return { status: "warn", detail: "بدون توکن پاسخ موفق داد؛ این مسیر نباید عمومی باشد." };
  if (code === 400 || code === 422 || code === 405) return { status: "warn", detail: "مسیر هست ولی ورودی را زود رد می‌کند." };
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
