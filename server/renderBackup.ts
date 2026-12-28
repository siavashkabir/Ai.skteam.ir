import type { Env } from "./env";

export type RenderPingResult = {
  ok: boolean;
  skipped?: boolean;
  status?: number;
  url?: string;
  reason?: "invalid_url" | "http_status" | "timeout" | "fetch_error";
};

type PingDeps = {
  fetch?: typeof fetch;
  log?: Pick<Console, "log" | "warn">;
  timeoutMs?: number;
};

/**
 * Watchdog for the free Render backup service. A free web service sleeps after 15 minutes
 * without traffic, so the Cloudflare cron calls its health path every 10 minutes. Errors are
 * logged and never thrown: a 502 or a timeout usually just means Render is waking up.
 */
export async function pingRenderBackup(
  env: Pick<Env, "RENDER_BACKUP_URL">,
  deps: PingDeps = {},
): Promise<RenderPingResult> {
  const raw = env.RENDER_BACKUP_URL?.trim();
  if (!raw) return { ok: true, skipped: true };

  const log = deps.log ?? console;
  let target: URL;
  try {
    target = new URL(raw);
    if (target.protocol !== "http:" && target.protocol !== "https:") throw new Error("unsupported protocol");
    // RENDER_BACKUP_URL is the service origin; /api/health is used unless a full path is given.
    if (!target.pathname || target.pathname === "/") target.pathname = "/api/health";
  } catch {
    log.warn("[render-backup] RENDER_BACKUP_URL is not a valid http(s) URL; ping skipped.");
    return { ok: false, reason: "invalid_url" };
  }

  const runFetch = deps.fetch ?? fetch;
  const timeoutMs = deps.timeoutMs ?? 90_000;
  try {
    const response = await runFetch(target.toString(), {
      method: "GET",
      redirect: "follow",
      headers: { "user-agent": "skteam-render-watchdog/1.0" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.ok) {
      log.log(`[render-backup] ping ok (${response.status}) ${target.origin}`);
      return { ok: true, status: response.status, url: target.toString() };
    }
    log.warn(`[render-backup] ping returned HTTP ${response.status}; the service may be waking up.`);
    return { ok: false, status: response.status, url: target.toString(), reason: "http_status" };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    log.warn(`[render-backup] ping failed${timedOut ? " (service may be waking up)" : ""}: ${message}`);
    return { ok: false, url: target.toString(), reason: timedOut ? "timeout" : "fetch_error" };
  }
}
