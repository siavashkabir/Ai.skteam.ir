/**
 * The real coding agent loop: the model works step by step inside the member's stored
 * workspace. It lists and reads files, writes full file content, runs terminal commands
 * (on the member's own GitHub runner), opens the live preview and sees its console and text,
 * and keeps going until it says done or the member stops it.
 * Every action is one JSON object, so a plain chat model can drive it without tool-call APIs.
 */
import type { AgentStep } from "./agent";
import { agentReasonFa } from "./agent";
import { modelFailureFa, type ModelAnswer } from "./model";
import { formatPreviewForModel, normalizeWorkspacePath, previewStepDetail, validateContent, type PreviewReport } from "./workspace";

export const MAX_AGENT_STEPS = 12;
const MAX_HISTORY_CHARS = 12_000;
const MAX_RESULT_CHARS = 3_500;

export type AgentAction =
  | { tool: "list_files" }
  | { tool: "read_file"; path: string }
  | { tool: "write_file"; path: string; content: string }
  | { tool: "run_command"; command: string }
  | { tool: "preview"; path?: string }
  | { tool: "done"; summary: string };

const TOOLS = new Set(["list_files", "read_file", "write_file", "run_command", "preview", "done"]);

/** Reads exactly one JSON object from the model answer. Code fences around it are fine. */
export function parseAgentAction(answer: string): { ok: true; action: AgentAction } | { ok: false; code: "INVALID_MODEL_OUTPUT"; detailFa: string } {
  const raw = String(answer ?? "");
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  const bad = (detail: string) => ({ ok: false as const, code: "INVALID_MODEL_OUTPUT" as const, detailFa: detail });
  if (start < 0 || end <= start) {
    return bad("مدل کدنویسی به‌جای دستور، یک JSON درست نفرستاد. پاسخ باید فقط یک شیء JSON باشد؛ مثلاً {\"tool\":\"list_files\"}.");
  }
  let parsed: Record<string, unknown>;
  try {
    const value = JSON.parse(raw.slice(start, end + 1)) as unknown;
    if (!value || typeof value !== "object" || Array.isArray(value)) return bad("پاسخ مدل کدنویسی باید یک شیء JSON باشد.");
    parsed = value as Record<string, unknown>;
  } catch {
    return bad("JSON پاسخ مدل کدنویسی خوانده نشد. پاسخ باید یک شیء JSON معتبر باشد.");
  }
  const tool = typeof parsed.tool === "string" ? parsed.tool.trim() : "";
  if (!TOOLS.has(tool)) return bad(`ابزار «${tool || "نامشخص"}» شناخته نشد. ابزارهای مجاز: list_files، read_file، write_file، run_command، preview، done.`);
  if (tool === "list_files") return { ok: true, action: { tool: "list_files" } };
  if (tool === "read_file") {
    const path = normalizeWorkspacePath(parsed.path);
    if (!path) return bad("مسیر فایل برای خواندن معتبر نیست؛ مسیر نسبی مثل src/app.ts بده.");
    return { ok: true, action: { tool: "read_file", path } };
  }
  if (tool === "write_file") {
    const path = normalizeWorkspacePath(parsed.path);
    if (!path) return bad("مسیر فایل برای نوشتن معتبر نیست؛ مسیر نسبی مثل src/app.ts بده.");
    const checked = validateContent(parsed.content);
    if (!checked.ok) return bad(checked.detailFa);
    return { ok: true, action: { tool: "write_file", path, content: checked.content } };
  }
  if (tool === "run_command") {
    const command = typeof parsed.command === "string" ? parsed.command.trim().slice(0, 500) : "";
    if (!command) return bad("برای run_command دستور ترمینال را در command بنویس.");
    return { ok: true, action: { tool: "run_command", command } };
  }
  if (tool === "preview") {
    const entry = parsed.path === undefined || parsed.path === null || parsed.path === "" ? undefined : normalizeWorkspacePath(parsed.path);
    if (parsed.path && !entry) return bad("مسیر پیش‌نمایش معتبر نیست.");
    return { ok: true, action: entry ? { tool: "preview", path: entry } : { tool: "preview" } };
  }
  const summary = typeof parsed.summary === "string" ? parsed.summary.trim().slice(0, 1_000) : "";
  return { ok: true, action: { tool: "done", summary } };
}

export const AGENT_TOOL_GUIDE = [
  "You are a coding agent working inside the member's own stored workspace. You do the work yourself, step by step, until it is finished.",
  "Reply with ONE JSON object and nothing else. No markdown, no prose outside the JSON.",
  "Tools:",
  '{"tool":"list_files"}',
  '{"tool":"read_file","path":"src/app.ts"}',
  '{"tool":"write_file","path":"src/app.ts","content":"...full new file content..."}',
  '{"tool":"run_command","command":"npm test"}',
  '{"tool":"preview","path":"index.html"}',
  '{"tool":"done","summary":"short Persian summary of what you did"}',
  "Rules:",
  "- Read a file before changing it. write_file replaces the WHOLE file, so send complete content.",
  "- Work until the request is really done, then call done with a short Persian summary.",
  "- Run a test command when the project has tests. If no terminal is available, say so in the summary.",
  "- Live preview is a must when the workspace has an HTML page: after your last change call preview, read the console errors and visible text, and fix them before done.",
  "- Never claim something works or is fixed before the preview opened with a clean console. If preview is not opened, say plainly it is not verified.",
].join("\n");

/** The prompt for one loop turn: the goal, the current files, the work so far and the rules. */
export function buildStepPrompt(input: {
  request: string; files: Array<{ path: string; size: number | null }>; history: string[]; step: number;
}): string {
  let history = input.history.slice(-10).map(item => item.slice(0, MAX_RESULT_CHARS));
  while (history.join("\n").length > MAX_HISTORY_CHARS && history.length > 1) history = history.slice(1);
  const fileList = input.files.slice(0, 200).map(file => `- ${file.path}${file.size !== null ? ` (${file.size} bytes)` : ""}`).join("\n") || "(empty workspace)";
  return [
    AGENT_TOOL_GUIDE,
    "",
    `Request: ${input.request}`,
    "",
    `Step: ${input.step}/${MAX_AGENT_STEPS}`,
    "",
    "Workspace files:",
    fileList,
    "",
    "Work so far (oldest first):",
    history.length > 0 ? history.join("\n\n") : "(no action yet)",
    "",
    "What is your next single JSON action?",
  ].join("\n");
}

export type AgentLoopDeps = {
  listFiles: () => Promise<Array<{ path: string; size: number | null }>>;
  readFile: (path: string) => Promise<{ ok: boolean; content: string; message?: string }>;
  writeFile: (path: string, content: string) => Promise<{ ok: boolean; version?: number; message?: string }>;
  runCommand: (command: string) => Promise<{ ok: boolean; output: string }>;
  /** Opens the preview in the member's panel and waits for what it saw. */
  preview: (path?: string) => Promise<{ report: PreviewReport; entry?: string }>;
  askModel: (prompt: string) => Promise<ModelAnswer>;
  record: (step: Omit<AgentStep, "at">) => Promise<void>;
  isCancelled: () => Promise<boolean>;
};

export type AgentLoopResult = {
  status: "green" | "failed" | "cancelled";
  reason: string;
  summary: string;
  detailFa: string;
  model?: string;
  steps: number;
};

const clip = (value: string, max: number) => (value.length > max ? `${value.slice(0, max)}…` : value);

export async function runCodingAgent(deps: AgentLoopDeps, input: { request: string }): Promise<AgentLoopResult> {
  const history: string[] = [];
  let model: string | undefined;
  let steps = 0;
  // The preview result of the latest preview call; a new write makes it stale.
  let lastPreview: { report: PreviewReport; entry?: string } | null = null;

  const cancelled = async (): Promise<AgentLoopResult | null> => {
    if (!(await deps.isCancelled())) return null;
    await deps.record({ key: "stop", title: "توقف", detail: agentReasonFa("CANCELLED"), status: "done" });
    return { status: "cancelled", reason: "CANCELLED", summary: "", detailFa: agentReasonFa("CANCELLED"), model, steps };
  };

  for (let step = 1; step <= MAX_AGENT_STEPS; step += 1) {
    const stop = await cancelled();
    if (stop) return stop;

    let files: Array<{ path: string; size: number | null }> = [];
    try { files = await deps.listFiles(); } catch { files = []; }
    const answer = await deps.askModel(buildStepPrompt({ request: input.request, files, history, step }));
    if (answer.model) model = answer.model;
    if (!answer.ok) {
      const detailFa = answer.detailFa || modelFailureFa(answer.reason, answer.model ?? model);
      await deps.record({ key: "propose", title: "پاسخ مدل کد‌نویسی", detail: detailFa, status: "failed" });
      return { status: "failed", reason: answer.reason || "MODEL_UNAVAILABLE", summary: "", detailFa, model, steps };
    }
    const parsed = parseAgentAction(answer.text);
    if (!parsed.ok) {
      await deps.record({ key: "propose", title: "پاسخ نامعتبر مدل", detail: parsed.detailFa, status: "failed" });
      return { status: "failed", reason: parsed.code, summary: "", detailFa: parsed.detailFa, model, steps };
    }
    const action = parsed.action;

    if (action.tool === "list_files") {
      const list = files.map(file => file.path);
      history.push(`TOOL list_files -> ${list.length} files:\n${clip(list.join("\n") || "(empty)", MAX_RESULT_CHARS)}`);
      await deps.record({ key: "read", title: "دیدن فایل‌ها", detail: `${list.length} فایل در ورک‌اسپیس است.`, status: "done" });
      steps += 1;
      continue;
    }

    if (action.tool === "read_file") {
      const read = await deps.readFile(action.path);
      if (!read.ok) {
        const detail = `فایل ${action.path} خوانده نشد: ${read.message || "فایل در ورک‌اسپیس نیست."}`;
        history.push(`TOOL read_file ${action.path} -> ERROR: ${detail}`);
        await deps.record({ key: "read", title: `خواندن ${action.path}`, detail, status: "failed" });
      } else {
        history.push(`TOOL read_file ${action.path} ->\n${clip(read.content, MAX_RESULT_CHARS)}`);
        await deps.record({
          key: "read", title: `خواندن ${action.path}`,
          detail: `${read.content.length} کاراکتر خوانده شد.`, status: "done",
        });
      }
      steps += 1;
      continue;
    }

    if (action.tool === "write_file") {
      const stopBefore = await cancelled();
      if (stopBefore) return stopBefore;
      const write = await deps.writeFile(action.path, action.content);
      if (!write.ok) {
        const detail = `نوشتن ${action.path} انجام نشد: ${write.message || "خطای ذخیره"}`;
        history.push(`TOOL write_file ${action.path} -> ERROR: ${detail}`);
        await deps.record({ key: "edit", title: `نوشتن ${action.path}`, detail, status: "failed" });
        steps += 1;
        continue;
      }
      lastPreview = null;
      history.push(`TOOL write_file ${action.path} -> saved (${action.content.length} chars${write.version ? `, version ${write.version}` : ""}).`);
      await deps.record({
        key: "edit", title: `نوشتن ${action.path}`,
        detail: `${action.content.length} کاراکتر ذخیره شد${write.version ? ` · نسخهٔ ${write.version}` : ""}.`, status: "done",
      });
      steps += 1;
      continue;
    }

    if (action.tool === "run_command") {
      const stopBefore = await cancelled();
      if (stopBefore) return stopBefore;
      const ran = await deps.runCommand(action.command);
      const output = clip(ran.output || "(no output)", MAX_RESULT_CHARS);
      history.push(`TOOL run_command ${action.command} -> ${ran.ok ? "exit 0" : "failed"}:\n${output}`);
      await deps.record({
        key: "command", title: `اجرای دستور: ${action.command}`, detail: output,
        status: ran.ok ? "done" : "failed", command: action.command,
      });
      steps += 1;
      continue;
    }

    if (action.tool === "preview") {
      const stopBefore = await cancelled();
      if (stopBefore) return stopBefore;
      const opened = await deps.preview(action.path);
      lastPreview = opened;
      const report = opened.report;
      const clean = report.opened && report.consoleErrors.length === 0;
      history.push(`TOOL preview ->\n${formatPreviewForModel(report, opened.entry)}`);
      await deps.record({
        key: "preview", title: `باز کردن پیش‌نمایش${opened.entry ? ` ${opened.entry}` : ""}`,
        detail: previewStepDetail(report, opened.entry), status: clean ? "done" : "failed",
      });
      steps += 1;
      continue;
    }

    // done
    if (lastPreview && (!lastPreview.report.opened || lastPreview.report.consoleErrors.length > 0)) {
      const why = !lastPreview.report.opened
        ? "پیش‌نمایش باز نشد"
        : `پیش‌نمایش ${lastPreview.report.consoleErrors.length} خطای کنسول دارد`;
      const detail = `${why}؛ پایان کار پذیرفته نشد. اول خطا را درست کن و دوباره preview بگیر.`;
      history.push(`TOOL done -> REJECTED: ${detail}`);
      await deps.record({ key: "propose", title: "پایان پذیرفته نشد", detail, status: "failed" });
      steps += 1;
      continue;
    }
    const stopBefore = await cancelled();
    if (stopBefore) return stopBefore;
    const summary = action.summary || "کار تمام شد.";
    await deps.record({ key: "done", title: "پایان کار", detail: summary, status: "done" });
    return { status: "green", reason: "DONE", summary, detailFa: summary, model, steps: steps + 1 };
  }

  const detailFa = agentReasonFa("MAX_STEPS");
  await deps.record({ key: "stop", title: "توقف", detail: detailFa, status: "failed" });
  return { status: "failed", reason: "MAX_STEPS", summary: "", detailFa, model, steps };
}
