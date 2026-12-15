import {
  commitGithubFile,
  createGithubBranch,
  createGithubPull,
  readGithubFile,
  type Fetcher,
} from "../integrations/github";

export type CodeEditResult =
  | { ok: true; path: string; branch: string; files: string[]; commitUrl: string; pullUrl: string | null; summary: string }
  | { ok: false; reason: string; detailFa: string };

/** The first real-looking file path in a sentence: `src/app.ts`, `server/chat.ts`. */
export function filePathFromText(text: string): string | null {
  const match = /(?:^|[\s"'`(])([A-Za-z0-9_.@-]+(?:\/[A-Za-z0-9_.@-]+)+\.[A-Za-z0-9]{1,8})(?=[\s"'`),.:;]|$)/.exec(text);
  return match ? match[1] : null;
}

/** Takes the first fenced block from a model answer; the whole text when no fence exists. */
export function fencedContent(answer: string): string {
  const fence = /```[^\n]*\n([\s\S]*?)```/.exec(answer);
  if (fence) return fence[1].replace(/\s+$/, "\n");
  return answer.trim() ? `${answer.trim()}\n` : "";
}

/**
 * One code change from the chat: read one file, ask the model for the full new content, make a
 * branch, commit on it and open a pull request. Main is never written from chat.
 */
export async function runChatCodeEdit(input: {
  fetcher: Fetcher;
  token: string;
  repo: string;
  request: string;
  path: string;
  branchName: string;
  edit: (input: { path: string; content: string; request: string }) => Promise<string>;
}): Promise<CodeEditResult> {
  const base = "main";
  const original = await readGithubFile(input.fetcher, input.token, input.repo, input.path, base);
  if (!original.ok) {
    return { ok: false, reason: "FILE_NOT_FOUND", detailFa: `فایل «${input.path}» در مخزن پیدا نشد یا خوانده نشد. مسیر کامل فایل را بنویس.` };
  }
  let answer: string;
  try {
    answer = await input.edit({ path: input.path, content: original.text, request: input.request });
  } catch (error) {
    return { ok: false, reason: "MODEL_FAILED", detailFa: `مدل نتوانست تغییر را بسازد: ${error instanceof Error ? error.message.slice(0, 160) : "خطای نامشخص"}` };
  }
  const next = fencedContent(answer);
  if (!next.trim()) return { ok: false, reason: "EMPTY_EDIT", detailFa: "مدل محتوای جدیدی برنگرداند. درخواست را روشن‌تر بنویس." };
  if (next.trimEnd() === original.text.trimEnd()) return { ok: false, reason: "NO_CHANGE", detailFa: "متن فایل تغییری نکرد. دقیق‌تر بگو چه چیزی عوض شود." };

  const branch = await createGithubBranch(input.fetcher, input.token, input.repo, input.branchName, base);
  if (!branch.ok) {
    return { ok: false, reason: "BRANCH_CREATE_FAILED", detailFa: `شاخهٔ کاری ساخته نشد (${branch.message}). دسترسی نوشتن توکن را بررسی کن.` };
  }
  const commit = await commitGithubFile(input.fetcher, input.token, {
    fullName: input.repo,
    branch: branch.branch,
    path: input.path,
    content: next,
    message: `Ai.Skteam: ${input.request.trim().slice(0, 120) || `update ${input.path}`}`,
    sha: original.sha || undefined,
    testsPassed: false,
  });
  if (!commit.ok) {
    return { ok: false, reason: "COMMIT_FAILED", detailFa: `کامیت ساخته نشد (${commit.message}).` };
  }
  const pull = await createGithubPull(input.fetcher, input.token, {
    fullName: input.repo,
    head: branch.branch,
    base,
    title: `Ai.Skteam: ${input.request.trim().slice(0, 120) || input.path}`,
    body: `این تغییر از چت ساخته شد.\n\nفایل: ${input.path}\n\nدرخواست: ${input.request.slice(0, 1_000)}`,
  });
  const commitUrl = `https://github.com/${input.repo}/commit/${commit.sha}`;
  return {
    ok: true,
    path: input.path,
    branch: branch.branch,
    files: [input.path],
    commitUrl,
    pullUrl: pull.ok ? pull.url : null,
    summary: pull.ok ? "شاخه، کامیت و Pull Request ساخته شد." : "شاخه و کامیت ساخته شد؛ Pull Request ساخته نشد (دسترسی یا تنظیم مخزن را بررسی کن).",
  };
}
