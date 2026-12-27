import { afterEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import type { AppEnv } from "./env";
import { DOWNLOAD_FILES, registerDownloadRoutes } from "./downloadRoutes";

function downloadApp() {
  const app = new Hono<AppEnv>();
  registerDownloadRoutes(app);
  return app;
}

afterEach(() => { vi.unstubAllGlobals(); });

describe("download files on our own domain", () => {
  it("serves the Android, Windows and macOS install files", () => {
    expect(Object.keys(DOWNLOAD_FILES).sort()).toEqual(["sk-team-android.apk", "sk-team-mac.dmg", "sk-team-setup.exe"]);
    for (const file of Object.values(DOWNLOAD_FILES)) {
      expect(file.upstream).toContain("github.com/siavashkabir/Ai.skteam.ir/releases/download/");
    }
  });

  it("returns 404 for an unknown file name", async () => {
    const response = await downloadApp().request("https://ai.skteam.ir/downloads/other.exe");
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "DOWNLOAD_NOT_FOUND" });
  });

  it("streams the release file as an attachment with Range support", async () => {
    const fetchMock = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      expect(new Headers(init?.headers).get("range")).toBe("bytes=10-19");
      return new Response("0123456789", {
        status: 206,
        headers: { "content-range": "bytes 10-19/100", "content-length": "10", etag: '"abc"' },
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    const response = await downloadApp().request("https://ai.skteam.ir/downloads/sk-team-android.apk", { headers: { range: "bytes=10-19" } });
    expect(response.status).toBe(206);
    expect(response.headers.get("content-disposition")).toBe('attachment; filename="sk-team-android.apk"');
    expect(response.headers.get("accept-ranges")).toBe("bytes");
    expect(response.headers.get("content-range")).toBe("bytes 10-19/100");
    expect(response.headers.get("cache-control")).toBe("public, max-age=3600");
    expect(await response.text()).toBe("0123456789");
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(DOWNLOAD_FILES["sk-team-android.apk"].upstream);
  });

  it("answers 502 with a clear code when the upstream release is unreachable", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("network down"); }));
    const response = await downloadApp().request("https://ai.skteam.ir/downloads/sk-team-setup.exe");
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: "DOWNLOAD_UPSTREAM_UNREACHABLE" });
  });

  it("answers 502 when the upstream release returns an error status", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("missing", { status: 404 })));
    const response = await downloadApp().request("https://ai.skteam.ir/downloads/sk-team-mac.dmg");
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: "DOWNLOAD_UPSTREAM_FAILED", status: 404 });
  });
});
