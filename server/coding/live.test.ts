/**
 * A real run against GitHub, for a manual check only:
 *   SK_LIVE_GITHUB=1 GITHUB_TOKEN=... npx vitest run server/coding/live.test.ts
 * It is skipped in a normal test run.
 */
import { describe, expect, it } from "vitest";
import { createGithubBranch, commitGithubFile, readGithubFile, testGithubConnection } from "../integrations/github";
import { dispatchRun, ensureRunWorkflow, getRun, getRunLines, latestRun } from "./githubRunner";

const live = process.env.SK_LIVE_GITHUB === "1" && Boolean(process.env.GITHUB_TOKEN);
const token = process.env.GITHUB_TOKEN ?? "";
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

describe.skipIf(!live)("live GitHub run", () => {
  it("creates a repo file, runs the workflow and gets a green result", async () => {
    const account = await testGithubConnection(fetch, token);
    expect(account.ok).toBe(true);
    const repo = `${account.login}/skteam-live-probe`;
    // The probe repo is created out of band (see the report); here we use it as a member repo.
    const branch = `probe/${Date.now()}`;
    const created = await createGithubBranch(fetch, token, repo, branch, "main");
    expect(created.ok).toBe(true);

    const file = await commitGithubFile(fetch, token, {
      fullName: repo, branch, path: "hello.txt", content: `hello ${Date.now()}`, message: "probe: touch hello.txt", testsPassed: true,
    });
    expect(file.ok).toBe(true);
    const back = await readGithubFile(fetch, token, repo, "hello.txt", branch);
    expect(back.ok).toBe(true);

    const workflow = await ensureRunWorkflow(fetch, token, repo);
    expect(workflow.ok).toBe(true);
    const dispatched = await dispatchRun(fetch, token, repo, "npm test --if-present", branch);
    expect(dispatched.ok).toBe(true);

    let runId: number | null = null;
    for (let attempt = 0; attempt < 8 && !runId; attempt += 1) {
      await wait(1500);
      runId = (await latestRun(fetch, token, repo)).run?.id ?? null;
    }
    expect(runId).toBeTruthy();

    let conclusion = "";
    for (let attempt = 0; attempt < 50; attempt += 1) {
      await wait(6000);
      const state = await getRun(fetch, token, repo, Number(runId));
      if (state.run?.status === "completed") { conclusion = String(state.run.conclusion); break; }
    }
    const lines = await getRunLines(fetch, token, repo, Number(runId));
    expect(lines.lines.length).toBeGreaterThan(0);
    expect(conclusion).toBe("success");
  }, 360_000);
});
