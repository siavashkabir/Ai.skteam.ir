import type { Hono } from "hono";
import type { AppEnv } from "./env";

/**
 * Install files served from our own domain (ai.skteam.ir/downloads/...).
 *
 * GitHub Releases is slow or blocked for users in Iran, so the Worker streams the same release
 * asset through our domain, with Range support so mobile downloads can resume. The source URLs
 * are fixed constants; no user input ever becomes an upstream URL.
 */
export const DOWNLOAD_FILES: Record<string, { upstream: string; mime: string; name: string }> = {
  "sk-team-android.apk": {
    upstream: "https://github.com/siavashkabir/Ai.skteam.ir/releases/download/android-latest/sk-team-android.apk",
    mime: "application/vnd.android.package-archive",
    name: "sk-team-android.apk",
  },
  "sk-team-setup.exe": {
    upstream: "https://github.com/siavashkabir/Ai.skteam.ir/releases/download/desktop-latest/sk-team-setup.exe",
    mime: "application/octet-stream",
    name: "sk-team-setup.exe",
  },
  "sk-team-mac.dmg": {
    upstream: "https://github.com/siavashkabir/Ai.skteam.ir/releases/download/desktop-latest/sk-team-mac.dmg",
    mime: "application/x-apple-diskimage",
    name: "sk-team-mac.dmg",
  },
};

export function registerDownloadRoutes(app: Hono<AppEnv>): void {
  app.get("/downloads/:file", async c => {
    const file = DOWNLOAD_FILES[c.req.param("file") ?? ""];
    if (!file) return c.json({ error: "DOWNLOAD_NOT_FOUND" }, 404);
    const range = c.req.header("range");
    const head = c.req.method === "HEAD";
    let upstream: Response;
    try {
      upstream = await fetch(file.upstream, {
        method: head ? "HEAD" : "GET",
        headers: {
          "User-Agent": "ai.skteam.ir-download",
          Accept: "*/*",
          ...(range ? { Range: range } : {}),
        },
        redirect: "follow",
      });
    } catch {
      return c.json({ error: "DOWNLOAD_UPSTREAM_UNREACHABLE" }, 502);
    }
    if (!upstream.ok && upstream.status !== 206) {
      try { await upstream.body?.cancel(); } catch { /* ignore */ }
      return c.json({ error: "DOWNLOAD_UPSTREAM_FAILED", status: upstream.status }, 502);
    }
    const headers = new Headers();
    headers.set("Content-Type", file.mime);
    headers.set("Content-Disposition", `attachment; filename="${file.name}"`);
    headers.set("Cache-Control", "public, max-age=3600");
    headers.set("Accept-Ranges", "bytes");
    for (const key of ["content-length", "content-range", "etag", "last-modified"]) {
      const value = upstream.headers.get(key);
      if (value) headers.set(key, value);
    }
    return new Response(head ? null : upstream.body, { status: upstream.status === 206 ? 206 : 200, headers });
  });
}
