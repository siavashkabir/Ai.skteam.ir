import { describe, expect, it } from "vitest";
import {
  commitGithubFile, createGithubBranch, deployAllowed, ensureGithubBranch, exchangeGithubCode, githubOAuthUrl,
  listGithubRepos, readGithubFile, readGithubTree, splitRepo, testGithubConnection, tokenEnd,
} from "./github";

type Call = { url: string; init?: RequestInit };
function fakeFetch(handler: (call: Call) => { status?: number; body: unknown }) {
  const calls: Call[] = [];
  const fetcher = async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const { status = 200, body } = handler({ url, init });
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  };
  return { fetcher, calls };
}

const REPO = "sia/test-repo";

describe("github connection", () => {
  it("reads the login name and never needs more than the token", async () => {
    const { fetcher, calls } = fakeFetch(() => ({ body: { login: "sia", name: "Siavash" } }));
    const result = await testGithubConnection(fetcher, "ghp_secret_abcd");
    expect(result.ok).toBe(true);
    expect(result.login).toBe("sia");
    expect(calls[0].url).toBe("https://api.github.com/user");
    expect((calls[0].init?.headers as Record<string, string>).Authorization).toBe("Bearer ghp_secret_abcd");
  });

  it("reports a bad key as a clear message", async () => {
    const { fetcher } = fakeFetch(() => ({ status: 401, body: { message: "Bad credentials" } }));
    const result = await testGithubConnection(fetcher, "bad");
    expect(result.ok).toBe(false);
    expect(result.message).toContain("Bad credentials");
  });

  it("shows only the end of the token", () => {
    expect(tokenEnd("ghp_1234567890abcd")).toBe("abcd");
    expect(tokenEnd("abc")).toBe("••••");
  });
});

describe("repos and tree", () => {
  it("lists the member repos with their default branch", async () => {
    const { fetcher } = fakeFetch(() => ({ body: [
      { full_name: REPO, name: "test-repo", owner: { login: "sia" }, private: true, default_branch: "main", html_url: "https://github.com/sia/test-repo", updated_at: "2026-12-01T00:00:00Z" },
    ] }));
    const result = await listGithubRepos(fetcher, "t");
    expect(result.repos).toHaveLength(1);
    expect(result.repos[0]).toMatchObject({ fullName: REPO, private: true, defaultBranch: "main" });
  });

  it("rejects a repo name that is not owner/name", () => {
    expect(splitRepo("only-name")).toBeNull();
    expect(splitRepo("a/b")).toEqual({ owner: "a", repo: "b" });
  });

  it("reads a project tree and keeps only files and folders", async () => {
    const { fetcher } = fakeFetch(() => ({ body: { tree: [
      { path: "src", type: "tree" },
      { path: "src/index.ts", type: "blob", size: 120 },
      { path: ".gitmodules", type: "commit" },
    ], truncated: false } }));
    const result = await readGithubTree(fetcher, "t", REPO, "main");
    expect(result.ok).toBe(true);
    expect(result.entries.map(entry => entry.path)).toEqual(["src", "src/index.ts"]);
  });

  it("reads one file as text", async () => {
    const { fetcher } = fakeFetch(() => ({ body: { content: Buffer.from("hello").toString("base64"), encoding: "base64", sha: "abc" } }));
    const result = await readGithubFile(fetcher, "t", REPO, "README.md");
    expect(result.text).toBe("hello");
    expect(result.sha).toBe("abc");
  });
});

describe("branches", () => {
  it("creates a feature branch from main", async () => {
    const { fetcher, calls } = fakeFetch(({ url }) => {
      if (url.includes("/git/ref/heads/main")) return { body: { object: { sha: "base123" } } };
      if (url.endsWith("/git/refs")) return { status: 201, body: { ref: "refs/heads/feature/x" } };
      return { status: 404, body: {} };
    });
    const result = await createGithubBranch(fetcher, "t", REPO, "feature/x", "main");
    expect(result.ok).toBe(true);
    const create = calls.find(call => call.url.endsWith("/git/refs"));
    expect(JSON.parse(String(create?.init?.body))).toEqual({ ref: "refs/heads/feature/x", sha: "base123" });
  });

  it("refuses to create a branch called main", async () => {
    const { fetcher } = fakeFetch(() => ({ body: {} }));
    expect((await createGithubBranch(fetcher, "t", REPO, "main")).message).toBe("INVALID_BRANCH");
  });

  it("keeps an existing working branch untouched", async () => {
    const { fetcher, calls } = fakeFetch(() => ({ body: { object: { sha: "abc" } } }));
    const result = await ensureGithubBranch(fetcher, "t", REPO, "skteam/agent", "main");
    expect(result).toMatchObject({ ok: true, created: false, message: "BRANCH_EXISTS" });
    expect(calls.some(call => call.init?.method === "POST")).toBe(false);
  });

  it("creates a missing working branch from main", async () => {
    const { fetcher, calls } = fakeFetch(({ url, init }) => {
      if ((init?.method ?? "GET") === "GET" && url.includes("/git/ref/heads/skteam%2Fagent")) return { status: 404, body: { message: "Not Found" } };
      if (url.includes("/git/ref/heads/main")) return { body: { object: { sha: "base123" } } };
      if (url.endsWith("/git/refs") && init?.method === "POST") return { status: 201, body: { ref: "refs/heads/skteam/agent" } };
      return { status: 404, body: {} };
    });
    const result = await ensureGithubBranch(fetcher, "t", REPO, "skteam/agent", "main");
    expect(result).toMatchObject({ ok: true, created: true, message: "BRANCH_CREATED" });
    const create = calls.find(call => call.url.endsWith("/git/refs"));
    expect(JSON.parse(String(create?.init?.body))).toEqual({ ref: "refs/heads/skteam/agent", sha: "base123" });
  });
});

describe("deploy lock", () => {
  it("locks main and deploy when tests are not green", () => {
    expect(deployAllowed({ branch: "main", testsPassed: false })).toEqual({ allowed: false, reason: "TESTS_NOT_GREEN" });
    expect(deployAllowed({ branch: "feature/x", testsPassed: false }).allowed).toBe(false);
    expect(deployAllowed({ branch: "main", testsPassed: true }).allowed).toBe(true);
  });

  it("does not commit to main without a green test run", async () => {
    const { fetcher, calls } = fakeFetch(() => ({ body: {} }));
    const blocked = await commitGithubFile(fetcher, "t", { fullName: REPO, branch: "main", path: "a.txt", content: "x", message: "m", testsPassed: false });
    expect(blocked.ok).toBe(false);
    expect(blocked.message).toBe("TESTS_NOT_GREEN");
    expect(calls).toHaveLength(0);

    const allowed = await commitGithubFile(fetcher, "t", { fullName: REPO, branch: "feature/x", path: "a.txt", content: "x", message: "m", testsPassed: true });
    expect(allowed.ok).toBe(true);
  });
});

describe("oauth", () => {
  it("builds an authorize URL with the repo scope", () => {
    const url = new URL(githubOAuthUrl({ clientId: "cid", redirectUri: "https://ai.skteam.ir/api/v1/integrations/github/oauth/callback", state: "s1" }));
    expect(url.searchParams.get("scope")).toBe("repo");
    expect(url.searchParams.get("client_id")).toBe("cid");
  });

  it("exchanges the code for a token", async () => {
    const { fetcher } = fakeFetch(() => ({ body: { access_token: "gho_abc" } }));
    const result = await exchangeGithubCode(fetcher, { clientId: "c", clientSecret: "s", code: "code" });
    expect(result.token).toBe("gho_abc");
  });
});
