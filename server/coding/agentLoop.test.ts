import { describe, expect, it } from "vitest";
import { parseAgentAction, runCodingAgent, MAX_AGENT_STEPS, type AgentLoopDeps } from "./agentLoop";
import type { AgentStep } from "./agent";
import type { ModelAnswer } from "./model";
import type { PreviewReport } from "./workspace";

type Harness = {
  deps: AgentLoopDeps;
  files: Map<string, string>;
  steps: AgentStep[];
  prompts: string[];
  writes: string[];
  commands: string[];
  cancel: () => void;
  previews: PreviewReport[];
};

function harness(answers: Array<Partial<ModelAnswer>>, options: { preview?: PreviewReport[]; writeOk?: boolean } = {}): Harness {
  const files = new Map<string, string>([["index.html", "<html><body><p>hi</p></body></html>"]]);
  const steps: AgentStep[] = [];
  const prompts: string[] = [];
  const writes: string[] = [];
  const commands: string[] = [];
  const previews = [...(options.preview ?? [])];
  let cancelled = false;
  let index = 0;
  const deps: AgentLoopDeps = {
    listFiles: async () => [...files.entries()].map(([path, content]) => ({ path, size: content.length })),
    readFile: async path => files.has(path)
      ? { ok: true, content: files.get(path)! }
      : { ok: false, content: "", message: "فایل در ورک‌اسپیس نیست." },
    writeFile: async (path, content) => {
      if (options.writeOk === false) return { ok: false, message: "ذخیره نشد" };
      files.set(path, content);
      writes.push(path);
      return { ok: true, version: writes.length };
    },
    runCommand: async command => {
      commands.push(command);
      return { ok: command.includes("test"), output: command.includes("test") ? "2 passed" : "command not found" };
    },
    preview: async () => {
      const report = previews.shift() ?? { opened: true, consoleErrors: [] };
      return { report, entry: "index.html" };
    },
    askModel: async prompt => {
      prompts.push(prompt);
      const next = answers[Math.min(index, answers.length - 1)];
      index += 1;
      return {
        ok: next.ok !== false, text: next.text ?? "", via: next.via ?? "coding", reason: next.reason ?? "MODEL_OK",
        model: next.model ?? "coding-model", detailFa: next.detailFa,
      };
    },
    record: async step => { steps.push({ ...step, at: "2027-01-01T10:00:00.000Z" }); },
    isCancelled: async () => cancelled,
  };
  return { deps, files, steps, prompts, writes, commands, previews, cancel: () => { cancelled = true; } };
}

const json = (value: unknown) => JSON.stringify(value);

describe("agent action parsing", () => {
  it("reads one JSON object with or without a code fence", () => {
    expect(parseAgentAction('```json\n{"tool":"list_files"}\n```')).toEqual({ ok: true, action: { tool: "list_files" } });
    expect(parseAgentAction('{"tool":"read_file","path":"src/a.ts"}')).toEqual({ ok: true, action: { tool: "read_file", path: "src/a.ts" } });
    expect(parseAgentAction('{"tool":"write_file","path":"./a.ts","content":"x"}')).toEqual({ ok: true, action: { tool: "write_file", path: "a.ts", content: "x" } });
    expect(parseAgentAction('{"tool":"done","summary":"انجام شد"}')).toEqual({ ok: true, action: { tool: "done", summary: "انجام شد" } });
  });

  it("refuses bad JSON, unknown tools and unsafe paths with a clear reason", () => {
    for (const bad of ["", "I will fix it", "{not json}", '{"tool":"rm_rf"}', '{"tool":"write_file","path":"../x","content":"a"}', '{"tool":"run_command","command":""}']) {
      const parsed = parseAgentAction(bad);
      expect(parsed.ok).toBe(false);
      if (!parsed.ok) expect(parsed.detailFa.length).toBeGreaterThan(10);
    }
  });
});

describe("agent loop", () => {
  it("reads, writes, runs a command, opens preview, fixes a console error and finishes", async () => {
    const run = harness([
      { text: json({ tool: "list_files" }) },
      { text: json({ tool: "read_file", path: "index.html" }) },
      { text: json({ tool: "write_file", path: "index.html", content: "<html><body><script>console.error('boom')</script></body></html>" }) },
      { text: json({ tool: "run_command", command: "npm test" }) },
      { text: json({ tool: "preview", path: "index.html" }) },
      { text: json({ tool: "done", summary: "تمام شد" }) },
      { text: json({ tool: "write_file", path: "index.html", content: "<html><body><p>clean</p></body></html>" }) },
      { text: json({ tool: "preview", path: "index.html" }) },
      { text: json({ tool: "done", summary: "درست شد و پیش‌نمایش تمیز است" }) },
    ], {
      preview: [
        { opened: true, consoleErrors: ["boom"], title: "Demo", text: "hi" },
        { opened: true, consoleErrors: [], title: "Demo", text: "clean" },
      ],
    });
    const result = await runCodingAgent(run.deps, { request: "صفحه را درست کن" });
    expect(result.status).toBe("green");
    expect(result.reason).toBe("DONE");
    expect(result.summary).toBe("درست شد و پیش‌نمایش تمیز است");
    expect(result.model).toBe("coding-model");
    expect(run.writes).toEqual(["index.html", "index.html"]);
    expect(run.commands).toEqual(["npm test"]);
    // The done right after a preview with a console error was rejected, not accepted.
    expect(run.steps.some(step => step.title === "پایان پذیرفته نشد" && step.status === "failed")).toBe(true);
    expect(run.steps.some(step => step.key === "command" && step.command === "npm test" && step.detail.includes("2 passed"))).toBe(true);
    expect(run.steps.some(step => step.key === "preview" && step.detail.includes("boom"))).toBe(true);
    expect(run.steps.some(step => step.key === "done" && step.status === "done")).toBe(true);
    // The model really saw the console error in its next prompt.
    expect(run.prompts.some(prompt => prompt.includes("PREVIEW RESULT") && prompt.includes("boom"))).toBe(true);
    // The top prompt lists the real workspace files.
    expect(run.prompts[0]).toContain("index.html");
    expect(run.prompts[0]).toContain("صفحه را درست کن");
  });

  it("passes terminal output back to the model and records a failed command", async () => {
    const run = harness([
      { text: json({ tool: "run_command", command: "npm test" }) },
      { text: json({ tool: "run_command", command: "unknown-cmd" }) },
      { text: json({ tool: "done", summary: "پایان" }) },
    ]);
    const result = await runCodingAgent(run.deps, { request: "تست" });
    expect(result.status).toBe("green");
    expect(run.steps.find(step => step.command === "unknown-cmd")?.status).toBe("failed");
    expect(run.prompts[1]).toContain("2 passed");
    expect(run.prompts[2]).toContain("command not found");
  });

  it("stops before the next step when the member presses stop", async () => {
    const run = harness([
      { text: json({ tool: "write_file", path: "a.ts", content: "one" }) },
      { text: json({ tool: "write_file", path: "b.ts", content: "two" }) },
    ]);
    const originalWrite = run.deps.writeFile;
    run.deps.writeFile = async (path, content) => {
      const result = await originalWrite(path, content);
      // The member presses stop right after the first file is saved.
      run.cancel();
      return result;
    };
    const result = await runCodingAgent(run.deps, { request: "کار" });
    expect(result.status).toBe("cancelled");
    expect(result.reason).toBe("CANCELLED");
    // The first write happened, then the loop checked the stop flag before any second write.
    expect(run.writes).toEqual(["a.ts"]);
    expect(run.steps.some(step => step.key === "stop" && step.status === "done")).toBe(true);
    expect(run.steps.some(step => step.key === "edit" && step.title.includes("b.ts"))).toBe(false);
  });

  it("never writes after a stop that arrives before the first step", async () => {
    const run = harness([{ text: json({ tool: "write_file", path: "a.ts", content: "x" }) }]);
    run.cancel();
    const result = await runCodingAgent(run.deps, { request: "کار" });
    expect(result.status).toBe("cancelled");
    expect(run.writes).toEqual([]);
    expect(run.prompts).toEqual([]);
  });

  it("gives a clear Persian message when the coding model does not answer", async () => {
    const run = harness([{ ok: false, reason: "AI_NOT_CONFIGURED", detailFa: "هیچ مدل کدنویسی در پنل آماده نیست." }]);
    const result = await runCodingAgent(run.deps, { request: "کار" });
    expect(result.status).toBe("failed");
    expect(result.reason).toBe("AI_NOT_CONFIGURED");
    expect(result.detailFa).toContain("هیچ مدل کدنویسی");
    expect(run.writes).toEqual([]);
    expect(run.steps.at(-1)).toMatchObject({ key: "propose", status: "failed" });
  });

  it("fails clearly when the model sends text instead of JSON", async () => {
    const run = harness([{ text: "I fixed it!" }]);
    const result = await runCodingAgent(run.deps, { request: "کار" });
    expect(result.status).toBe("failed");
    expect(result.reason).toBe("INVALID_MODEL_OUTPUT");
    expect(result.detailFa).toContain("JSON");
    expect(run.writes).toEqual([]);
  });

  it("tells the model when a write failed and continues", async () => {
    const run = harness([
      { text: json({ tool: "write_file", path: "a.ts", content: "x" }) },
      { text: json({ tool: "done", summary: "نشد" }) },
    ], { writeOk: false });
    const result = await runCodingAgent(run.deps, { request: "کار" });
    expect(result.status).toBe("green");
    expect(run.steps.some(step => step.key === "edit" && step.status === "failed" && step.detail.includes("ذخیره نشد"))).toBe(true);
    expect(run.prompts[1]).toContain("ERROR");
  });

  it("stops at the step cap instead of looping forever", async () => {
    const run = harness([{ text: json({ tool: "list_files" }) }]);
    const result = await runCodingAgent(run.deps, { request: "کار" });
    expect(result.status).toBe("failed");
    expect(result.reason).toBe("MAX_STEPS");
    expect(result.detailFa).toContain("سقف مراحل");
    expect(run.prompts.length).toBe(MAX_AGENT_STEPS);
    expect(run.steps.at(-1)).toMatchObject({ key: "stop", status: "failed" });
  });

  it("does not accept done while the preview did not open", async () => {
    const run = harness([
      { text: json({ tool: "preview" }) },
      { text: json({ tool: "done", summary: "درست شد" }) },
    ], { preview: [{ opened: false, consoleErrors: [], timedOut: true, reasonFa: "پیش‌نمایش باز نشد" }] });
    // Only two answers exist; after the rejected done the loop keeps asking the last one.
    const result = await runCodingAgent(run.deps, { request: "کار" });
    expect(result.status).toBe("failed");
    expect(result.reason).toBe("MAX_STEPS");
    expect(run.steps.some(step => step.title === "پایان پذیرفته نشد")).toBe(true);
    expect(run.steps.some(step => step.key === "done")).toBe(false);
  });
});
