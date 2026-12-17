import type { Context, Hono } from "hono";
import type { AppEnv } from "./env";
import { env } from "./env";
import { requireMember } from "./lib/api";
import { inspectGithubModel, searchGithubModels } from "./integrations/githubSearch";

const HF_PREFIX = "https://huggingface.co/";
// media.githubusercontent.com resolves Git LFS files too, unlike raw.githubusercontent.com.
const MEDIA_PREFIX = "https://media.githubusercontent.com/media/";

/** Model IDs the panel and WebLLM offer; a bare ID is mapped to the mlc-ai HuggingFace repo. */
export const KNOWN_MLC_MODEL_IDS = new Set([
  "Qwen2.5-0.5B-Instruct-q4f16_1-MLC",
  "Qwen2.5-0.5B-Instruct-q4f32_1-MLC",
  "Llama-3.2-1B-Instruct-q4f16_1-MLC",
  "Llama-3.2-1B-Instruct-q4f32_1-MLC",
  "Qwen2.5-1.5B-Instruct-q4f16_1-MLC",
  "Qwen2.5-1.5B-Instruct-q4f32_1-MLC",
  "SmolLM2-360M-Instruct-q4f16_1-MLC",
  "SmolLM2-360M-Instruct-q4f32_1-MLC",
  "Llama-3.2-3B-Instruct-q4f16_1-MLC",
  "Phi-3.5-mini-instruct-q4f16_1-MLC",
  "gemma-2-2b-it-q4f16_1-MLC",
  "SmolLM2-360M-Instruct-q4f16_1-MLC",
  "SmolLM2-1.7B-Instruct-q4f16_1-MLC",
  "Qwen2.5-Coder-1.5B-Instruct-q4f16_1-MLC",
]);

/** HuggingFace organizations whose public model files the panel may stream. */
export const ALLOWED_HF_ORGS = new Set([
  "mlc-ai",
  "Qwen",
  "meta-llama",
  "HuggingFaceTB",
  "google",
  "microsoft",
  "mistralai",
  "deepseek-ai",
  "TinyLlama",
  "openbmb",
  "NousResearch",
  "unsloth",
]);

function safePath(raw: string): string | null {
  let decoded: string;
  try { decoded = decodeURIComponent(raw); } catch { return null; }
  if (!decoded || decoded.startsWith("/") || decoded.includes("..") || decoded.includes("\\") || decoded.includes("\0")) return null;
  if (!/^[A-Za-z0-9._@+/-]+$/.test(decoded)) return null;
  return decoded;
}

/** Encodes each segment of a safe path, so spaces and special characters stay one segment. */
function encodeSegments(path: string): string {
  return path.split("/").map(part => encodeURIComponent(part)).join("/");
}

/**
 * Accepts a public HuggingFace `resolve` URL (for example a Qwen base config or an mlc-ai model
 * file) when its organization is allowed. Everything else is refused.
 */
export function allowedHfUrl(raw: string): string | null {
  let url: URL;
  try { url = new URL(raw); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  if (url.hostname !== "huggingface.co" && url.hostname !== "www.huggingface.co") return null;
  const path = safePath(url.pathname.slice(1));
  if (!path) return null;
  const parts = path.split("/");
  if (parts.length < 5 || parts[2] !== "resolve") return null;
  const [org, repo, , rev, ...file] = parts;
  if (!ALLOWED_HF_ORGS.has(org) || !repo || !rev || file.length === 0 || file.some(part => !part)) return null;
  return `${HF_PREFIX}${encodeSegments(parts.join("/"))}`;
}

/**
 * Maps a public panel path (or an allowed `?url=` value) to the upstream public file.
 * Accepted forms: `mlc-ai/<repo>/resolve/<rev>/<file>`, `<known-model-id>/resolve/<rev>/<file>`,
 * `gh/<owner>/<repo>/resolve/<branch>/<file>`, and an allowed HuggingFace URL in `?url=`.
 */
export function localModelTarget(rest: string, rawUrl?: string | null): string | null {
  const raw = rest.replace(/^\/+/, "");
  if (!raw) return rawUrl ? allowedHfUrl(rawUrl) : null;
  const path = safePath(raw);
  if (!path) return null;
  if (path.startsWith("gh/")) {
    const parts = path.slice(3).split("/");
    if (parts.length < 5 || parts[2] !== "resolve") return null;
    const [owner, repo, , branch, ...file] = parts;
    if (!owner || !repo || !branch || file.length === 0 || file.some(part => !part)) return null;
    const encoded = file.map(part => encodeURIComponent(part)).join("/");
    return `${MEDIA_PREFIX}${owner}/${repo}/${encodeURIComponent(branch)}/${encoded}`;
  }
  if (path.startsWith("mlc-ai/")) return `${HF_PREFIX}${encodeSegments(path)}`;
  // A bare model ID (`Qwen2.5-0.5B-Instruct-q4f16_1-MLC/resolve/main/file`) maps to the mlc-ai org.
  const parts = path.split("/");
  if (parts.length >= 4 && parts[1] === "resolve" && (KNOWN_MLC_MODEL_IDS.has(parts[0]) || parts[0].endsWith("-MLC"))) {
    return `${HF_PREFIX}${encodeSegments(`mlc-ai/${path}`)}`;
  }
  // A path may carry a full allowed HuggingFace URL that is percent-encoded in the route.
  if (raw.includes("http") && rawUrl) return allowedHfUrl(rawUrl);
  return null;
}

const FORWARD_HEADERS = ["content-type", "content-length", "content-range", "accept-ranges", "etag", "last-modified", "x-linked-size"];
const CORS_HEADERS: Record<string, string> = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, HEAD, OPTIONS",
  "access-control-allow-headers": "Range, Content-Type",
  "access-control-expose-headers": "Content-Length, Content-Range, Accept-Ranges, Content-Type, ETag, X-Linked-Size",
};
/** Files up to this size are read fully when no length header exists, so the real length is exact. */
const MEASURE_LIMIT = 8 * 1024 * 1024;

/** Total file length from Content-Range (`bytes 0-0/2041`), X-Linked-Size or Content-Length. */
function totalSize(headers: Headers, status: number): number {
  const range = /^bytes \d+-\d+\/(\d+)$/.exec((headers.get("content-range") ?? "").trim());
  const fromRange = Number(range?.[1] ?? 0);
  if (Number.isFinite(fromRange) && fromRange > 0) return fromRange;
  const linked = Number(headers.get("x-linked-size") ?? 0);
  if (Number.isFinite(linked) && linked > 0) return linked;
  if (status === 200 && headers.get("content-range") === null) {
    const length = Number(headers.get("content-length") ?? 0);
    if (Number.isFinite(length) && length > 0) return length;
  }
  return 0;
}

/** Length of the slice named by a Content-Range header. */
function rangeLength(range: string | null): number {
  const match = /^bytes (\d+)-(\d+)\/(?:\d+|\*)$/.exec((range ?? "").trim());
  if (!match) return 0;
  const length = Number(match[2]) - Number(match[1]) + 1;
  return Number.isFinite(length) && length > 0 ? length : 0;
}

export function registerLocalModelRoutes(app: Hono<AppEnv>): void {
  // Public streaming proxy for the model files. It follows HuggingFace / GitHub redirects on the
  // server side, so the browser in Iran never has to reach huggingface.co or raw.githubusercontent.
  const proxy = async (c: Context<AppEnv>, rest: string) => {
    if (c.req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS_HEADERS });
    if (c.req.method !== "GET" && c.req.method !== "HEAD") return c.json({ error: "METHOD_NOT_ALLOWED" }, 405, CORS_HEADERS);
    const rawUrl = c.req.query("url");
    if (!rest && !rawUrl) return c.json({ error: "MODEL_PATH_REQUIRED" }, 400, CORS_HEADERS);
    const target = localModelTarget(rest, rawUrl);
    if (!target) return c.json({ error: "MODEL_PATH_NOT_ALLOWED" }, 400, CORS_HEADERS);
    const range = c.req.header("range");
    const send = (method: "GET" | "HEAD", extra?: string) => {
      const headers: Record<string, string> = { "User-Agent": "Ai.Skteam-LocalModelProxy", Accept: "*/*" };
      const asked = extra ?? range;
      if (asked) headers.Range = asked;
      return fetch(target, { method, headers, redirect: "follow" });
    };
    let upstream: Response;
    try {
      upstream = await send(c.req.method as "GET" | "HEAD");
    } catch {
      return c.json({ error: "MODEL_SOURCE_UNREACHABLE" }, 502, CORS_HEADERS);
    }
    if (!upstream.ok) {
      // Keep the real cause: a missing file is 404, denied access is 403, never a vague sentence.
      const status = upstream.status === 404 ? 404 : upstream.status === 401 || upstream.status === 403 ? 403 : 502;
      const error = upstream.status === 404 ? "MODEL_FILE_NOT_FOUND" : status === 403 ? "MODEL_SOURCE_DENIED" : "MODEL_SOURCE_ERROR";
      try { await upstream.body?.cancel(); } catch { /* ignore */ }
      return c.json({ error, upstreamStatus: upstream.status }, status, CORS_HEADERS);
    }
    const out = new Headers(CORS_HEADERS);
    for (const name of FORWARD_HEADERS) {
      const value = upstream.headers.get(name);
      if (value) out.set(name, value);
    }
    if (!out.has("content-type")) out.set("content-type", "application/octet-stream");
    // Keep the declared length intact: a compressed answer loses Content-Length at the edge.
    out.set("cache-control", "public, max-age=3600, no-transform");
    out.set("content-encoding", "identity");

    if (c.req.method === "HEAD") {
      let status = upstream.status;
      let length = Number(out.get("content-length") ?? 0);
      let total = totalSize(out, status);
      if (!Number.isFinite(length) || length <= 0) {
        // A redirect or CDN may drop the length on HEAD. Probe with a one-byte GET instead.
        if (total <= 0) {
          try {
            const probe = await send("GET", range ?? "bytes=0-0");
            if (probe.ok) {
              const probeRange = probe.headers.get("content-range");
              const probeTotal = totalSize(probe.headers, probe.status)
                || (probe.status === 200 ? Number(probe.headers.get("content-length") ?? 0) : 0);
              if (Number.isFinite(probeTotal) && probeTotal > 0) {
                total = probeTotal;
                if (range && probe.status === 206 && probeRange) {
                  status = 206;
                  out.set("content-range", probeRange);
                  length = rangeLength(probeRange) || probeTotal;
                } else {
                  length = probeTotal;
                }
                out.set("accept-ranges", "bytes");
                const etag = probe.headers.get("etag");
                if (etag && !out.has("etag")) out.set("etag", etag);
                try { await probe.body?.cancel(); } catch { /* already consumed */ }
              } else if (probe.status === 200) {
                // No length header at all: measure the body of a small file.
                const bytes = await probe.arrayBuffer().catch(() => null);
                if (bytes && bytes.byteLength > 0) {
                  length = bytes.byteLength;
                  out.set("accept-ranges", "bytes");
                }
              } else {
                try { await probe.body?.cancel(); } catch { /* ignore */ }
              }
            } else {
              try { await probe.body?.cancel(); } catch { /* ignore */ }
            }
          } catch { /* keep the upstream answer */ }
        } else {
          length = total;
        }
      }
      if (!Number.isFinite(length) || length <= 0) {
        // Never hand out a lengthless HEAD answer: a browser download needs the size.
        try { await upstream.body?.cancel(); } catch { /* ignore */ }
        return c.json({ error: "MODEL_SIZE_UNKNOWN" }, 502, CORS_HEADERS);
      }
      out.set("content-length", String(length));
      if (!out.has("accept-ranges")) out.set("accept-ranges", "bytes");
      try { await upstream.body?.cancel(); } catch { /* ignore */ }
      return new Response(null, { status, headers: out });
    }

    let status = upstream.status;
    let body: BodyInit | null = upstream.body;
    if (status === 206) {
      if (!out.has("content-length")) {
        const length = rangeLength(out.get("content-range"));
        if (length > 0) out.set("content-length", String(length));
      }
      if (!out.has("accept-ranges")) out.set("accept-ranges", "bytes");
    } else if (status === 200 && !out.has("content-length")) {
      const known = totalSize(out, status);
      if (known > MEASURE_LIMIT) {
        // A large file: stream it, but state its known total length.
        out.set("content-length", String(known));
        out.set("accept-ranges", "bytes");
      } else {
        // A small JSON or tokenizer: read the body so the declared length is exact.
        try {
          const bytes = await upstream.arrayBuffer();
          if (bytes.byteLength > 0) {
            out.set("content-length", String(bytes.byteLength));
            out.set("accept-ranges", "bytes");
            body = bytes;
          }
        } catch {
          try { await upstream.body?.cancel(); } catch { /* ignore */ }
          return c.json({ error: "MODEL_SOURCE_UNREACHABLE" }, 502, CORS_HEADERS);
        }
      }
    }
    return new Response(body, { status, headers: out });
  };

  // Both `/api/local-model?url=...` and `/api/local-model/<path>` use the same proxy.
  app.all("/api/local-model", c => proxy(c, ""));
  app.all("/api/local-model/*", c => proxy(c, new URL(c.req.url).pathname.slice("/api/local-model/".length)));

  // Automatic search of light local-model repositories on GitHub.
  app.get("/api/local-models/github-search", async c => {
    await requireMember(c);
    const result = await searchGithubModels(fetch, c.req.query("q") ?? "", 12, env.GITHUB_TOKEN?.trim() ?? "");
    if (!result.ok) {
      return c.json({ error: "GITHUB_MODEL_SEARCH_FAILED", detail: result.message }, 502);
    }
    return c.json({ models: result.models });
  });

  // Checks that a repository really has an MLC config and wasm before it is added on the device.
  app.get("/api/local-models/github-inspect", async c => {
    await requireMember(c);
    const fullName = (c.req.query("repo") ?? "").trim().slice(0, 160);
    const branch = (c.req.query("branch") ?? "main").trim().slice(0, 80);
    const origin = env.APP_ORIGIN?.trim() || new URL(c.req.url).origin;
    const result = await inspectGithubModel(fetch, fullName, branch, origin, env.GITHUB_TOKEN?.trim() ?? "");
    if (!result.ok) {
      const status = (result.status >= 400 && result.status < 500 ? result.status : 502) as 400 | 401 | 403 | 404 | 422 | 500 | 502;
      return c.json({ error: "GITHUB_MODEL_INSPECT_FAILED", detail: result.message }, status);
    }
    return c.json({
      model: {
        id: result.fullName.split("/")[1] ?? result.fullName,
        fullName: result.fullName,
        branch: result.branch,
        sourceBase: result.sourceBase,
        modelLib: result.modelLib,
        configPath: result.configPath,
        wasmPath: result.wasmPath,
      },
    });
  });
}
