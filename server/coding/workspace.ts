/**
 * Rules for the member's stored coding workspace: safe paths, size limits, snapshots,
 * and the live preview document built from the member's own files.
 * Pure functions only, so tests can prove each rule without a database or a browser.
 */
export const MAX_WORKSPACE_FILES = 200;
export const MAX_FILE_BYTES = 200_000;
export const MAX_FILE_CHARS = 200_000;
export const MAX_PREVIEW_HTML_CHARS = 400_000;

export type WorkspaceFile = { path: string; content: string; updated_at?: string | null };
export type FileMeta = { path: string; size: number; updated_at: string | null };

/** A safe relative path inside one workspace; null means the path is not allowed. */
export function normalizeWorkspacePath(input: unknown): string | null {
  if (typeof input !== "string") return null;
  let path = input.trim().replace(/\\/g, "/");
  if (!path || path.length > 300) return null;
  if (/[\u0000-\u001f\u007f]/.test(path)) return null;
  if (path.startsWith("/") || /^[a-zA-Z]:/.test(path)) return null;
  while (path.startsWith("./")) path = path.slice(2);
  path = path.replace(/\/{2,}/g, "/");
  if (path.endsWith("/")) path = path.slice(0, -1);
  const parts = path.split("/");
  if (parts.length === 0 || parts.some(part => part === "" || part === "." || part === "..")) return null;
  return path;
}

export function validateContent(content: unknown): { ok: true; content: string } | { ok: false; code: "FILE_TOO_LARGE" | "INVALID_INPUT"; detailFa: string } {
  if (typeof content !== "string") return { ok: false, code: "INVALID_INPUT", detailFa: "متن فایل باید رشته باشد." };
  if (content.length > MAX_FILE_CHARS) {
    return { ok: false, code: "FILE_TOO_LARGE", detailFa: `حجم فایل بیشتر از سقف ${Math.round(MAX_FILE_CHARS / 1000)} کیلوبایت است.` };
  }
  return { ok: true, content };
}

export function fileSize(content: string): number {
  return new TextEncoder().encode(content).length;
}

/** One immutable snapshot of the workspace, sorted so equal files give equal snapshots. */
export function snapshotFiles(files: WorkspaceFile[]): Array<{ path: string; content: string }> {
  return [...files]
    .map(file => ({ path: file.path, content: file.content }))
    .sort((a, b) => a.path.localeCompare(b.path));
}

/** Paths that differ between the snapshot before and after a change. */
export function changedFiles(before: WorkspaceFile[], after: WorkspaceFile[]): Array<{ path: string; change: "added" | "updated" | "removed" }> {
  const old = new Map(before.map(file => [file.path, file.content]));
  const next = new Map(after.map(file => [file.path, file.content]));
  const result: Array<{ path: string; change: "added" | "updated" | "removed" }> = [];
  for (const [path, content] of next) {
    if (!old.has(path)) result.push({ path, change: "added" });
    else if (old.get(path) !== content) result.push({ path, change: "updated" });
  }
  for (const path of old.keys()) {
    if (!next.has(path)) result.push({ path, change: "removed" });
  }
  return result.sort((a, b) => a.path.localeCompare(b.path));
}

/** The default version label. */
export function versionLabel(reason: string, fallback = "ذخیره"): string {
  if (reason === "agent") return "کار عامل";
  if (reason === "before-restore") return "قبل از برگشت";
  if (reason === "restore") return "برگشت به نسخه";
  if (reason === "delete") return "حذف فایل";
  if (reason === "manual") return fallback || "ذخیرهٔ دستی";
  return fallback || "ذخیره";
}

function resolveRelative(baseDir: string, ref: string): string | null {
  const clean = ref.trim().split("#")[0].split("?")[0];
  if (!clean) return null;
  if (/^[a-z]+:\/\//i.test(clean) || clean.startsWith("//")) return null;
  const parts = clean.startsWith("/") ? [] : baseDir.split("/").filter(Boolean);
  const stack = [...parts];
  for (const part of clean.replace(/^\//, "").split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (stack.length === 0) return null;
      stack.pop();
      continue;
    }
    stack.push(part);
  }
  return stack.length > 0 ? normalizeWorkspacePath(stack.join("/")) : null;
}

function attributeWithout(value: string, name: string): string {
  return value
    .replace(new RegExp(`\\s${name}\\s*=\\s*"[^"]*"`, "gi"), "")
    .replace(new RegExp(`\\s${name}\\s*=\\s*'[^']*'`, "gi"), "")
    .trim();
}

function safeInline(content: string, closing: string): string {
  return content.replace(new RegExp(`</(${closing})`, "gi"), "<\\/$1");
}

const REPORTER_SOURCE = `(function(){
  var reportId = __REPORT_ID__;
  var errors = [];
  function push(value) { if (errors.length < 20) errors.push(String(value).slice(0, 300)); }
  window.addEventListener("error", function (event) { push(event.message || "script error"); });
  window.addEventListener("unhandledrejection", function (event) { push("unhandled rejection: " + (event.reason && event.reason.message ? event.reason.message : event.reason)); });
  var original = console.error;
  console.error = function () {
    var parts = [];
    for (var i = 0; i < arguments.length; i += 1) parts.push(arguments[i] && arguments[i].message ? arguments[i].message : arguments[i]);
    push(parts.join(" "));
    return original.apply(console, arguments);
  };
  function send() {
    var message = {
      type: "sk-preview-report",
      reportId: reportId,
      opened: true,
      title: document.title || "",
      text: (document.body ? document.body.innerText : "").slice(0, 4000),
      consoleErrors: errors.slice(0, 20)
    };
    try { parent.postMessage(message, "*"); } catch (ignore) {}
  }
  window.addEventListener("load", function () { setTimeout(send, 150); });
  window.addEventListener("message", function (event) {
    if (event && event.data && event.data.type === "sk-preview-request") send();
  });
  setTimeout(send, 900);
})();`;

/**
 * Builds one self-contained HTML document from the workspace files. Local CSS and JS files
 * are inlined so a sandboxed iframe can show them with no network and no same-origin access.
 */
export function buildPreviewDocument(
  files: WorkspaceFile[],
  input: { entry?: string; reportId?: string } = {},
): { ok: true; entry: string; html: string; missing: string[] } | { ok: false; code: "NO_PREVIEW"; detailFa: string } {
  const byPath = new Map(files.map(file => [file.path, file.content]));
  const htmlFiles = files.filter(file => /\.html?$/i.test(file.path)).map(file => file.path).sort();
  let entry: string | null = null;
  if (input.entry) {
    const wanted = normalizeWorkspacePath(input.entry);
    if (wanted && byPath.has(wanted) && /\.html?$/i.test(wanted)) entry = wanted;
  }
  if (!entry) {
    if (byPath.has("index.html")) entry = "index.html";
    else if (htmlFiles.length > 0) entry = htmlFiles[0];
  }
  if (!entry) {
    return { ok: false, code: "NO_PREVIEW", detailFa: "برای پیش‌نمایش هنوز فایل HTML در ورک‌اسپیس نیست. یک index.html بساز." };
  }
  const baseDir = entry.includes("/") ? `${entry.slice(0, entry.lastIndexOf("/"))}/` : "";
  const missing: string[] = [];
  let html = String(byPath.get(entry) ?? "");

  html = html.replace(/<link\b([^>]*?)\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))([^>]*)>/gi, (whole, first: string, dq: string, sq: string, uq: string, second: string) => {
    const href = dq ?? sq ?? uq ?? "";
    const attrs = `${first} ${second}`;
    const relMatch = /\brel\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s"'>]+))/i.exec(attrs);
    const rel = (relMatch?.[1] ?? relMatch?.[2] ?? relMatch?.[3] ?? "").toLowerCase();
    if (!/(stylesheet|icon|preload|modulepreload)/.test(rel)) return whole;
    const resolved = resolveRelative(baseDir, href);
    if (!resolved || !byPath.has(resolved)) {
      if (resolved) missing.push(resolved);
      return whole;
    }
    const content = String(byPath.get(resolved));
    if (/stylesheet/.test(rel) || /\.css$/i.test(resolved)) {
      return `<style data-from="${resolved}">\n${safeInline(content, "style")}\n</style>`;
    }
    return whole;
  });

  html = html.replace(/<script\b([^>]*?)\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))([^>]*)>\s*<\/script>/gi, (whole, first: string, dq: string, sq: string, uq: string, second: string) => {
    const src = dq ?? sq ?? uq ?? "";
    const resolved = resolveRelative(baseDir, src);
    if (!resolved) return whole;
    if (!byPath.has(resolved)) { missing.push(resolved); return whole; }
    const attrs = attributeWithout(`${first} ${second}`.replace(/\s+/g, " "), "src").replace(/\s*\/$/, "");
    return `<script${attrs ? ` ${attrs}` : ""} data-from="${resolved}">\n${safeInline(String(byPath.get(resolved)), "script")}\n</script>`;
  });

  // Other relative resources cannot be inlined; report them so the model and the panel can see them.
  for (const match of html.matchAll(/\b(?:src|href)\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s"'>]+))/gi)) {
    const ref = match[1] ?? match[2] ?? match[3] ?? "";
    if (/^(#|data:|mailto:|tel:|javascript:|https?:|\/\/)/i.test(ref)) continue;
    const resolved = resolveRelative(baseDir, ref);
    if (resolved && !byPath.has(resolved) && !missing.includes(resolved)) missing.push(resolved);
  }

  if (html.length > MAX_PREVIEW_HTML_CHARS) {
    return { ok: false, code: "NO_PREVIEW", detailFa: "حجم پیش‌نمایش بیشتر از سقف است؛ فایل HTML را کوچک‌تر کن." };
  }
  const reporter = REPORTER_SOURCE.replace("__REPORT_ID__", JSON.stringify(input.reportId ?? ""));
  const injected = `<script data-sk-preview="1">\n${reporter}\n</script>`;
  html = /<\/body>/i.test(html) ? html.replace(/<\/body>/i, `${injected}\n</body>`) : `${html}\n${injected}`;
  return { ok: true, entry, html, missing };
}

export type PreviewReport = {
  opened: boolean;
  consoleErrors: string[];
  title?: string;
  text?: string;
  timedOut?: boolean;
  reasonFa?: string;
};

/** Turns a preview report into one compact message for the model. */
export function formatPreviewForModel(report: PreviewReport | null | undefined, entry?: string): string {
  if (!report || !report.opened) {
    const why = report?.reasonFa || (report?.timedOut
      ? "پیش‌نمایش در پنل باز نشد؛ صفحه را ندیدی. ادعای «درست شد» نکن."
      : "پیش‌نمایش هنوز باز نشده است.");
    return `PREVIEW RESULT: not opened. ${why}`;
  }
  const errors = report.consoleErrors.length > 0 ? report.consoleErrors.join(" | ") : "none";
  return [
    `PREVIEW RESULT: opened${entry ? ` (${entry})` : ""}.`,
    `console errors: ${errors}`,
    `title: ${report.title ?? ""}`,
    `visible text: ${(report.text ?? "").slice(0, 1200)}`,
  ].join("\n");
}

/** One line for the chat step list. */
export function previewStepDetail(report: PreviewReport, entry?: string): string {
  if (!report.opened) return report.reasonFa || "پیش‌نمایش باز نشد.";
  const errors = report.consoleErrors.length > 0 ? report.consoleErrors.slice(0, 5).join(" · ") : "خطای کنسول نیست";
  return `پیش‌نمایش ${entry ? `${entry} ` : ""}باز شد؛ ${errors}.`;
}
