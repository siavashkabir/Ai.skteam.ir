import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { dirname, extname, join, resolve, sep } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { app } from "./app";
import type { Env } from "./env";
import { loadTradeKeyFiles } from "./trade/keyFiles";

// Optional keys/brsapi.txt, keys/tindex.txt, keys/wallex.txt on this Node host.
const loadedKeyFiles = loadTradeKeyFiles();
if (loadedKeyFiles.length > 0) console.log(`[render] trade key files loaded: ${loadedKeyFiles.join(", ")}`);

const PORT = Number(process.env.PORT) || 3000;
const STATIC_ROOT = resolve(process.env.RENDER_STATIC_DIR || join(dirname(fileURLToPath(import.meta.url)), "..", "public"));
const BINDINGS = process.env as unknown as Env;

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".wasm": "application/wasm",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
};

function executionContext() {
  return {
    waitUntil(promise: Promise<unknown>) {
      void Promise.resolve(promise).catch(error => {
        console.error("[render] background task failed:", error instanceof Error ? error.message : String(error));
      });
    },
    passThroughOnException() {},
  };
}

function requestUrl(req: IncomingMessage): URL {
  const forwardedProto = String(req.headers["x-forwarded-proto"] ?? "").split(",")[0]?.trim();
  const proto = forwardedProto || ("encrypted" in req.socket && req.socket.encrypted ? "https" : "http");
  const host = String(req.headers["x-forwarded-host"] ?? req.headers.host ?? `localhost:${PORT}`).split(",")[0]?.trim();
  return new URL(req.url ?? "/", `${proto}://${host}`);
}

function toWebHeaders(req: IncomingMessage): Headers {
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (Array.isArray(value)) {
      for (const item of value) headers.append(key, item);
    } else if (value !== undefined) {
      headers.set(key, value);
    }
  }
  return headers;
}

async function toWebRequest(req: IncomingMessage, url: URL): Promise<Request> {
  const method = (req.method ?? "GET").toUpperCase();
  const hasBody = method !== "GET" && method !== "HEAD";
  const init: RequestInit & { duplex?: "half" } = {
    method,
    headers: toWebHeaders(req),
    ...(hasBody ? { body: Readable.toWeb(req) as unknown as BodyInit, duplex: "half" as const } : {}),
  };
  return new Request(url.toString(), init);
}

async function sendWebResponse(req: IncomingMessage, res: ServerResponse, response: Response): Promise<void> {
  res.statusCode = response.status;
  response.headers.forEach((value, key) => {
    if (key.toLowerCase() !== "set-cookie") res.setHeader(key, value);
  });
  const cookieHeaders = response.headers as Headers & { getSetCookie?: () => string[] };
  const cookies = typeof cookieHeaders.getSetCookie === "function" ? cookieHeaders.getSetCookie() : [];
  if (cookies.length > 0) res.setHeader("set-cookie", cookies);

  if (!response.body || req.method === "HEAD") {
    res.end();
    return;
  }
  try {
    await pipeline(Readable.fromWeb(response.body as never), res);
  } catch (error) {
    // The client closed the connection (or the stream aborted); there is no response left to fix.
    if (!res.destroyed) console.error("[render] response stream failed:", error instanceof Error ? error.message : String(error));
    if (!res.destroyed) res.end();
  }
}

function notFound(res: ServerResponse, body = "Not Found"): void {
  res.statusCode = 404;
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.end(body);
}

async function serveStatic(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<void> {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.statusCode = 405;
    res.setHeader("Allow", "GET, HEAD");
    res.end("Method Not Allowed");
    return;
  }

  let relative: string;
  try {
    relative = decodeURIComponent(pathname).replace(/^\/+/, "");
  } catch {
    notFound(res, "Bad Request");
    return;
  }
  if (relative.includes("\0")) {
    notFound(res, "Bad Request");
    return;
  }

  let target = resolve(STATIC_ROOT, relative);
  if (target !== STATIC_ROOT && !target.startsWith(STATIC_ROOT + sep)) {
    notFound(res, "Forbidden");
    return;
  }

  let info = await stat(target).catch(() => null);
  if (info?.isDirectory()) {
    target = join(target, "index.html");
    info = await stat(target).catch(() => null);
  }
  if (!info?.isFile()) {
    // A missing file with an extension stays a 404; a missing page falls back to the SPA shell.
    if (extname(relative)) {
      notFound(res);
      return;
    }
    target = join(STATIC_ROOT, "index.html");
    info = await stat(target).catch(() => null);
    if (!info?.isFile()) {
      notFound(res, "index.html is not built. Run npm run build:render.");
      return;
    }
  }

  const type = CONTENT_TYPES[extname(target).toLowerCase()] ?? "application/octet-stream";
  const hashedAsset = pathname.startsWith("/assets/");
  const noCacheFile = target.endsWith("index.html") || target.endsWith("sw.js") || target.endsWith("model-cache-sw.js") || target.endsWith("push-sw.js");
  res.statusCode = 200;
  res.setHeader("Content-Type", type);
  res.setHeader("Content-Length", String(info.size));
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", hashedAsset ? "public, max-age=31536000, immutable" : noCacheFile ? "no-cache" : "public, max-age=3600");
  if (req.method === "HEAD") {
    res.end();
    return;
  }
  try {
    await pipeline(createReadStream(target), res);
  } catch (error) {
    if (!res.destroyed) console.error("[render] static stream failed:", error instanceof Error ? error.message : String(error));
  }
}

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = requestUrl(req);
  const pathname = url.pathname;
  const isApi = pathname === "/api" || pathname.startsWith("/api/") || pathname.startsWith("/downloads/");
  if (!isApi) {
    await serveStatic(req, res, pathname);
    return;
  }

  const request = await toWebRequest(req, url);
  const response = await app.fetch(request, BINDINGS, executionContext() as never);
  await sendWebResponse(req, res, response);
}

const server = createServer((req, res) => {
  handle(req, res).catch(error => {
    console.error("[render] request failed:", error instanceof Error ? error.stack ?? error.message : String(error));
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ error: "INTERNAL_ERROR" }));
    } else if (!res.destroyed) {
      res.end();
    }
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`[render] ai.skteam backup server listening on port ${PORT} (static: ${STATIC_ROOT})`);
});

const shutdown = () => {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 8000).unref();
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
