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

import { inspectGithubModel, mapModelRepo, searchGithubModels, clearModelCache } from "./githubSearch";

describe("github light model search", () => {
  beforeEach(() => clearModelCache());

  it("maps a repository into a model row with size and MLC flag", () => {
    const row = mapModelRepo({
      full_name: "Kaneki-x/Qwen2-0.5B-Instruct-q4f16_0-MLC",
      description: "A small MLC model",
      stargazers_count: 12,
      size: 3682,
      language: "Python",
      html_url: "https://github.com/Kaneki-x/Qwen2-0.5B-Instruct-q4f16_0-MLC",
      default_branch: "main",
      updated_at: "2026-12-01T00:00:00Z",
    });
    expect(row?.modelId).toBe("Qwen2-0.5B-Instruct-q4f16_0-MLC");
    expect(row?.downloadMb).toBe(4);
    expect(row?.ramGb).toBe(4);
    expect(row?.isMlc).toBe(true);
  });

  it("drops repositories that are unrelated to models", () => {
    expect(mapModelRepo({ full_name: "someone/website", description: "My portfolio" })).toBeNull();
  });

  it("sorts MLC repositories first and rejects rate-limit errors honestly", async () => {
    const fetcher = fakeFetch({
      items: [
        { full_name: "a/llama-tool", description: "llama helper", stargazers_count: 500, size: 10, default_branch: "main" },
        { full_name: "b/Qwen-0.5B-MLC", description: "small MLC model", stargazers_count: 3, size: 100, default_branch: "main" },
      ],
    });
    const result = await searchGithubModels(fetcher as unknown as typeof fetch, "");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.models[0].fullName).toBe("b/Qwen-0.5B-MLC");
    expect(String(fetcher.mock.calls[0][0])).toContain("/search/repositories?q=");

    const limited = await searchGithubModels(fakeFetch({ message: "rate limit" }, { status: 403 }) as unknown as typeof fetch, "q");
    expect(limited.ok).toBe(false);
    if (!limited.ok) expect(limited.message).toBe("GITHUB_RATE_LIMITED");
  });

  it("inspects a repository and returns proxy URLs for the config folder and wasm", async () => {
    const fetcher = fakeFetch({
      tree: [
        { path: "mlc-chat-config.json" },
        { path: "ndarray-cache.json" },
        { path: "params_shard_0.bin" },
        { path: "libs/qwen-webgpu.wasm" },
      ],
    });
    const result = await inspectGithubModel(fetcher as unknown as typeof fetch, "b/Qwen-0.5B-MLC", "main", "https://ai.skteam.ir");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.sourceBase).toBe("https://ai.skteam.ir/api/local-model/gh/b/Qwen-0.5B-MLC/resolve/main/");
    expect(result.modelLib).toBe("https://ai.skteam.ir/api/local-model/gh/b/Qwen-0.5B-MLC/resolve/main/libs/qwen-webgpu.wasm");
  });

  it("sends the server GitHub token when one is configured", async () => {
    const fetcher = fakeFetch({ items: [] });
    await searchGithubModels(fetcher as unknown as typeof fetch, "qwen", 5, "test-token");
    const init = fetcher.mock.calls[0][1] as { headers?: Record<string, string> } | undefined;
    expect(init?.headers?.Authorization).toBe("Bearer test-token");
  });

  it("refuses a repository without mlc-chat-config.json", async () => {
    const fetcher = fakeFetch({ tree: [{ path: "README.md" }] });
    const result = await inspectGithubModel(fetcher as unknown as typeof fetch, "b/not-a-model", "main", "https://ai.skteam.ir");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toBe("NOT_MLC_MODEL");
  });

  it("accepts a config-only repository so the client can use a prebuilt wasm library", async () => {
    const fetcher = fakeFetch({ tree: [{ path: "mlc-chat-config.json" }, { path: "params_shard_0.bin" }] });
    const result = await inspectGithubModel(fetcher as unknown as typeof fetch, "b/Qwen2-0.5B-Instruct-q4f16_1-MLC", "main", "https://ai.skteam.ir");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.sourceBase).toBe("https://ai.skteam.ir/api/local-model/gh/b/Qwen2-0.5B-Instruct-q4f16_1-MLC/resolve/main/");
    expect(result.modelLib).toBe("");
  });
});
