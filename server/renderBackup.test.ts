import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "./worker";
import { pingRenderBackup } from "./renderBackup";

function context() {
  const tasks: Promise<unknown>[] = [];
  return {
    tasks,
    ctx: { waitUntil(promise: Promise<unknown>) { tasks.push(Promise.resolve(promise)); } },
  };
}

describe("Render backup watchdog cron", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("pings RENDER_BACKUP_URL from the ten-minute scheduled handler", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ status: "ok" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const { ctx, tasks } = context();

    await worker.scheduled({ cron: "*/10 * * * *" }, { RENDER_BACKUP_URL: "https://ai-backup.onrender.com" } as never, ctx);
    await Promise.all(tasks);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://ai-backup.onrender.com/api/health");
    expect(init.method).toBe("GET");
  });

  it("does nothing when RENDER_BACKUP_URL is empty", async () => {
    const fetchMock = vi.fn(async () => new Response("ok"));
    vi.stubGlobal("fetch", fetchMock);
    const { ctx, tasks } = context();

    await worker.scheduled({ cron: "*/10 * * * *" }, { RENDER_BACKUP_URL: "   " } as never, ctx);
    await worker.scheduled({ cron: "*/10 * * * *" }, {} as never, ctx);
    await Promise.all(tasks);

    expect(tasks).toHaveLength(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("keeps a full health URL unchanged and logs without throwing when Render is waking up", async () => {
    const fetchMock = vi.fn(async () => new Response("Bad Gateway", { status: 502 }));
    const warn = vi.fn();
    const log = vi.fn();

    const result = await pingRenderBackup(
      { RENDER_BACKUP_URL: "https://ai-backup.onrender.com/custom/health" },
      { fetch: fetchMock as unknown as typeof fetch, log: { log, warn } },
    );

    expect(result).toEqual({ ok: false, status: 502, url: "https://ai-backup.onrender.com/custom/health", reason: "http_status" });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("waking up"));
  });

  it("catches a network failure and returns without throwing", async () => {
    const fetchMock = vi.fn(async () => { throw new TypeError("fetch failed"); });
    const warn = vi.fn();
    const log = vi.fn();

    const result = await pingRenderBackup(
      { RENDER_BACKUP_URL: "https://ai-backup.onrender.com" },
      { fetch: fetchMock as unknown as typeof fetch, log: { log, warn } },
    );

    expect(result.ok).toBe(false);
    expect(result.reason).toBe("fetch_error");
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("fetch failed"));
  });
});
