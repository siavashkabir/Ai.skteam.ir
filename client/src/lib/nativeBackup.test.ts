import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, "..", "..", "..");
const read = (relative: string) => readFileSync(path.join(root, relative), "utf8");

type AppConfig = {
  LIVE_URL: string;
  HEALTH_URL: string;
  BACKUP_URL_ENV: string;
  resolveBackupUrl: (options?: { env?: Record<string, string | undefined>; userDataDir?: string }) => string | null;
  isInternalUrl: (url: string, backupUrl?: string | null) => boolean;
  chooseStartUrl: (options?: {
    fetchImpl?: typeof fetch;
    healthUrl?: string;
    liveUrl?: string;
    backupUrl?: string | null;
    timeoutMs?: number;
  }) => Promise<string>;
};

const config = require(path.join(root, "desktop", "appConfig.cjs")) as AppConfig;
const servers: Server[] = [];
const tempDirs: string[] = [];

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
  while (tempDirs.length) rmSync(tempDirs.pop()!, { recursive: true, force: true });
});

describe("desktop app backup address", () => {
  it("reads the backup address from a setting, not from the app code", () => {
    expect(config.BACKUP_URL_ENV).toBe("SK_BACKUP_URL");
    expect(JSON.parse(read("desktop/backup.json")).backupUrl).toBe("https://ai-skteam-backup.onrender.com/");
    const main = read("desktop/main.cjs");
    expect(main).not.toContain("onrender.com");
    expect(main).toContain("resolveBackupUrl");
    expect(main).toContain("chooseStartUrl({ backupUrl })");
  });

  it("lets SK_BACKUP_URL, a user backup.json or the packaged setting change the address", () => {
    expect(config.resolveBackupUrl({ env: {} })).toBe("https://ai-skteam-backup.onrender.com/");
    expect(config.resolveBackupUrl({ env: { SK_BACKUP_URL: "https://other.example/backup" } })).toBe("https://other.example/backup/");

    const dir = mkdtempSync(path.join(tmpdir(), "sk-backup-"));
    tempDirs.push(dir);
    writeFileSync(path.join(dir, "backup.json"), JSON.stringify({ backupUrl: "https://user-setting.example" }));
    expect(config.resolveBackupUrl({ env: {}, userDataDir: dir })).toBe("https://user-setting.example/");
    expect(config.resolveBackupUrl({ env: { SK_BACKUP_URL: "javascript:alert(1)" }, userDataDir: dir })).toBe("https://user-setting.example/");
  });

  it("opens Cloudflare when the health check answers and the backup when it fails (real HTTP)", async () => {
    const healthy = await listen((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ status: "ok" }));
    });
    expect(await config.chooseStartUrl({ healthUrl: healthy.url, backupUrl: "https://backup.example/" })).toBe(config.LIVE_URL);

    const broken = await listen((_req, res) => {
      res.writeHead(502, { "content-type": "text/plain" });
      res.end("bad gateway");
    });
    expect(await config.chooseStartUrl({ healthUrl: broken.url, backupUrl: "https://backup.example/" })).toBe("https://backup.example/");

    const hanging = await listen(() => { /* never answers */ });
    expect(await config.chooseStartUrl({ healthUrl: hanging.url, backupUrl: "https://backup.example/", timeoutMs: 40 })).toBe("https://backup.example/");

    const dead = await listen((_req, res) => res.end("ok"));
    await close(dead.server);
    servers.splice(servers.indexOf(dead.server), 1);
    expect(await config.chooseStartUrl({ healthUrl: dead.url, backupUrl: "https://backup.example/", timeoutMs: 500 })).toBe("https://backup.example/");
  });

  it("keeps the backup host inside the app and sends lookalike hosts outside", () => {
    const backup = "https://ai-skteam-backup.onrender.com/";
    expect(config.isInternalUrl("https://ai-skteam-backup.onrender.com/chat", backup)).toBe(true);
    expect(config.isInternalUrl("https://ai-skteam-backup.onrender.com.evil.example/", backup)).toBe(false);
    expect(config.isInternalUrl("http://ai-skteam-backup.onrender.com/chat", backup)).toBe(false);
  });
});

describe("Android app backup address", () => {
  it("reads SK_BACKUP_URL from gradle settings or the environment into BuildConfig", () => {
    const gradle = read("android/app/build.gradle");
    expect(gradle).toContain('System.getenv("SK_BACKUP_URL")');
    expect(gradle).toContain('project.findProperty("SK_BACKUP_URL")');
    expect(gradle).toContain('buildConfigField "String", "BACKUP_URL"');
    expect(gradle).toContain('buildConfigField "String", "HEALTH_URL"');
    expect(gradle).toContain("buildConfig true");
    expect(read("android/gradle.properties")).toContain("SK_BACKUP_URL=https://ai-skteam-backup.onrender.com");
  });

  it("checks Cloudflare health first with a short timeout and falls back to BuildConfig.BACKUP_URL", () => {
    const java = read("android/app/src/main/java/ir/skteam/ai/MainActivity.java");
    expect(java).not.toContain("onrender.com");
    expect(java).toContain("BuildConfig.HEALTH_URL");
    expect(java).toContain("BuildConfig.BACKUP_URL");
    expect(java).toContain("HEALTH_TIMEOUT_MS = 3000");
    expect(java).toContain("setConnectTimeout(timeoutMs)");
    expect(java).toContain("setReadTimeout(timeoutMs)");
    expect(java).toContain("isHealthOk(HEALTH_URL, HEALTH_TIMEOUT_MS)");
    expect(java).toContain("loadStartPage();");
    expect(java).not.toContain("webView.loadUrl(HOME_URL)");
    expect(java).toContain("BACKUP_HOST");
  });
});
