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
