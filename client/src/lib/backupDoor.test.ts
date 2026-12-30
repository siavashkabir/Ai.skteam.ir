import { createServer, type Server } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import {
  DOOR_HEALTH_TIMEOUT_MS,
  PRIMARY_HEALTH_URL,
  PRIMARY_URL,
  doorRedirectTarget,
  isPrimaryHealthy,
} from "./backupDoor";

const servers: Server[] = [];

function listen(handler: Parameters<typeof createServer>[0]): Promise<{ server: Server; url: string }> {
  return new Promise(resolve => {
    const server = createServer(handler);
    servers.push(server);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      resolve({ server, url: `http://127.0.0.1:${port}/api/health` });
    });
  });
}

function close(server: Server): Promise<void> {
  return new Promise(resolve => {
    server.closeAllConnections?.();
    server.close(() => resolve());
  });
}

afterEach(async () => {
  while (servers.length) await close(servers.pop()!);
});

describe("backup door health check", () => {
  it("uses the Cloudflare health URL with a three-second timeout", () => {
    expect(PRIMARY_URL).toBe("https://ai.skteam.ir/");
    expect(PRIMARY_HEALTH_URL).toBe("https://ai.skteam.ir/api/health");
    expect(DOOR_HEALTH_TIMEOUT_MS).toBe(3000);
  });

  it("sends a visitor to Cloudflare only when the health answer is ok", () => {
    expect(doorRedirectTarget(true)).toBe("https://ai.skteam.ir/");
    expect(doorRedirectTarget(false)).toBeNull();
  });

  it("accepts a real 200 ok health answer and rejects a 503 from a real server", async () => {
    const healthy = await listen((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ status: "ok", version: "1.0.0" }));
    });
    expect(await isPrimaryHealthy({ url: healthy.url })).toBe(true);

    const broken = await listen((_req, res) => {
      res.writeHead(503, { "content-type": "application/json" });
      res.end(JSON.stringify({ status: "down" }));
    });
    expect(await isPrimaryHealthy({ url: broken.url })).toBe(false);
  });

  it("fails over to the backup when the network connection is refused", async () => {
    const dead = await listen((_req, res) => res.end("ok"));
    const url = dead.url;
    await close(dead.server);
    servers.splice(servers.indexOf(dead.server), 1);
    expect(await isPrimaryHealthy({ url, timeoutMs: 1000 })).toBe(false);
  });

  it("fails over when the health answer is a 200 without status ok", async () => {
    const wrong = await listen((_req, res) => {
      res.writeHead(200, { "content-type": "text/html" });
      res.end("<html>blocked page</html>");
    });
    expect(await isPrimaryHealthy({ url: wrong.url })).toBe(false);
  });

  it("aborts a hanging health request after the short timeout", async () => {
    let aborted = false;
    const started = Date.now();
    const healthy = await isPrimaryHealthy({
      timeoutMs: 40,
      fetchImpl: (_input, init) => new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          aborted = true;
          reject(new DOMException("aborted", "AbortError"));
        });
      }),
    });
    expect(healthy).toBe(false);
    expect(aborted).toBe(true);
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it("treats a thrown network error as unhealthy", async () => {
    const healthy = await isPrimaryHealthy({
      fetchImpl: async () => { throw new TypeError("fetch failed"); },
    });
    expect(healthy).toBe(false);
  });
});
