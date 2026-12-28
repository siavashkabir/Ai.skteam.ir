/**
 * The coding agent: read a few files, ask the model for a full-file rewrite, show the diff,
 * run the tests through GitHub Actions, and commit only on green. One retry on red, then stop.
 */
import type { LoadedFile } from "./filePick";
import { isCreateFileRequest } from "./filePick";
import { UI_DESIGN_GUIDE } from "../lib/prompts";

export type AgentStep = {
  key: "read" | "propose" | "diff" | "test" | "retry" | "commit" | "pr" | "stop" | "approval";
  title: string;
  detail: string;
  status: "done" | "failed" | "waiting";
  at: string;
};

export type ProposedEdit = { path: string; content: string };

export function buildAgentPrompt(request: string, files: LoadedFile[]): string {
  const context = files.map(file => `--- FILE: ${file.path}\n${file.text}\n--- END ${file.path}`).join("\n\n");
  return [
    "You are a careful coding agent. Change only the files you need.",
    ...(files.length === 0
      ? ["No existing files matched. Create the requested file(s) from scratch and use the exact path from the Request."]
      : []),
    "Answer with one block per file, exactly in this form:",
    "===FILE: path/to/file===",
    "...full new file content...",
    "===END===",
    "If nothing must change, answer: ===NOCHANGE===",
    "",
    "Live preview is a must. Open the page in a browser, look at it, and read the console.",
    "Never write that something works or is fixed before you saw the page and the console was clean.",
    "If the page or the console cannot be checked, say so plainly: it is not verified.",
    "Put a console error in your answer word by word; do not hide it.",
    "",
    UI_DESIGN_GUIDE,
    "",
    `Request: ${request}`,
    "",
    context,
  ].join("\n");
}

/** Reads the model answer and returns full-file edits. */
export function extractEdits(answer: string): ProposedEdit[] {
  const edits: ProposedEdit[] = [];
  const pattern = /===FILE:\s*(.+?)===\r?\n([\s\S]*?)\r?\n?===END===/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(answer)) !== null) {
    const path = match[1].trim();
    if (!path || path.includes("..")) continue;
    edits.push({ path, content: match[2] });
  }
  return edits;
}

/** A short line diff for the screen: - removed, + added, space kept. */
export function diffLines(before: string, after: string): Array<{ sign: "-" | "+" | " "; text: string }> {
  const oldLines = before.split("\n");
  const newLines = after.split("\n");
  const lines: Array<{ sign: "-" | "+" | " "; text: string }> = [];
  let start = 0;
  while (start < oldLines.length && start < newLines.length && oldLines[start] === newLines[start]) start += 1;
  let endOld = oldLines.length - 1;
  let endNew = newLines.length - 1;
  while (endOld >= start && endNew >= start && oldLines[endOld] === newLines[endNew]) { endOld -= 1; endNew -= 1; }
  for (let i = start; i <= endOld; i += 1) lines.push({ sign: "-", text: oldLines[i] });
  for (let i = start; i <= endNew; i += 1) lines.push({ sign: "+", text: newLines[i] });
  return lines.slice(0, 400);
}

/** Green means commit, red means one retry, then stop and say why. */
export function agentDecision(input: { testStatus: "green" | "red" | "unknown"; attempt: number }): "commit" | "retry" | "stop" {
  if (input.testStatus === "green") return "commit";
  if (input.testStatus === "red" && input.attempt === 0) return "retry";
  return "stop";
}

export type AgentDeps = {
  listFiles: () => Promise<Array<{ path: string; type: "blob" | "tree"; size: number | null }>>;
  readFile: (path: string) => Promise<{ ok: boolean; text: string }>;
  askModel: (prompt: string) => Promise<{ ok: boolean; text: string }>;
  writeFile: (input: { path: string; content: string; message: string }) => Promise<{ ok: boolean; message: string }>;
  runTests: () => Promise<{ status: "green" | "red" | "unknown"; detail: string }>;
  createPull: (input: { branch: string; title: string; body: string }) => Promise<{ ok: boolean; url: string }>;
  needsApproval: (path: string) => boolean;
  record: (step: Omit<AgentStep, "at">) => Promise<void>;
};

/** Runs the steps in order and records each one. The route only persists the steps. */
export async function executeAgent(
  deps: AgentDeps,
  input: { request: string; branch: string; pick: (entries: Array<{ path: string; type: "blob" | "tree"; size: number | null }>) => Promise<string[]> },
): Promise<{ status: "green" | "failed" | "needs-approval" | "nochange"; prUrl: string; reason: string; edits: Array<{ path: string; diff: ReturnType<typeof diffLines> }> }> {
  const entries = await deps.listFiles();
  const paths = await input.pick(entries);
  const files: LoadedFile[] = [];
  for (const path of paths) {
    const read = await deps.readFile(path);
    if (read.ok) files.push({ path, text: read.text });
  }
  const createsNewFile = files.length === 0 && isCreateFileRequest(input.request);
  await deps.record({
    key: "read",
    title: createsNewFile ? "ساخت فایل جدید" : "خواندن فایل‌ها",
    detail: createsNewFile ? "فایل موجودی برای خواندن نبود؛ فایل جدید از صفر ساخته می‌شود." : `${files.length} فایل خوانده شد.`,
    status: files.length || createsNewFile ? "done" : "failed",
  });
  if (files.length === 0 && !createsNewFile) return { status: "failed", prUrl: "", reason: "NO_FILE_TO_READ", edits: [] };

  const answer = await deps.askModel(buildAgentPrompt(input.request, files));
  if (!answer.ok) {
    await deps.record({ key: "propose", title: "پیشنهاد مدل", detail: "مدل پاسخ نداد.", status: "failed" });
    return { status: "failed", prUrl: "", reason: "MODEL_UNAVAILABLE", edits: [] };
  }
  let edits = extractEdits(answer.text);
  if (edits.length === 0) {
    await deps.record({ key: "propose", title: "پیشنهاد مدل", detail: "تغییری لازم نبود.", status: "done" });
    return { status: "nochange", prUrl: "", reason: "NO_CHANGE", edits: [] };
  }

  const rendered = edits.map(edit => ({ path: edit.path, diff: diffLines(files.find(file => file.path === edit.path)?.text ?? "", edit.content) }));
  await deps.record({ key: "diff", title: "نمایش diff", detail: `${edits.length} فایل پیشنهاد شد.`, status: "done" });

  if (edits.some(edit => deps.needsApproval(edit.path))) {
    await deps.record({ key: "approval", title: "کارت تأیید", detail: "این تغییر به تأیید نیاز دارد.", status: "waiting" });
    return { status: "needs-approval", prUrl: "", reason: "NEED_APPROVAL", edits: rendered };
  }

  let attempt = 0;
  let tests = await deps.runTests();
  await deps.record({ key: "test", title: "اجرای تست", detail: tests.detail, status: tests.status === "green" ? "done" : "failed" });
  let decision = agentDecision({ testStatus: tests.status === "green" ? "green" : tests.status === "red" ? "red" : "unknown", attempt });

  if (decision === "retry") {
    attempt = 1;
    await deps.record({ key: "retry", title: "تلاش دوباره", detail: "تست قرمز بود؛ یک بار دیگر با همان فایل‌ها.", status: "done" });
    const again = await deps.askModel(buildAgentPrompt(`${input.request}\n\nThe tests failed:\n${tests.detail}\nFix it.`, files));
    const second = again.ok ? extractEdits(again.text) : [];
    if (second.length > 0) { edits = second; rendered.length = 0; rendered.push(...edits.map(edit => ({ path: edit.path, diff: diffLines(files.find(file => file.path === edit.path)?.text ?? "", edit.content) }))); }
    tests = await deps.runTests();
    await deps.record({ key: "test", title: "اجرای تست دوباره", detail: tests.detail, status: tests.status === "green" ? "done" : "failed" });
    decision = agentDecision({ testStatus: tests.status === "green" ? "green" : tests.status === "red" ? "red" : "unknown", attempt });
  }

  if (decision !== "commit") {
    await deps.record({ key: "stop", title: "توقف", detail: "تست سبز نشد؛ تغییرها کامیت نشدند.", status: "failed" });
    return { status: "failed", prUrl: "", reason: "TESTS_RED", edits: rendered };
  }

  for (const edit of edits) {
    const write = await deps.writeFile({ path: edit.path, content: edit.content, message: `AI.Skteam: ${input.request.slice(0, 60)}` });
    if (!write.ok) {
      await deps.record({ key: "stop", title: "توقف", detail: write.message, status: "failed" });
      return { status: "failed", prUrl: "", reason: write.message || "COMMIT_FAILED", edits: rendered };
    }
  }
  await deps.record({ key: "commit", title: "کامیت", detail: `${edits.length} فایل روی ${input.branch} کامیت شد.`, status: "done" });

  const pull = await deps.createPull({ branch: input.branch, title: input.request.slice(0, 70), body: "ساختهٔ عامل کدنویسی Ai.Skteam. تست سبز بود." });
  await deps.record({ key: "pr", title: "ساخت PR", detail: pull.url || pull.ok ? "PR ساخته شد." : "PR ساخته نشد.", status: pull.ok ? "done" : "failed" });
  return { status: "green", prUrl: pull.url, reason: "GREEN", edits: rendered };
}
