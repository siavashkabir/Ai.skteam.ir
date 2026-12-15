import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearRepoCache, filterRepos, mapRepo, nextPageFromLink, searchGithubRepos, sortRepos } from "./githubSearch";

const rows = [
  { full_name: "siavash/old", pushed_at: "2026-01-01T00:00:00Z", default_branch: "main", private: true, language: "TypeScript", html_url: "https://github.com/siavash/old", permissions: { push: false } },
  { full_name: "siavash/new", pushed_at: "2026-12-01T00:00:00Z", default_branch: "master", private: false, language: "Go", html_url: "https://github.com/siavash/new", permissions: { push: true } },
  { full_name: "team/site", pushed_at: "2026-11-01T00:00:00Z", default_branch: "main", private: true, language: null, html_url: "https://github.com/team/site", permissions: { admin: true } },
];

function fakeFetch(payload: unknown, init: { status?: number; link?: string } = {}) {
  return vi.fn(async () => new Response(JSON.stringify(payload), {
    status: init.status ?? 200,
    headers: { "content-type": "application/json", ...(init.link ? { link: init.link } : {}) },
  }));
}

beforeEach(() => clearRepoCache());

describe("github repository search", () => {
  it("maps the real fields the page shows", () => {
    const row = mapRepo(rows[1]);
    expect(row).toEqual({
      fullName: "siavash/new", pushedAt: "2026-12-01T00:00:00Z", defaultBranch: "master",
      private: false, language: "Go", canPush: true, htmlUrl: "https://github.com/siavash/new",
    });
    expect(mapRepo(rows[0]).canPush).toBe(false);
    expect(mapRepo(rows[2]).canPush).toBe(true);
  });

  it("filters by name and language, and puts writable repos first", () => {
    const mapped = rows.map(mapRepo);
    expect(filterRepos(mapped, "new").map(row => row.fullName)).toEqual(["siavash/new"]);
    expect(filterRepos(mapped, "go").map(row => row.fullName)).toEqual(["siavash/new"]);
    expect(sortRepos(mapped).map(row => row.fullName)).toEqual(["siavash/new", "team/site", "siavash/old"]);
  });

  it("reads the next page from the Link header", () => {
    expect(nextPageFromLink('<https://api.github.com/user/repos?page=3>; rel="next"')).toBe(3);
    expect(nextPageFromLink(null)).toBeNull();
  });

  it("returns the list and asks for the next page", async () => {
    const fetcher = fakeFetch(rows, { link: '<https://api.github.com/user/repos?page=2>; rel="next"' });
    const result = await searchGithubRepos(fetcher as unknown as typeof fetch, "token-1", { page: 1 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.repos[0].fullName).toBe("siavash/new");
    expect(result.hasMore).toBe(true);
    expect(result.writable).toBe(2);
    expect(String(fetcher.mock.calls[0][0])).toContain("sort=pushed");
  });

  it("loads page two without mixing it with page one", async () => {
    const fetcher = fakeFetch([rows[0]]);
    const result = await searchGithubRepos(fetcher as unknown as typeof fetch, "token-2", { page: 2 });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.page).toBe(2);
    expect(String(fetcher.mock.calls[0][0])).toContain("page=2");
  });

  it("reports an invalid token instead of an empty list", async () => {
    const fetcher = fakeFetch({ message: "Bad credentials" }, { status: 401 });
    const result = await searchGithubRepos(fetcher as unknown as typeof fetch, "bad", {});
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toBe("GITHUB_TOKEN_INVALID");
  });

  it("caches a short answer so typing does not call GitHub every time", async () => {
    const fetcher = fakeFetch(rows);
    await searchGithubRepos(fetcher as unknown as typeof fetch, "token-3", { query: "site" });
    await searchGithubRepos(fetcher as unknown as typeof fetch, "token-3", { query: "site" });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
