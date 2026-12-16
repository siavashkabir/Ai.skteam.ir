import type { Hono } from "hono";
import type { AppEnv } from "./env";
import { env } from "./env";
import { requireMember } from "./lib/api";
import { inspectGithubModel, searchGithubModels } from "./integrations/githubSearch";

const HF_PREFIX = "https://huggingface.co/";
// media.githubusercontent.com resolves Git LFS files too, unlike raw.githubusercontent.com.
const MEDIA_PREFIX = "https://media.githubusercontent.com/media/";

function safePath(raw: string): string | null {
  let decoded: string;
  try { decoded = decodeURIComponent(raw); } catch { return null; }
  if (!decoded || decoded.startsWith("/") || decoded.includes("..") || decoded.includes("\\") || decoded.includes("\0")) return null;
  if (!/^[A-Za-z0-9._@+/-]+$/.test(decoded)) return null;
  return decoded;
}

/** Maps a public panel path to the upstream public file. Only MLC files and GitHub MLC repos. */
export function localModelTarget(rest: string): string | null {
  const path = safePath(rest);
  if (!path) return null;
  if (path.startsWith("gh/")) {
    const parts = path.slice(3).split("/");
    if (parts.length < 5 || parts[2] !== "resolve") return null;
    const [owner, repo, , branch, ...file] = parts;
    if (!owner || !repo || !branch || file.length === 0 || file.some(part => !part)) return null;
    const encoded = file.map(part => encodeURIComponent(part)).join("/");
    return `${MEDIA_PREFIX}${owner}/${repo}/${encodeURIComponent(branch)}/${encoded}`;
  }
  if (!path.startsWith("mlc-ai/")) return null;
  return `${HF_PREFIX}${path.split("/").map(part => encodeURIComponent(part)).join("/")}`;
}

const FORWARD_HEADERS = ["content-type", "content-length", "content-range", "accept-ranges", "etag", "last-modified", "x-linked-size"];

export function registerLocalModelRoutes(app: Hono<AppEnv>): void {
  // Public streaming proxy for the model files. It follows HuggingFace / GitHub redirects on the
  // server side, so the browser in Iran never has to reach huggingface.co or raw.githubusercontent.
  app.all("/api/local-model/*", async c => {
    if (c.req.method !== "GET" && c.req.method !== "HEAD") return c.json({ error: "METHOD_NOT_ALLOWED" }, 405);
    const rest = new URL(c.req.url).pathname.slice("/api/local-model/".length);
    const target = localModelTarget(rest);
    if (!target) return c.json({ error: "MODEL_PATH_NOT_ALLOWED" }, 400);
    const headers: Record<string, string> = { "User-Agent": "Ai.Skteam-LocalModelProxy", Accept: "*/*" };
    const range = c.req.header("range");
    if (range) headers.Range = range;
    let upstream: Response;
    try {
      upstream = await fetch(target, { method: c.req.method, headers, redirect: "follow" });
    } catch {
      return c.json({ error: "MODEL_SOURCE_UNREACHABLE" }, 502);
    }
    const out = new Headers();
    for (const name of FORWARD_HEADERS) {
      const value = upstream.headers.get(name);
      if (value) out.set(name, value);
    }
    if (!out.has("content-type")) out.set("content-type", "application/octet-stream");
    if (upstream.ok) out.set("cache-control", "public, max-age=3600");
    return new Response(c.req.method === "HEAD" ? null : upstream.body, { status: upstream.status, headers: out });
  });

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
