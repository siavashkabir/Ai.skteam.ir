/**
 * The backup door (`/door`). Cloudflare stays the main site. A visitor who opens the backup copy
 * on Render is sent to Cloudflare when its health check answers within a few seconds; otherwise
 * the same backup copy opens, with a short Persian notice.
 */
export const PRIMARY_ORIGIN = "https://ai.skteam.ir";
export const PRIMARY_URL = `${PRIMARY_ORIGIN}/`;
export const PRIMARY_HEALTH_URL = `${PRIMARY_ORIGIN}/api/health`;
export const DOOR_HEALTH_TIMEOUT_MS = 3000;

export type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export type HealthOptions = {
  fetchImpl?: FetchLike;
  timeoutMs?: number;
  url?: string;
};

/** True only when Cloudflare answers the health path with 200 and `{ status: "ok" }`. */
export async function isPrimaryHealthy(options: HealthOptions = {}): Promise<boolean> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DOOR_HEALTH_TIMEOUT_MS;
  const url = options.url ?? PRIMARY_HEALTH_URL;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, {
      method: "GET",
      cache: "no-store",
      headers: { accept: "application/json" },
      signal: controller.signal,
    });
    if (!response.ok) return false;
    const payload = (await response.json().catch(() => null)) as { status?: unknown } | null;
    return payload?.status === "ok";
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** Cloudflare root when healthy; null means stay on this backup copy. */
export function doorRedirectTarget(healthy: boolean): string | null {
  return healthy ? PRIMARY_URL : null;
}
