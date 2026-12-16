import type { Fetcher } from "./github";

/** One repository row the coding page shows: real data from GitHub, never a guess. */
export type RepoRow = {
  fullName: string;
  pushedAt: string | null;
  defaultBranch: string;
  private: boolean;
  language: string | null;
  canPush: boolean;
  htmlUrl: string;
};

type GithubRepoJson = {
  full_name?: string;
  pushed_at?: string | null;
  updated_at?: string | null;
  default_branch?: string;
  private?: boolean;
  language?: string | null;
  html_url?: string;
  permissions?: { push?: boolean; admin?: boolean; maintain?: boolean };
};

export function mapRepo(row: GithubRepoJson): RepoRow {
  return {
    fullName: String(row.full_name ?? ""),
    pushedAt: row.pushed_at ?? row.updated_at ?? null,
    defaultBranch: String(row.default_branch ?? "main"),
    private: row.private === true,
    language: typeof row.language === "string" && row.language.trim() ? row.language.trim() : null,
    // Write access is the real question: push, admin or maintain.
    canPush: row.permissions?.push === true || row.permissions?.admin === true || row.permissions?.maintain === true,
    htmlUrl: String(row.html_url ?? ""),
  };
}

/** A name or language filter, case-insensitive. An empty query keeps every row. */
export function filterRepos(rows: RepoRow[], query: string): RepoRow[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return rows;
  return rows.filter(row => row.fullName.toLowerCase().includes(needle) || (row.language ?? "").toLowerCase().includes(needle));
}

/** Writable repositories first, then the newest activity. */
export function sortRepos(rows: RepoRow[]): RepoRow[] {
  const time = (value: string | null) => (value ? Date.parse(value) || 0 : 0);
  return [...rows].sort((a, b) => {
    if (a.canPush !== b.canPush) return a.canPush ? -1 : 1;
    return time(b.pushedAt) - time(a.pushedAt);
  });
}

/** The next page number from GitHub's Link header, or null when there is no next page. */
export function nextPageFromLink(link: string | null): number | null {
  if (!link) return null;
  const match = /<[^>]*[?&]page=(\d+)[^>]*>;\s*rel="next"/.exec(link);
  return match ? Number(match[1]) : null;
}

const CACHE_TTL_MS = 20_000;
const cache = new Map<string, { at: number; value: GithubSearchResult }>();

/** A short, non-reversible key: the token never sits in a cache key. */
function tokenKey(token: string): string {
  let hash = 5381;
  for (let index = 0; index < token.length; index += 1) hash = ((hash << 5) + hash + token.charCodeAt(index)) >>> 0;
  return hash.toString(36);
}

export function clearRepoCache(): void {
  cache.clear();
}

export type GithubSearchResult =
  | { ok: true; repos: RepoRow[]; page: number; hasMore: boolean; writable: number }
  | { ok: false; status: number; message: string };

/**
 * Lists the repositories of the connected account, newest activity first, with write access
 * marked. A short cache stops every keystroke from calling GitHub.
 */
export async function searchGithubRepos(
  fetcher: Fetcher,
  token: string,
  input: { query?: string; page?: number; perPage?: number },
): Promise<GithubSearchResult> {
  const page = Math.max(1, Math.min(50, Math.round(input.page ?? 1)));
  const perPage = Math.max(10, Math.min(50, Math.round(input.perPage ?? 30)));
  const query = (input.query ?? "").trim().slice(0, 100);
  const key = `${tokenKey(token)}|${query.toLowerCase()}|${page}|${perPage}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value;

  const url = `https://api.github.com/user/repos?affiliation=owner,collaborator,organization_member&sort=pushed&direction=desc&per_page=${perPage}&page=${page}`;
  let response: Response;
  try {
    response = await fetcher(url, {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "User-Agent": "Ai.Skteam-Agent",
        "X-GitHub-Api-Version": "2022-11-28",
      },
    });
  } catch {
    return { ok: false, status: 0, message: "GITHUB_UNREACHABLE" };
  }

  if (response.status === 401 || response.status === 403) {
    return { ok: false, status: response.status, message: "GITHUB_TOKEN_INVALID" };
  }
  if (!response.ok) return { ok: false, status: response.status, message: `GITHUB_${response.status}` };

  const payload = (await response.json().catch(() => null)) as GithubRepoJson[] | null;
  if (!Array.isArray(payload)) return { ok: false, status: 502, message: "GITHUB_BAD_ANSWER" };

  const rows = sortRepos(filterRepos(payload.map(mapRepo).filter(row => row.fullName), query));
  const linked = nextPageFromLink(response.headers.get("link"));
  const value: GithubSearchResult = {
    ok: true,
    repos: rows,
    page,
    hasMore: linked !== null || payload.length >= perPage,
    writable: rows.filter(row => row.canPush).length,
  };
  cache.set(key, { at: Date.now(), value });
  return value;
}

// ---- light model repositories for the "model on this device" card ------------------------------

export type GithubModelRow = {
  fullName: string;
  label: string;
  description: string;
  stars: number;
  sizeKb: number;
  language: string | null;
  htmlUrl: string;
  defaultBranch: string;
  updatedAt: string | null;
  modelId: string;
  downloadMb: number;
  ramGb: number;
  isMlc: boolean;
};

type GithubSearchRepoJson = GithubRepoJson & {
  description?: string | null;
  stargazers_count?: number;
  size?: number;
  updated_at?: string | null;
};

export function mapModelRepo(row: GithubSearchRepoJson): GithubModelRow | null {
  const fullName = String(row.full_name ?? "").trim();
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(fullName)) return null;
  const name = fullName.split("/")[1] ?? "";
  const description = typeof row.description === "string" ? row.description.trim().slice(0, 240) : "";
  const haystack = `${name} ${description}`.toLowerCase();
  if (!/(mlc|webllm|web-llm|gguf|llm|qwen|llama|phi|gemma|mistral)/.test(haystack)) return null;
  const sizeKb = Math.max(0, Number(row.size ?? 0) || 0);
  return {
    fullName,
    label: name,
    description,
    stars: Math.max(0, Number(row.stargazers_count ?? 0) || 0),
    sizeKb,
    language: typeof row.language === "string" && row.language.trim() ? row.language.trim() : null,
    htmlUrl: String(row.html_url ?? `https://github.com/${fullName}`),
    defaultBranch: String(row.default_branch ?? "main"),
    updatedAt: row.updated_at ?? row.pushed_at ?? null,
    modelId: name,
    downloadMb: Math.max(1, Math.round(sizeKb / 1024)),
    ramGb: 4,
    isMlc: /(mlc|webllm|web-llm)/.test(haystack),
  };
}

export type GithubModelSearchResult =
  | { ok: true; models: GithubModelRow[] }
  | { ok: false; status: number; message: string };

const modelCache = new Map<string, { at: number; value: GithubModelSearchResult }>();

export function clearModelCache(): void {
  modelCache.clear();
}

/** Searches public GitHub repositories for light local-model projects (MLC / WebLLM / small LLMs). */
export async function searchGithubModels(
  fetcher: Fetcher,
  query: string,
  perPage = 12,
  token = "",
): Promise<GithubModelSearchResult> {
  const clean = query.trim().slice(0, 80);
  const key = clean.toLowerCase();
  const hit = modelCache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value;
  const q = clean ? `${clean} in:name,description` : "mlc-llm OR web-llm OR MLC model in:name,description";
  const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&sort=stars&order=desc&per_page=${Math.max(5, Math.min(20, perPage))}`;
  let response: Response;
  try {
    response = await fetcher(url, {
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": "Ai.Skteam-LocalModelSearch",
        "X-GitHub-Api-Version": "2022-11-28",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });
  } catch {
    return { ok: false, status: 0, message: "GITHUB_UNREACHABLE" };
  }
  if (response.status === 403 || response.status === 429) {
    return { ok: false, status: response.status, message: "GITHUB_RATE_LIMITED" };
  }
  if (!response.ok) return { ok: false, status: response.status, message: `GITHUB_${response.status}` };
  const payload = (await response.json().catch(() => null)) as { items?: GithubSearchRepoJson[] } | null;
  if (!payload || !Array.isArray(payload.items)) return { ok: false, status: 502, message: "GITHUB_BAD_ANSWER" };
  const seen = new Set<string>();
  const models: GithubModelRow[] = [];
  for (const item of payload.items) {
    const row = mapModelRepo(item);
    if (!row) continue;
    const keyRow = row.fullName.toLowerCase();
    if (seen.has(keyRow)) continue;
    seen.add(keyRow);
    models.push(row);
  }
  // MLC/WebLLM repositories first, then the most starred.
  models.sort((a, b) => Number(b.isMlc) - Number(a.isMlc) || b.stars - a.stars);
  const value: GithubModelSearchResult = { ok: true, models: models.slice(0, perPage) };
  modelCache.set(key, { at: Date.now(), value });
  return value;
}

export type GithubModelInspect =
  | { ok: true; fullName: string; branch: string; sourceBase: string; modelLib: string; configPath: string; wasmPath: string }
  | { ok: false; status: number; message: string };

type GithubTreeJson = { tree?: Array<{ path?: string; type?: string }>; truncated?: boolean };

/**
 * Reads a repository tree and returns the MLC config folder and wasm library URL.
 * The files are served through the panel proxy, so they stay reachable from Iran.
 */
export async function inspectGithubModel(
  fetcher: Fetcher,
  fullName: string,
  branch: string,
  origin: string,
  token = "",
): Promise<GithubModelInspect> {
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(fullName)) return { ok: false, status: 400, message: "INVALID_REPO" };
  const safeBranch = (branch || "main").trim().slice(0, 80) || "main";
  let response: Response;
  try {
    response = await fetcher(`https://api.github.com/repos/${fullName}/git/trees/${encodeURIComponent(safeBranch)}?recursive=1`, {
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": "Ai.Skteam-LocalModelSearch",
        "X-GitHub-Api-Version": "2022-11-28",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });
  } catch {
    return { ok: false, status: 0, message: "GITHUB_UNREACHABLE" };
  }
  if (!response.ok) return { ok: false, status: response.status, message: `GITHUB_${response.status}` };
  const payload = (await response.json().catch(() => null)) as GithubTreeJson | null;
  const paths = (payload?.tree ?? []).map(item => String(item.path ?? "")).filter(Boolean);
  const configPath = paths.filter(path => path.endsWith("mlc-chat-config.json")).sort((a, b) => a.split("/").length - b.split("/").length)[0];
  if (!configPath) return { ok: false, status: 422, message: "NOT_MLC_MODEL" };
  const wasmPath = paths
    .filter(path => path.endsWith(".wasm"))
    .sort((a, b) => {
      const score = (path: string) => (path.includes("webgpu") ? 2 : 0) + (path.toLowerCase().includes("mlc") ? 1 : 0);
      return score(b) - score(a) || a.length - b.length;
    })[0] ?? "";
  const dir = configPath.includes("/") ? configPath.slice(0, configPath.lastIndexOf("/")) : "";
  const originBase = `${origin.replace(/\/+$/, "")}/api/local-model/gh/${fullName}/resolve/${encodeURIComponent(safeBranch)}`;
  const base = `${originBase}${dir ? `/${dir}` : ""}/`;
  // A repository may hold weights/config only; the client then falls back to a prebuilt wasm
  // library from WebLLM with the same model id.
  const modelLib = wasmPath ? `${originBase}/${wasmPath}` : "";
  return { ok: true, fullName, branch: safeBranch, sourceBase: base, modelLib, configPath, wasmPath };
}
