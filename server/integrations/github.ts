/**
 * One place that talks to GitHub. A member can connect in two ways:
 *   1. paste a fine-grained token (works today),
 *   2. OAuth, when GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET are set.
 * Both ways end in the same `workspace_integrations` row, so every route below reads one token.
 */

export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

export type GithubRepo = {
  fullName: string;
  name: string;
  owner: string;
  private: boolean;
  defaultBranch: string;
  htmlUrl: string;
  updatedAt: string | null;
};

export type GithubTreeEntry = { path: string; type: "blob" | "tree"; size: number | null };

const API = "https://api.github.com";

function headers(token: string): Record<string, string> {
  return {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${token}`,
    "User-Agent": "Ai.Skteam-Agent",
    "X-GitHub-Api-Version": "2022-11-28",
    "Content-Type": "application/json",
  };
}

async function call<T>(fetcher: Fetcher, token: string, path: string, init: RequestInit = {}): Promise<{ ok: boolean; status: number; data: T | null; message: string }> {
  const response = await fetcher(`${API}${path}`, { ...init, headers: { ...headers(token), ...(init.headers as Record<string, string> | undefined) } });
  const data = (await response.json().catch(() => null)) as T | null;
  const message = data && typeof data === "object" && "message" in data ? String((data as { message?: string }).message ?? "") : "";
  return { ok: response.ok, status: response.status, data, message };
}

/** The end of the token is the only part a screen may show. */
export function tokenEnd(token: string): string {
  const clean = token.trim();
  return clean.length <= 4 ? "••••" : clean.slice(-4);
}

export async function testGithubConnection(fetcher: Fetcher, token: string): Promise<{ ok: boolean; login: string; name: string; message: string }> {
  const result = await call<{ login?: string; name?: string }>(fetcher, token, "/user");
  return {
    ok: result.ok,
    login: String(result.data?.login ?? ""),
    name: String(result.data?.name ?? ""),
    message: result.ok ? "GITHUB_CONNECTED" : result.message || `GITHUB_${result.status}`,
  };
}

export async function listGithubRepos(fetcher: Fetcher, token: string): Promise<{ ok: boolean; repos: GithubRepo[]; message: string }> {
  const result = await call<Array<{ full_name?: string; name?: string; owner?: { login?: string }; private?: boolean; default_branch?: string; html_url?: string; updated_at?: string }>>(
    fetcher, token, "/user/repos?per_page=50&sort=updated",
  );
  const repos = (result.data ?? []).map(row => ({
    fullName: String(row.full_name ?? ""),
    name: String(row.name ?? ""),
    owner: String(row.owner?.login ?? ""),
    private: row.private === true,
    defaultBranch: String(row.default_branch ?? "main"),
    htmlUrl: String(row.html_url ?? ""),
    updatedAt: row.updated_at ?? null,
  })).filter(repo => repo.fullName);
  return { ok: result.ok, repos, message: result.ok ? "GITHUB_REPOS" : result.message || `GITHUB_${result.status}` };
}

export function splitRepo(fullName: string): { owner: string; repo: string } | null {
  const match = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/.exec(fullName.trim());
  return match ? { owner: match[1], repo: match[2] } : null;
}

export async function readGithubTree(fetcher: Fetcher, token: string, fullName: string, ref = "main"): Promise<{ ok: boolean; entries: GithubTreeEntry[]; truncated: boolean; message: string }> {
  const parts = splitRepo(fullName);
  if (!parts) return { ok: false, entries: [], truncated: false, message: "INVALID_REPO" };
  const result = await call<{ tree?: Array<{ path?: string; type?: string; size?: number }>; truncated?: boolean }>(
    fetcher, token, `/repos/${parts.owner}/${parts.repo}/git/trees/${encodeURIComponent(ref)}?recursive=1`,
  );
  const entries = (result.data?.tree ?? [])
    .filter(row => row.type === "blob" || row.type === "tree")
    .slice(0, 2000)
    .map(row => ({ path: String(row.path ?? ""), type: row.type as "blob" | "tree", size: typeof row.size === "number" ? row.size : null }))
    .filter(row => row.path);
  return { ok: result.ok, entries, truncated: result.data?.truncated === true, message: result.ok ? "GITHUB_TREE" : result.message || `GITHUB_${result.status}` };
}

export async function readGithubFile(fetcher: Fetcher, token: string, fullName: string, path: string, ref = "main"): Promise<{ ok: boolean; text: string; sha: string; message: string }> {
  const parts = splitRepo(fullName);
  if (!parts) return { ok: false, text: "", sha: "", message: "INVALID_REPO" };
  const result = await call<{ content?: string; encoding?: string; sha?: string }>(
    fetcher, token, `/repos/${parts.owner}/${parts.repo}/contents/${path.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(ref)}`,
  );
  if (!result.ok) return { ok: false, text: "", sha: "", message: result.message || `GITHUB_${result.status}` };
  const text = result.data?.encoding === "base64" && result.data.content
    ? Buffer.from(result.data.content, "base64").toString("utf8")
    : "";
  return { ok: true, text, sha: String(result.data?.sha ?? ""), message: "GITHUB_FILE" };
}

/** Creates a branch from a base branch (main by default) and returns its first commit sha. */
export async function createGithubBranch(fetcher: Fetcher, token: string, fullName: string, branch: string, from = "main"): Promise<{ ok: boolean; branch: string; sha: string; message: string }> {
  const parts = splitRepo(fullName);
  if (!parts) return { ok: false, branch, sha: "", message: "INVALID_REPO" };
  if (!/^[A-Za-z0-9._/-]{1,100}$/.test(branch) || branch.startsWith("main") || branch.startsWith("master")) {
    return { ok: false, branch, sha: "", message: "INVALID_BRANCH" };
  }
  const base = await call<{ object?: { sha?: string } }>(fetcher, token, `/repos/${parts.owner}/${parts.repo}/git/ref/heads/${encodeURIComponent(from)}`);
  if (!base.ok || !base.data?.object?.sha) return { ok: false, branch, sha: "", message: base.message || "BASE_BRANCH_NOT_FOUND" };
  const created = await call<{ object?: { sha?: string } }>(fetcher, token, `/repos/${parts.owner}/${parts.repo}/git/refs`, {
    method: "POST",
    body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: base.data.object.sha }),
  });
  return { ok: created.ok, branch, sha: base.data.object.sha, message: created.ok ? "BRANCH_CREATED" : created.message || `GITHUB_${created.status}` };
}

/**
 * Makes sure a working branch exists. A missing branch is created from the base branch (main).
 * An existing branch is left untouched.
 */
export async function ensureGithubBranch(
  fetcher: Fetcher, token: string, fullName: string, branch: string, from = "main",
): Promise<{ ok: boolean; created: boolean; branch: string; message: string }> {
  const parts = splitRepo(fullName);
  if (!parts) return { ok: false, created: false, branch, message: "INVALID_REPO" };
  const name = branch.trim();
  if (!/^[A-Za-z0-9._/-]{1,100}$/.test(name) || name.startsWith("main") || name.startsWith("master")) {
    return { ok: false, created: false, branch: name, message: "INVALID_BRANCH" };
  }
  const existing = await call<{ object?: { sha?: string } }>(fetcher, token, `/repos/${parts.owner}/${parts.repo}/git/ref/heads/${encodeURIComponent(name)}`);
  if (existing.ok) return { ok: true, created: false, branch: name, message: "BRANCH_EXISTS" };
  if (existing.status !== 404) return { ok: false, created: false, branch: name, message: existing.message || `GITHUB_${existing.status}` };
  const created = await createGithubBranch(fetcher, token, fullName, name, from);
  if (created.ok) return { ok: true, created: true, branch: name, message: "BRANCH_CREATED" };
  // A parallel request may have created the same branch just now.
  if (/already exists/i.test(created.message)) return { ok: true, created: false, branch: name, message: "BRANCH_EXISTS" };
  return { ok: false, created: false, branch: name, message: created.message || "BRANCH_CREATE_FAILED" };
}

/**
 * Without a green test run, main and deploy are locked. A feature branch is allowed.
 * This is the single rule every commit and deploy route asks.
 */
export function deployAllowed(input: { branch: string; testsPassed: boolean }): { allowed: boolean; reason: string } {
  const branch = input.branch.trim();
  if (!branch) return { allowed: false, reason: "BRANCH_REQUIRED" };
  const protectedBranch = /^(main|master|production|prod)$/i.test(branch);
  if (protectedBranch && !input.testsPassed) return { allowed: false, reason: "TESTS_NOT_GREEN" };
  if (!input.testsPassed) return { allowed: false, reason: "TESTS_NOT_GREEN" };
  return { allowed: true, reason: "ALLOWED" };
}

export async function commitGithubFile(
  fetcher: Fetcher,
  token: string,
  input: { fullName: string; branch: string; path: string; content: string; message: string; sha?: string; testsPassed: boolean },
): Promise<{ ok: boolean; sha: string; message: string }> {
  const parts = splitRepo(input.fullName);
  if (!parts) return { ok: false, sha: "", message: "INVALID_REPO" };
  // main stays closed without a green test run; a working branch takes ordinary saves.
  const protectedBranch = /^(main|master|production|prod)$/i.test(input.branch.trim());
  if (protectedBranch) {
    const gate = deployAllowed({ branch: input.branch, testsPassed: input.testsPassed });
    if (!gate.allowed) return { ok: false, sha: "", message: gate.reason };
  }
  const result = await call<{ content?: { sha?: string } }>(
    fetcher, token,
    `/repos/${parts.owner}/${parts.repo}/contents/${input.path.split("/").map(encodeURIComponent).join("/")}`,
    {
      method: "PUT",
      body: JSON.stringify({
        message: input.message.slice(0, 200),
        content: Buffer.from(input.content, "utf8").toString("base64"),
        branch: input.branch,
        ...(input.sha ? { sha: input.sha } : {}),
      }),
    },
  );
  return { ok: result.ok, sha: String(result.data?.content?.sha ?? ""), message: result.ok ? "COMMITTED" : result.message || `GITHUB_${result.status}` };
}

export async function createGithubPull(
  fetcher: Fetcher, token: string,
  input: { fullName: string; head: string; base?: string; title: string; body?: string },
): Promise<{ ok: boolean; url: string; message: string }> {
  const parts = splitRepo(input.fullName);
  if (!parts) return { ok: false, url: "", message: "INVALID_REPO" };
  const result = await call<{ html_url?: string }>(fetcher, token, `/repos/${parts.owner}/${parts.repo}/pulls`, {
    method: "POST",
    body: JSON.stringify({ title: input.title.slice(0, 200), head: input.head, base: input.base ?? "main", body: input.body ?? "" }),
  });
  return { ok: result.ok, url: String(result.data?.html_url ?? ""), message: result.ok ? "PULL_CREATED" : result.message || `GITHUB_${result.status}` };
}

export async function deleteGithubFile(
  fetcher: Fetcher, token: string,
  input: { fullName: string; branch: string; path: string; message: string },
): Promise<{ ok: boolean; message: string }> {
  const parts = splitRepo(input.fullName);
  if (!parts) return { ok: false, message: "INVALID_REPO" };
  if (/^(main|master)$/i.test(input.branch)) return { ok: false, message: "MAIN_LOCKED" };
  const current = await call<{ sha?: string }>(fetcher, token, `/repos/${parts.owner}/${parts.repo}/contents/${input.path.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(input.branch)}`);
  if (!current.ok || !current.data?.sha) return { ok: false, message: "FILE_NOT_FOUND" };
  const result = await call(fetcher, token, `/repos/${parts.owner}/${parts.repo}/contents/${input.path.split("/").map(encodeURIComponent).join("/")}`, {
    method: "DELETE",
    body: JSON.stringify({ message: input.message.slice(0, 200), sha: current.data.sha, branch: input.branch }),
  });
  return { ok: result.ok, message: result.ok ? "DELETED" : result.message || `GITHUB_${result.status}` };
}

export function githubOAuthUrl(input: { clientId: string; redirectUri: string; state: string }): string {
  const params = new URLSearchParams({ client_id: input.clientId, redirect_uri: input.redirectUri, scope: "repo", state: input.state });
  return `https://github.com/login/oauth/authorize?${params.toString()}`;
}

export async function exchangeGithubCode(fetcher: Fetcher, input: { clientId: string; clientSecret: string; code: string }): Promise<{ ok: boolean; token: string; message: string }> {
  const response = await fetcher("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ client_id: input.clientId, client_secret: input.clientSecret, code: input.code }),
  });
  const data = (await response.json().catch(() => ({}))) as { access_token?: string; error_description?: string; error?: string };
  return { ok: Boolean(data.access_token), token: String(data.access_token ?? ""), message: data.access_token ? "TOKEN_READY" : String(data.error_description ?? data.error ?? "OAUTH_FAILED") };
}
