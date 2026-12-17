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
  "Llama-3.2-1B-Instruct-q4f16_1-MLC",
  "Qwen2.5-1.5B-Instruct-q4f16_1-MLC",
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
  "access-control-expose-headers": "Content-Length, Content-Range, Accept-Ranges, Content-Type, ETag",
};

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
    const headers: Record<string, string> = { "User-Agent": "Ai.Skteam-LocalModelProxy", Accept: "*/*" };
    const range = c.req.header("range");
    if (range) headers.Range = range;
    let upstream: Response;
    try {
      upstream = await fetch(target, { method: c.req.method, headers, redirect: "follow" });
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
    out.set("cache-control", "public, max-age=3600");
    return new Response(c.req.method === "HEAD" ? null : upstream.body, { status: upstream.status, headers: out });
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
