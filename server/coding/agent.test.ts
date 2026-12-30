import { describe, expect, it } from "vitest";
import { agentDecision, agentReasonFa, buildAgentPrompt, dedupeEdits, diffLines, executeAgent, extractEdits, MAX_EDITS, type AgentDeps, type AgentStep } from "./agent";
import { isCreateFileRequest, loadFiles, pickFiles, requestedPaths, MAX_BYTES, MAX_FILES } from "./filePick";
import { NO_TESTS_AFTER_WRITE_FA, NO_TESTS_FA } from "./testPlan";

const tree = (paths: string[], size = 2_000) => paths.map(path => ({ path, type: "blob" as const, size }));

describe("file picking", () => {
  it("chooses files that match the request and skips dependencies", () => {
    const entries = [
      ...tree(["src/auth/login.ts", "src/auth/login.test.ts"]),
      ...tree(["node_modules/x/index.js", "package-lock.json", "logo.png"]),
    ];
    const picked = pickFiles(entries, "fix the auth login check");
    expect(picked.files).toContain("src/auth/login.ts");
    expect(picked.files.some(file => file.startsWith("node_modules"))).toBe(false);
    expect(picked.files).not.toContain("package-lock.json");
    expect(picked.files).not.toContain("logo.png");
  });

  it("stops at 10 files", () => {
    const entries = tree(Array.from({ length: 60 }, (_, index) => `src/agent/file${index}.ts`));
    const picked = pickFiles(entries, "agent file fix");
    expect(MAX_FILES).toBe(10);
    expect(picked.files.length).toBe(MAX_FILES);
    expect(picked.files.length).toBeLessThanOrEqual(10);
    expect(picked.skipped).toBeGreaterThan(0);
  });

  it("stops at 200 kilobytes", () => {
    const entries = tree(Array.from({ length: 40 }, (_, index) => `src/agent/big${index}.ts`), 60_000);
    const picked = pickFiles(entries, "agent big");
    expect(picked.bytes).toBeLessThanOrEqual(MAX_BYTES);
    expect(picked.files.length).toBeLessThanOrEqual(4);
  });

  it("drops a file that would pass the byte budget while reading", async () => {
    const result = await loadFiles(async path => ({ ok: true, text: path === "huge.ts" ? "x".repeat(250_000) : "small" }), ["a.ts", "huge.ts", "b.ts"]);
    expect(result.files.map(file => file.path)).toEqual(["a.ts", "b.ts"]);
    expect(result.skipped).toEqual(["huge.ts"]);
    expect(result.bytes).toBeLessThanOrEqual(MAX_BYTES);
  });

  it("understands Persian requests and picks the related source files", () => {
    const entries = tree(["src/auth/login.ts", "src/auth/login.test.ts", "src/pages/Home.tsx", "src/media/image.ts"]);
    const picked = pickFiles(entries, "تست ورود کاربر را بررسی کن و خطای ورود را اصلاح کن");
    expect(picked.files).toContain("src/auth/login.ts");
    expect(picked.files).toContain("src/auth/login.test.ts");
  });

  it("finds an explicit new Persian file request and accepts an empty existing-file list", () => {
    const entries = tree(["README.md", "src/index.ts"]);
    const request = "یک فایل docs/agent-health.txt بساز";
    const picked = pickFiles(entries, request);
    expect(requestedPaths(request)).toEqual(["docs/agent-health.txt"]);
    expect(picked.createsNew).toBe(true);
    expect(picked.missingPaths).toEqual(["docs/agent-health.txt"]);
    expect(isCreateFileRequest(request)).toBe(true);
    expect(picked.files).not.toContain("docs/agent-health.txt");
  });
});

describe("model answer", () => {
  it("reads full-file edits", () => {
    const answer = "===FILE: src/a.ts===\nexport const a = 1;\n===END===\n===FILE: src/b.ts===\nconst b = 2;\n===END===";
    expect(extractEdits(answer)).toEqual([
      { path: "src/a.ts", content: "export const a = 1;" },
      { path: "src/b.ts", content: "const b = 2;" },
    ]);
  });

  it("keeps one edit per path and the last content wins", () => {
    expect(dedupeEdits([
      { path: "src/a.ts", content: "one" },
      { path: "src/a.ts", content: "two" },
      { path: "src/b.ts", content: "three" },
    ])).toEqual([{ path: "src/a.ts", content: "two" }, { path: "src/b.ts", content: "three" }]);
  });

  it("keeps the request and the file text in the prompt", () => {
    const prompt = buildAgentPrompt("add a test", [{ path: "src/a.ts", text: "export const a = 1;" }]);
    expect(prompt).toContain("add a test");
    expect(prompt).toContain("--- FILE: src/a.ts");
  });

  it("marks added and removed lines", () => {
    const diff = diffLines("one\ntwo\nthree", "one\nTWO\nthree");
    expect(diff).toEqual([{ sign: "-", text: "two" }, { sign: "+", text: "TWO" }]);
  });
});

describe("decisions", () => {
  it("commits on green", () => {
    expect(agentDecision({ testStatus: "green", attempt: 0 })).toBe("commit");
  });

  it("retries once on red and then stops", () => {
    expect(agentDecision({ testStatus: "red", attempt: 0 })).toBe("retry");
    expect(agentDecision({ testStatus: "red", attempt: 1 })).toBe("stop");
    expect(agentDecision({ testStatus: "unknown", attempt: 0 })).toBe("stop");
    expect(agentDecision({ testStatus: "none", attempt: 0 })).toBe("stop");
  });

  it("turns stop reasons into clear Persian sentences", () => {
    expect(agentReasonFa("NO_TESTS")).toContain("تستی");
    expect(agentReasonFa("TOO_MANY_FILES")).toContain("۱۰ فایل");
    expect(agentReasonFa("TESTS_RED")).toContain("Pull Request");
    expect(agentReasonFa("X", "متن دقیق خطا")).toBe("متن دقیق خطا");
  });
});

function deps(overrides: Partial<AgentDeps> & { tests: Array<"green" | "red" | "unknown"> }): { deps: AgentDeps; steps: AgentStep[]; writes: string[]; pulls: string[] } {
  const steps: AgentStep[] = [];
  const writes: string[] = [];
  const pulls: string[] = [];
  let testIndex = 0;
  const base: AgentDeps = {
    listFiles: async () => tree(["src/a.ts", "src/a.test.ts"]),
    readFile: async () => ({ ok: true, text: "export const a = 1;" }),
    askModel: async () => ({ ok: true, text: "===FILE: src/a.ts===\nexport const a = 2;\n===END===" }),
    writeFile: async input => { writes.push(input.path); return { ok: true, message: "COMMITTED" }; },
    runTests: async () => ({ status: overrides.tests[Math.min(testIndex++, overrides.tests.length - 1)], detail: "npm test" }),
    createPull: async input => { pulls.push(input.branch); return { ok: true, url: "https://github.com/sia/demo/pull/1" }; },
    needsApproval: () => false,
    record: async step => { steps.push({ ...step, at: new Date().toISOString() }); },
  };
  return { deps: { ...base, ...overrides }, steps, writes, pulls };
}

const pickAll = async (entries: Array<{ path: string }>) => entries.map(entry => entry.path);

describe("real model answer", () => {
  it("reads a real Workers AI answer", () => {
    // Recorded from @cf/meta/llama-3.3-70b-instruct, 2026-12-13.
    const answer = '{"choices":[{"message":{"role":"assistant","content":"===FILE: probe.txt===\\nok\\n===END==="}}]}';
    const parsed = JSON.parse(answer) as { choices: Array<{ message: { content: string } }> };
    expect(extractEdits(parsed.choices[0].message.content)).toEqual([{ path: "probe.txt", content: "ok" }]);
  });
});

describe("agent run", () => {
  it("commits and opens a PR when the tests are green", async () => {
    const run = deps({ tests: ["green"] });
    const result = await executeAgent(run.deps, { request: "bump a", branch: "feature/x", pick: pickAll });
    expect(result.status).toBe("green");
    expect(run.writes).toEqual(["src/a.ts"]);
    expect(run.pulls).toEqual(["feature/x"]);
    expect(result.prUrl).toContain("/pull/1");
    expect(run.steps.map(step => step.key)).toContain("pr");
  });

  it("writes on the branch first, retries once, and opens no PR when the tests stay red", async () => {
    const run = deps({ tests: ["red", "red"] });
    const result = await executeAgent(run.deps, { request: "bump a", branch: "feature/x", pick: pickAll });
    expect(result.status).toBe("failed");
    expect(result.reason).toBe("TESTS_RED");
    expect(run.writes).toEqual(["src/a.ts", "src/a.ts"]);
    expect(run.pulls).toEqual([]);
    expect(result.detailFa).toContain("Pull Request");
    expect(run.steps.some(step => step.key === "retry")).toBe(true);
    expect(run.steps.some(step => step.key === "stop")).toBe(true);
  });

  it("runs the tests only after the changes are written on the branch", async () => {
    const run = deps({ tests: ["green"] });
    const originalRunTests = run.deps.runTests;
    const order: string[] = [];
    const result = await executeAgent({
      ...run.deps,
      writeFile: async input => { order.push("write"); run.writes.push(input.path); return { ok: true, message: "COMMITTED" }; },
      runTests: async () => { order.push("test"); expect(run.writes).toContain("src/a.ts"); return originalRunTests(); },
    }, { request: "bump a", branch: "feature/x", pick: pickAll });
    expect(result.status).toBe("green");
    expect(order).toEqual(["write", "test"]);
  });

  it("says there are no tests before writing anything in a fresh repo", async () => {
    const run = deps({ tests: ["green"], testPlan: async () => ({ command: null, reasonFa: NO_TESTS_FA }) });
    const result = await executeAgent(run.deps, { request: "bump a", branch: "feature/x", pick: pickAll });
    expect(result.status).toBe("failed");
    expect(result.reason).toBe("NO_TESTS");
    expect(result.detailFa).toBe(NO_TESTS_FA);
    expect(run.writes).toEqual([]);
    expect(run.pulls).toEqual([]);
  });

  it("writes a test file in a fresh repo, then explains if tests still do not exist", async () => {
    const run = deps({
      tests: ["green"],
      testPlan: async () => ({ command: null, reasonFa: NO_TESTS_FA }),
      askModel: async () => ({ ok: true, text: "===FILE: package.json===\n{\"scripts\":{\"test\":\"vitest run\"}}\n===END===" }),
      runTests: async () => ({ status: "none", detail: NO_TESTS_FA }),
    });
    const result = await executeAgent(run.deps, { request: "add a test setup", branch: "feature/x", pick: pickAll });
    expect(result.reason).toBe("NO_TESTS");
    expect(result.detailFa).toBe(NO_TESTS_AFTER_WRITE_FA);
    expect(run.writes).toEqual(["package.json"]);
    expect(run.pulls).toEqual([]);
  });

  it("stops a change that needs more than 10 files without writing anything", async () => {
    const blocks = Array.from({ length: MAX_EDITS + 1 }, (_, index) => `===FILE: src/f${index}.ts===\nexport const v${index} = ${index};\n===END===`).join("\n");
    const run = deps({ tests: ["green"], askModel: async () => ({ ok: true, text: blocks }) });
    const result = await executeAgent(run.deps, { request: "change many files", branch: "feature/x", pick: pickAll });
    expect(result.status).toBe("failed");
    expect(result.reason).toBe("TOO_MANY_FILES");
    expect(result.detailFa).toContain("۱۰ فایل");
    expect(run.writes).toEqual([]);
    expect(run.pulls).toEqual([]);
  });

  it("does not retry an unknown test result and explains it", async () => {
    const run = deps({ tests: ["unknown"] });
    const result = await executeAgent(run.deps, { request: "bump a", branch: "feature/x", pick: pickAll });
    expect(result.reason).toBe("TESTS_UNKNOWN");
    expect(run.steps.some(step => step.key === "retry")).toBe(false);
    expect(run.pulls).toEqual([]);
  });

  it("commits after the retry turns green", async () => {
    const run = deps({ tests: ["red", "green"] });
    const result = await executeAgent(run.deps, { request: "bump a", branch: "feature/x", pick: pickAll });
    expect(result.status).toBe("green");
    expect(run.pulls).toHaveLength(1);
  });

  it("does nothing without tests when the model changes nothing", async () => {
    const run = deps({ tests: ["green"], askModel: async () => ({ ok: true, text: "===NOCHANGE===" }) });
    const result = await executeAgent(run.deps, { request: "nothing", branch: "feature/x", pick: pickAll });
    expect(result.status).toBe("nochange");
    expect(run.writes).toEqual([]);
  });

  it("waits for an approval card before touching .env", async () => {
    const run = deps({
      tests: ["green"],
      needsApproval: () => true,
      askModel: async () => ({ ok: true, text: "===FILE: .env===\nA=1\n===END===" }),
    });
    const result = await executeAgent(run.deps, { request: "set env", branch: "feature/x", pick: pickAll });
    expect(result.status).toBe("needs-approval");
    expect(run.writes).toEqual([]);
    expect(run.pulls).toEqual([]);
  });

  it("stops when the model is not reachable", async () => {
    const run = deps({ tests: ["green"], askModel: async () => ({ ok: false, text: "" }) });
    const result = await executeAgent(run.deps, { request: "x", branch: "feature/x", pick: pickAll });
    expect(result.reason).toBe("MODEL_UNAVAILABLE");
    expect(run.writes).toEqual([]);
  });

  it("creates a new file from a Persian request even when no existing file is read", async () => {
    const run = deps({
      tests: ["green"],
      listFiles: async () => [],
      readFile: async () => ({ ok: false, text: "" }),
      askModel: async prompt => {
        expect(prompt).toContain("docs/agent-health.txt");
        expect(prompt).toContain("No existing files matched");
        return { ok: true, text: "===FILE: docs/agent-health.txt===\nok\n===END===" };
      },
    });
    const result = await executeAgent(run.deps, {
      request: "یک فایل docs/agent-health.txt بساز",
      branch: "skteam/agent",
      pick: async () => [],
    });
    expect(result.status).toBe("green");
    expect(result.reason).not.toBe("NO_FILE_TO_READ");
    expect(run.writes).toEqual(["docs/agent-health.txt"]);
    expect(run.steps[0].status).toBe("done");
  });

  it("still reports NO_FILE_TO_READ for a non-create request with no matching files", async () => {
    const run = deps({ tests: ["green"], listFiles: async () => [] });
    const result = await executeAgent(run.deps, { request: "رفع باگ ورود", branch: "feature/x", pick: async () => [] });
    expect(result.status).toBe("failed");
    expect(result.reason).toBe("NO_FILE_TO_READ");
  });
});
