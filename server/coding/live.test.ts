/**
 * A real run against GitHub, for a manual check only:
 *   SK_LIVE_GITHUB=1 GITHUB_TOKEN=... npx vitest run server/coding/live.test.ts
 * It is skipped in a normal test run. The token needs `repo`; workflow dispatch needs
 * `workflow` (or Actions write). Without that scope the dispatch test skips and says why.
 */
import { describe, expect, it } from "vitest";
import { createGithubBranch, commitGithubFile, createGithubPull, readGithubFile, readGithubTree, testGithubConnection } from "../integrations/github";
import { dispatchRun, getRun, getRunLines, latestRun } from "./githubRunner";

const live = process.env.SK_LIVE_GITHUB === "1" && Boolean(process.env.GITHUB_TOKEN);
const token = process.env.GITHUB_TOKEN ?? "";
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function actionsAccess(login: string): Promise<number> {
  const response = await fetch(`https://api.github.com/repos/${login}/skteam-live-probe/actions/workflows`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "User-Agent": "skteam-live-probe" },
  });
  return response.status;
}

describe.skipIf(!live)("live GitHub", () => {
  it("connects, reads the tree, saves a file on a branch and opens a pull request", async () => {
    const account = await testGithubConnection(fetch, token);
    expect(account.ok).toBe(true);
    const repo = `${account.login}/skteam-live-probe`;

    const tree = await readGithubTree(fetch, token, repo, "main");
    expect(tree.ok).toBe(true);
    expect(tree.entries.length).toBeGreaterThan(0);

    const branch = `probe/${Date.now()}`;
    const created = await createGithubBranch(fetch, token, repo, branch, "main");
    expect(created.ok).toBe(true);

    const stamp = Date.now();
    const file = await commitGithubFile(fetch, token, {
      fullName: repo, branch, path: "hello.txt", content: `hello ${stamp}`, message: "probe: touch hello.txt", testsPassed: true,
    });
    expect(file.ok).toBe(true);

    const back = await readGithubFile(fetch, token, repo, "hello.txt", branch);
    expect(back.ok).toBe(true);
    expect(back.text).toContain(String(stamp));

    const pull = await createGithubPull(fetch, token, {
      fullName: repo, head: branch, base: "main", title: `probe ${stamp}`, body: "Live check from the SK Team coding page.",
    });
    expect(pull.ok).toBe(true);
    expect(pull.url).toContain("github.com");
  }, 120_000);

  it("runs the workflow, reads the live log and stops cleanly", async (ctx) => {
    const account = await testGithubConnection(fetch, token);
    const repo = `${account.login}/skteam-live-probe`;
    if (await actionsAccess(account.login) === 403) {
      ctx.skip();
      return;
    }
    const dispatched = await dispatchRun(fetch, token, repo, "npm test --if-present", "main");
    expect(dispatched.ok).toBe(true);

    let runId: number | null = null;
    for (let attempt = 0; attempt < 8 && !runId; attempt += 1) {
      await wait(1500);
      runId = (await latestRun(fetch, token, repo)).run?.id ?? null;
    }
    expect(runId).toBeTruthy();

    let lines: string[] = [];
    for (let attempt = 0; attempt < 40; attempt += 1) {
      await wait(5000);
      const state = await getRun(fetch, token, repo, Number(runId));
      lines = (await getRunLines(fetch, token, repo, Number(runId))).lines;
      if (state.run?.status === "completed") break;
    }
    expect(lines.length).toBeGreaterThan(0);
  }, 300_000);
});
