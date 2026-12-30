import { describe, expect, it } from "vitest";
import {
  approvalRequired, cancelRun, compareFiles, deleteFileGate, dispatchFailure, dispatchRun, ensureRunWorkflow, getRun, getRunLines,
  latestRun, repoInfo, zipStored,
} from "./githubRunner";

type Call = { url: string; init?: RequestInit };
function fakeFetch(handler: (call: Call) => { status?: number; body?: unknown }) {
  const calls: Call[] = [];
  const fetcher = async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const { status = 200, body = {} } = handler({ url, init });
    return new Response(status === 204 ? null : JSON.stringify(body), { status });
  };
  return { fetcher, calls };
}

const REPO = "sia/demo";

describe("workflow setup", () => {
  it("does nothing when the workflow is already there", async () => {
    const { fetcher, calls } = fakeFetch(() => ({ body: { sha: "abc" } }));
    const result = await ensureRunWorkflow(fetcher, "t", REPO, "main");
    expect(result.created).toBe(false);
    expect(calls).toHaveLength(1);
  });

  it("sends the workflow file when the repo does not have it", async () => {
    const { fetcher, calls } = fakeFetch(({ url, init }) => {
      if ((init?.method ?? "GET") === "GET") return { status: 404, body: { message: "Not Found" } };
      return { status: 201, body: { content: { sha: "new" } } };
    });
    const result = await ensureRunWorkflow(fetcher, "t", REPO);
    expect(result.ok).toBe(true);
    expect(result.created).toBe(true);
    const put = calls.find(call => call.init?.method === "PUT");
    expect(put?.url).toContain("/contents/.github/workflows/skteam-run.yml");
    const body = JSON.parse(String(put?.init?.body));
    expect(body.branch).toBe("main");
    const yml = Buffer.from(body.content, "base64").toString("utf8");
    expect(yml).toContain("workflow_dispatch");
    expect(yml).toContain("npm ci");
    expect(yml).toContain("inputs.command");
  });

  it("reports a repo the token cannot write to", async () => {
    const { fetcher } = fakeFetch(({ init }) => (init?.method === "GET" ? { status: 404, body: {} } : { status: 403, body: { message: "Resource not accessible by integration" } }));
    const result = await ensureRunWorkflow(fetcher, "t", REPO, "main");
    expect(result.ok).toBe(false);
    expect(result.message).toContain("Resource not accessible");
  });
});

describe("dispatch and status", () => {
  it("reads the repository default branch", async () => {
    const { fetcher, calls } = fakeFetch(() => ({ body: { default_branch: "develop" } }));
    const info = await repoInfo(fetcher, "t", REPO);
    expect(info.ok).toBe(true);
    expect(info.defaultBranch).toBe("develop");
    expect(calls[0].url).toContain("/repos/sia/demo");
  });

  it("dispatches from the default branch given by the caller", async () => {
    const { fetcher, calls } = fakeFetch(() => ({ status: 204 }));
    const result = await dispatchRun(fetcher, "t", REPO, "npm test", "feature/x", "develop");
    expect(result.ok).toBe(true);
    const body = JSON.parse(String(calls[0].init?.body));
    expect(body.ref).toBe("develop");
    expect(body.inputs).toEqual({ command: "npm test", branch: "feature/x" });
  });

  it("installs only when package.json or requirements.txt exists in the workflow", async () => {
    const { fetcher } = fakeFetch(({ init }) => (init?.method === "GET" ? { status: 404, body: {} } : { status: 201, body: {} }));
    await ensureRunWorkflow(fetcher, "t", REPO, "main");
    expect((await import("./githubRunner")).RUN_WORKFLOW).toContain("if [ -f package.json ]");
    expect((await import("./githubRunner")).RUN_WORKFLOW).toContain("if [ -f requirements.txt ]");
  });

  it("dispatches from main and passes the working branch as an input", async () => {
    const { fetcher, calls } = fakeFetch(() => ({ status: 204 }));
    const result = await dispatchRun(fetcher, "t", REPO, "npm test", "feature/x");
    expect(result.ok).toBe(true);
    const body = JSON.parse(String(calls[0].init?.body));
    // The workflow file lives on main; dispatching the new branch directly gave GitHub 404.
    expect(body.ref).toBe("main");
    expect(body.inputs).toEqual({ command: "npm test", branch: "feature/x" });
  });

  it("explains the missing Actions permission in Persian", () => {
    const failure = dispatchFailure({ status: 403, message: "Resource not accessible by personal access token" }, "skteam/work");
    expect(failure.error).toBe("GITHUB_ACTIONS_PERMISSION");
    expect(failure.status).toBe(403);
    expect(failure.detail).toContain("Actions: Read and write");
    expect(failure.detail).toContain("توکن");
  });

  it("explains a missing workflow or branch in Persian", () => {
    const failure = dispatchFailure({ status: 404, message: "Not Found" }, "skteam/work");
    expect(failure.error).toBe("DISPATCH_FAILED");
    expect(failure.detail).toContain("skteam-run");
    expect(failure.detail).toContain("skteam/work");
  });

  it("finds the newest run", async () => {
    const { fetcher } = fakeFetch(() => ({ body: { workflow_runs: [{ id: 41, status: "in_progress", conclusion: null, run_started_at: "2026-12-13T10:00:00Z" }] } }));
    const result = await latestRun(fetcher, "t", REPO);
    expect(result.run?.id).toBe(41);
    expect(result.run?.status).toBe("in_progress");
  });

  it("reads status, conclusion and timing", async () => {
    const { fetcher } = fakeFetch(() => ({ body: { id: 41, status: "completed", conclusion: "success", run_started_at: "2026-12-13T10:00:00Z", updated_at: "2026-12-13T10:01:30Z" } }));
    const run = await getRun(fetcher, "t", REPO, 41);
    expect(run.run?.conclusion).toBe("success");
    expect(run.run?.updatedAt).toBe("2026-12-13T10:01:30Z");
  });

  it("turns job steps into log lines", async () => {
    const { fetcher } = fakeFetch(() => ({ body: { jobs: [
      { name: "run", status: "completed", conclusion: "success", steps: [
        { name: "Install", status: "completed", conclusion: "success" },
        { name: "Command", status: "completed", conclusion: "failure" },
      ] },
    ] } }));
    const lines = await getRunLines(fetcher, "t", REPO, 41);
    expect(lines.lines).toEqual(["[completed/success] run", "  ✓ Install", "  ✗(failure) Command"]);
  });

  it("cancels the GitHub run", async () => {
    const { fetcher, calls } = fakeFetch(() => ({ status: 202 }));
    const result = await cancelRun(fetcher, "t", REPO, 41);
    expect(result.ok).toBe(true);
    expect(calls[0].url).toContain("/actions/runs/41/cancel");
  });

  it("skips a broken repo name", async () => {
    const { fetcher, calls } = fakeFetch(() => ({ body: {} }));
    expect((await dispatchRun(fetcher, "t", "badname", "ls", "main")).message).toBe("INVALID_REPO");
    expect(calls).toHaveLength(0);
  });

  it("lists changed files between main and the working branch", async () => {
    const { fetcher } = fakeFetch(() => ({ body: { files: [{ filename: "src/a.ts", status: "modified" }, { filename: "old.txt", status: "removed" }] } }));
    const result = await compareFiles(fetcher, "t", REPO, "main", "feature/x");
    expect(result.files.map(file => file.path)).toEqual(["src/a.ts", "old.txt"]);
  });
});

describe("approval rules", () => {
  it("asks before a file delete, an env edit, a deploy or a commit on main", () => {
    expect(approvalRequired({ action: "delete-file", path: "a.ts", branch: "feature/x" }).reason).toBe("DELETE");
    expect(approvalRequired({ action: "edit-env", path: ".env.local" }).reason).toBe("ENV");
    expect(approvalRequired({ action: "deploy", branch: "feature/x" }).reason).toBe("DEPLOY");
    expect(approvalRequired({ action: "commit-main", path: "a.ts", branch: "main" }).reason).toBe("MAIN");
  });

  it("does not ask for an ordinary save on a working branch", () => {
    expect(approvalRequired({ action: "commit-main", path: "src/a.ts", branch: "feature/x" })).toEqual({ required: false, reason: "NONE" });
  });

  it("asks for a .env file even on a working branch", () => {
    expect(approvalRequired({ action: "commit-main", path: ".env", branch: "feature/x" }).required).toBe(true);
  });
});

describe("delete gate", () => {
  it("refuses a delete without an approved card", () => {
    expect(deleteFileGate({ path: "src/a.ts", branch: "feature/x", approval: null })).toEqual({ ok: false, code: 428, error: "NEED_APPROVAL" });
  });

  it("refuses a delete that was rejected", () => {
    expect(deleteFileGate({ path: "src/a.ts", branch: "feature/x", approval: { status: "rejected" } })).toEqual({ ok: false, code: 403, error: "APPROVAL_REJECTED" });
  });

  it("allows a delete with an approved card", () => {
    expect(deleteFileGate({ path: "src/a.ts", branch: "feature/x", approval: { status: "approved" } })).toEqual({ ok: true, code: 200 });
  });

  it("wants a path", () => {
    expect(deleteFileGate({ path: " ", branch: "main", approval: { status: "approved" } }).code).toBe(400);
  });
});

describe("zip download", () => {
  it("builds a zip with the file names inside", () => {
    const zip = zipStored([{ path: "a.txt", content: "hello" }, { path: "src/b.ts", content: "export {}" }]);
    const copy = Buffer.from(zip);
    expect(copy.readUInt32LE(0)).toBe(0x04034b50);
    expect(copy.readUInt32LE(copy.length - 22)).toBe(0x06054b50);
    expect(zip.length).toBeGreaterThan(80);
    const text = Buffer.from(zip).toString("latin1");
    expect(text).toContain("a.txt");
    expect(text).toContain("src/b.ts");
  });
});
