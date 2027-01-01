/**
 * The coding agent: read a few files, ask the model for a full-file rewrite, show the diff,
 * write the changes on the working branch, run the real test command through GitHub Actions,
 * and open a PR only on green. One retry on red, then stop with a clear Persian message.
 */
import type { LoadedFile } from "./filePick";
import { isCreateFileRequest, MAX_FILES } from "./filePick";
import { isTestRelatedPath, NO_TESTS_AFTER_WRITE_FA, NO_TESTS_FA, TEST_TIMEOUT_FA } from "./testPlan";
import { UI_DESIGN_GUIDE } from "../lib/prompts";

export const MAX_EDITS = MAX_FILES;
export const TOO_MANY_FILES_FA = `این درخواست به تغییر بیش از ۱۰ فایل نیاز دارد. سقف تغییر هر اجرا ۱۰ فایل است؛ درخواست را به بخش‌های کوچک‌تر تقسیم کن. هیچ فایلی تغییر نکرد.`;
export const TESTS_RED_FA = "تست‌ها سبز نشدند؛ تغییرها فقط روی شاخهٔ کاری ذخیره شدند و Pull Request ساخته نشد. خروجی تست را ببین و دوباره تلاش کن.";

export type AgentStep = {
  key: "read" | "propose" | "diff" | "test" | "retry" | "commit" | "pr" | "stop" | "approval"
    | "command" | "edit" | "preview" | "done" | "think";
  title: string;
  detail: string;
  status: "done" | "failed" | "waiting";
  at: string;
  /** The exact command line for a terminal step, so the chat can show it apart from the output. */
  command?: string;
};

export type ProposedEdit = { path: string; content: string };

export function buildAgentPrompt(request: string, files: LoadedFile[]): string {
  const context = files.map(file => `--- FILE: ${file.path}\n${file.text}\n--- END ${file.path}`).join("\n\n");
  return [
    "You are a careful coding agent. Change only the files you need.",
    ...(files.length === 0
      ? ["No existing files matched. Create the requested file(s) from scratch and use the exact path from the Request."]
      : []),
    `Change at most ${MAX_EDITS} files in one run.`,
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

/** One edit per path; if the model sent a path twice, the last full content wins. */
export function dedupeEdits(edits: ProposedEdit[]): ProposedEdit[] {
  const byPath = new Map<string, string>();
  for (const edit of edits) byPath.set(edit.path, edit.content);
  return [...byPath.entries()].map(([path, content]) => ({ path, content }));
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

/** Green means commit/PR, red means one retry, none/unknown stops with a clear reason. */
export function agentDecision(input: { testStatus: "green" | "red" | "unknown" | "none"; attempt: number }): "commit" | "retry" | "stop" {
  if (input.testStatus === "green") return "commit";
  if (input.testStatus === "red" && input.attempt === 0) return "retry";
  return "stop";
}

/** A clear Persian sentence for every stop reason, so the panel never shows a bare code. */
export function agentReasonFa(reason: string, detailFa?: string | null): string {
  if (detailFa && detailFa.trim()) return detailFa.trim();
  switch (reason) {
    case "NO_TESTS": return NO_TESTS_AFTER_WRITE_FA;
    case "TOO_MANY_FILES": return TOO_MANY_FILES_FA;
    case "TESTS_RED": return TESTS_RED_FA;
    case "TESTS_UNKNOWN": return TEST_TIMEOUT_FA;
    case "NO_FILE_TO_READ": return "فایلی برای خواندن پیدا نشد. مسیر فایل یا نام بخش را روشن‌تر بنویس.";
    case "MODEL_UNAVAILABLE": return "مدل کدنویسی پاسخ نداد؛ کمی بعد دوباره تلاش کن.";
    case "NEED_APPROVAL": return "این تغییر به کارت تأیید نیاز دارد.";
    case "NO_CHANGE": return "مدل تغییری لازم ندانست.";
    case "MAIN_LOCKED": return "عامل روی main کار نمی‌کند؛ شاخهٔ کاری بده.";
    case "COMMIT_FAILED": return "ذخیرهٔ تغییر روی شاخه انجام نشد.";
    case "GREEN": return "تست سبز شد؛ کامیت و Pull Request انجام شد.";
    case "DONE": return "کار تمام شد.";
    case "CANCELLED": return "کار به درخواست تو متوقف شد.";
    case "MAX_STEPS": return "عامل به سقف مراحل رسید و کار هنوز تمام نشده است. درخواست را کوچک‌تر کن یا دوباره تلاش کن.";
    case "INVALID_MODEL_OUTPUT": return "پاسخ مدل کدنویسی قالب درست نداشت؛ کاری انجام نشد. کمی بعد دوباره تلاش کن.";
    case "PREVIEW_ERRORS": return "پیش‌نمایش خطای کنسول دارد یا درست باز نشده است؛ تا درست شدن کامل نشد.";
    default: return reason ? `عامل متوقف شد (${reason}).` : "عامل متوقف شد.";
  }
}

export type AgentDeps = {
  listFiles: () => Promise<Array<{ path: string; type: "blob" | "tree"; size: number | null }>>;
  readFile: (path: string) => Promise<{ ok: boolean; text: string }>;
  askModel: (prompt: string) => Promise<{ ok: boolean; text: string }>;
  writeFile: (input: { path: string; content: string; message: string }) => Promise<{ ok: boolean; message: string }>;
  runTests: () => Promise<{ status: "green" | "red" | "unknown" | "none"; detail: string }>;
  /** The real test command found in the repo, checked before any file is written. */
  testPlan?: () => Promise<{ command: string | null; reasonFa?: string | null }>;
  createPull: (input: { branch: string; title: string; body: string }) => Promise<{ ok: boolean; url: string }>;
  needsApproval: (path: string) => boolean;
  record: (step: Omit<AgentStep, "at">) => Promise<void>;
};

/** Runs the steps in order and records each one. The route only persists the steps. */
export async function executeAgent(
  deps: AgentDeps,
  input: { request: string; branch: string; pick: (entries: Array<{ path: string; type: "blob" | "tree"; size: number | null }>) => Promise<string[]> },
): Promise<{
  status: "green" | "failed" | "needs-approval" | "nochange";
  prUrl: string;
  reason: string;
  detailFa: string;
  edits: Array<{ path: string; diff: ReturnType<typeof diffLines> }>;
}> {
  const entries = await deps.listFiles();
  const paths = (await input.pick(entries)).slice(0, MAX_FILES);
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
  if (files.length === 0 && !createsNewFile) return { status: "failed", prUrl: "", reason: "NO_FILE_TO_READ", detailFa: agentReasonFa("NO_FILE_TO_READ"), edits: [] };

  const answer = await deps.askModel(buildAgentPrompt(input.request, files));
  if (!answer.ok) {
    await deps.record({ key: "propose", title: "پیشنهاد مدل", detail: "مدل پاسخ نداد.", status: "failed" });
    return { status: "failed", prUrl: "", reason: "MODEL_UNAVAILABLE", detailFa: agentReasonFa("MODEL_UNAVAILABLE"), edits: [] };
  }
  let edits = dedupeEdits(extractEdits(answer.text));
  if (edits.length === 0) {
    await deps.record({ key: "propose", title: "پیشنهاد مدل", detail: "تغییری لازم نبود.", status: "done" });
    return { status: "nochange", prUrl: "", reason: "NO_CHANGE", detailFa: agentReasonFa("NO_CHANGE"), edits: [] };
  }
  if (edits.length > MAX_EDITS) {
    await deps.record({ key: "stop", title: "توقف", detail: `مدل ${edits.length} فایل پیشنهاد داد؛ سقف ${MAX_EDITS} فایل است و چیزی نوشته نشد.`, status: "failed" });
    return { status: "failed", prUrl: "", reason: "TOO_MANY_FILES", detailFa: TOO_MANY_FILES_FA, edits: [] };
  }

  const render = (list: ProposedEdit[]) => list.map(edit => ({
    path: edit.path,
    diff: diffLines(files.find(file => file.path === edit.path)?.text ?? "", edit.content),
  }));
  let rendered = render(edits);
  await deps.record({ key: "diff", title: "نمایش diff", detail: `${edits.length} فایل پیشنهاد شد.`, status: "done" });

  // A fresh repo without tests must say so before writing instead of writing code and failing red.
  const plan = deps.testPlan ? await deps.testPlan() : null;
  if (plan && !plan.command && !edits.some(edit => isTestRelatedPath(edit.path))) {
    const detail = plan.reasonFa || NO_TESTS_FA;
    await deps.record({ key: "stop", title: "تست شناسایی نشد", detail, status: "failed" });
    return { status: "failed", prUrl: "", reason: "NO_TESTS", detailFa: NO_TESTS_FA, edits: rendered };
  }

  if (edits.some(edit => deps.needsApproval(edit.path))) {
    await deps.record({ key: "approval", title: "کارت تأیید", detail: "این تغییر به تأیید نیاز دارد.", status: "waiting" });
    return { status: "needs-approval", prUrl: "", reason: "NEED_APPROVAL", detailFa: agentReasonFa("NEED_APPROVAL"), edits: rendered };
  }

  const changedPaths = new Set<string>();
  const writeEdits = async (list: ProposedEdit[]): Promise<{ ok: true } | { ok: false; reason: string; detailFa: string }> => {
    for (const edit of list) {
      const write = await deps.writeFile({ path: edit.path, content: edit.content, message: `AI.Skteam: ${input.request.slice(0, 60)}` });
      if (!write.ok) {
        const detail = `نوشتن ${edit.path} روی شاخهٔ ${input.branch} انجام نشد: ${write.message || "خطای گیت‌هاب"}.`;
        await deps.record({ key: "stop", title: "توقف", detail, status: "failed" });
        return { ok: false, reason: "COMMIT_FAILED", detailFa: detail };
      }
      changedPaths.add(edit.path);
    }
    await deps.record({ key: "commit", title: "نوشتن روی شاخه", detail: `${list.length} فایل روی ${input.branch} ذخیره شد.`, status: "done" });
    return { ok: true };
  };

  // The real changes go to the working branch first, then GitHub Actions runs the real tests
  // against that branch. main is never touched and no PR exists until the tests are green.
  const firstWrite = await writeEdits(edits);
  if (!firstWrite.ok) return { status: "failed", prUrl: "", reason: firstWrite.reason, detailFa: firstWrite.detailFa, edits: rendered };

  let attempt = 0;
  let tests = await deps.runTests();
  const decide = (status: typeof tests.status) => agentDecision({ testStatus: status, attempt });
  await deps.record({
    key: "test",
    title: "اجرای تست",
    detail: tests.detail,
    status: tests.status === "green" ? "done" : "failed",
  });
  let decision = decide(tests.status);

  if (decision === "retry") {
    attempt = 1;
    await deps.record({ key: "retry", title: "تلاش دوباره", detail: "تست قرمز بود؛ یک بار دیگر با همان فایل‌ها.", status: "done" });
    const again = await deps.askModel(buildAgentPrompt(`${input.request}\n\nThe tests failed:\n${tests.detail}\nFix it.`, files));
    const second = again.ok ? dedupeEdits(extractEdits(again.text)) : [];
    if (second.length > 0) {
      const merged = new Set([...changedPaths, ...second.map(edit => edit.path)]);
      if (merged.size > MAX_EDITS) {
        const detail = `تلاش دوباره به تغییر ${merged.size} فایل می‌رسید؛ سقف ${MAX_EDITS} فایل است و Pull Request ساخته نشد.`;
        await deps.record({ key: "stop", title: "توقف", detail, status: "failed" });
        return { status: "failed", prUrl: "", reason: "TOO_MANY_FILES", detailFa: detail, edits: rendered };
      }
      edits = second;
      rendered = render(edits);
      const retryWrite = await writeEdits(edits);
      if (!retryWrite.ok) return { status: "failed", prUrl: "", reason: retryWrite.reason, detailFa: retryWrite.detailFa, edits: rendered };
    }
    tests = await deps.runTests();
    await deps.record({
      key: "test",
      title: "اجرای تست دوباره",
      detail: tests.detail,
      status: tests.status === "green" ? "done" : "failed",
    });
    decision = decide(tests.status);
  }

  if (decision !== "commit") {
    const reason = tests.status === "none" ? "NO_TESTS" : tests.status === "unknown" ? "TESTS_UNKNOWN" : "TESTS_RED";
    const detailFa = reason === "NO_TESTS"
      ? NO_TESTS_AFTER_WRITE_FA
      : reason === "TESTS_UNKNOWN"
        ? (tests.detail || TEST_TIMEOUT_FA)
        : TESTS_RED_FA;
    await deps.record({ key: "stop", title: "توقف", detail: detailFa, status: "failed" });
    return { status: "failed", prUrl: "", reason, detailFa, edits: rendered };
  }

  const pull = await deps.createPull({ branch: input.branch, title: input.request.slice(0, 70), body: "ساختهٔ عامل کدنویسی Ai.Skteam. تست سبز بود." });
  await deps.record({ key: "pr", title: "ساخت PR", detail: pull.url || pull.ok ? "PR ساخته شد." : "PR ساخته نشد.", status: pull.ok ? "done" : "failed" });
  return { status: "green", prUrl: pull.url, reason: "GREEN", detailFa: agentReasonFa("GREEN"), edits: rendered };
}
