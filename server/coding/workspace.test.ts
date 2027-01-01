import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildPreviewDocument, changedFiles, fileSize, formatPreviewForModel, normalizeWorkspacePath, previewStepDetail,
  snapshotFiles, validateContent, versionLabel, MAX_FILE_CHARS,
} from "./workspace";

describe("workspace paths", () => {
  it("keeps safe relative paths and normalizes them", () => {
    expect(normalizeWorkspacePath("src/app.ts")).toBe("src/app.ts");
    expect(normalizeWorkspacePath("./src//app.ts")).toBe("src/app.ts");
    expect(normalizeWorkspacePath("src\\app.ts")).toBe("src/app.ts");
    expect(normalizeWorkspacePath(" docs/readme.md ")).toBe("docs/readme.md");
  });

  it("refuses every path that could leave the workspace or break storage", () => {
    for (const bad of ["", "   ", "/etc/passwd", "../secret.txt", "src/../../x", "C:\\Windows\\x", "a/./b", "a//..//b", "bad\u0000name", 123, null, undefined]) {
      expect(normalizeWorkspacePath(bad as never)).toBeNull();
    }
  });

  it("limits file content and reports why", () => {
    expect(validateContent("ok")).toEqual({ ok: true, content: "ok" });
    const tooBig = validateContent("x".repeat(MAX_FILE_CHARS + 1));
    expect(tooBig.ok).toBe(false);
    if (!tooBig.ok) {
      expect(tooBig.code).toBe("FILE_TOO_LARGE");
      expect(tooBig.detailFa).toContain("کیلوبایت");
    }
    expect(validateContent(42 as never).ok).toBe(false);
    expect(fileSize("سلام")).toBe(8);
  });
});

describe("versions", () => {
  it("sorts snapshots so equal files give equal versions", () => {
    const snapshot = snapshotFiles([
      { path: "b.ts", content: "b" },
      { path: "a.ts", content: "a" },
    ]);
    expect(snapshot).toEqual([{ path: "a.ts", content: "a" }, { path: "b.ts", content: "b" }]);
  });

  it("lists added, updated and removed files between two states", () => {
    const before = [{ path: "a.ts", content: "1" }, { path: "old.ts", content: "x" }];
    const after = [{ path: "a.ts", content: "2" }, { path: "new.ts", content: "y" }];
    expect(changedFiles(before, after)).toEqual([
      { path: "a.ts", change: "updated" },
      { path: "new.ts", change: "added" },
      { path: "old.ts", change: "removed" },
    ]);
  });

  it("gives every save reason a Persian label", () => {
    expect(versionLabel("agent")).toBe("کار عامل");
    expect(versionLabel("before-restore")).toBe("قبل از برگشت");
    expect(versionLabel("restore")).toBe("برگشت به نسخه");
    expect(versionLabel("manual", "نسخه اول")).toBe("نسخه اول");
  });
});

describe("live preview document", () => {
  const files = [
    { path: "site/index.html", content: '<!doctype html><html><head><title>Test</title><link rel="stylesheet" href="style.css"></head><body><h1>Hello</h1><script src="app.js"></script><img src="missing.png"></body></html>' },
    { path: "site/style.css", content: "h1 { color: red; }" },
    { path: "site/app.js", content: 'document.querySelector("h1").textContent = "Hi"; const x = "</script>";' },
  ];

  it("uses index.html and inlines local css and js", () => {
    const preview = buildPreviewDocument(files, { reportId: "run-1" });
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    expect(preview.entry).toBe("site/index.html");
    expect(preview.html).toContain("<style");
    expect(preview.html).toContain("h1 { color: red; }");
    expect(preview.html).not.toContain('href="style.css"');
    expect(preview.html).not.toContain('src="app.js"');
    expect(preview.html).toContain("Hi");
    // A closing script tag inside the inlined JS must not close the real script element.
    expect(preview.html).toContain("<\/script>");
    expect(preview.missing).toEqual(["site/missing.png"]);
    expect(preview.html).toContain("sk-preview-report");
    expect(preview.html).toContain('"run-1"');
  });

  it("opens a named html entry and resolves paths from its folder", () => {
    const preview = buildPreviewDocument([
      { path: "docs/page.html", content: "<html><body><link rel=stylesheet href=../css/site.css><p>x</p></body></html>" },
      { path: "css/site.css", content: "p { color: blue; }" },
    ], { entry: "docs/page.html" });
    expect(preview.ok).toBe(true);
    if (preview.ok) {
      expect(preview.entry).toBe("docs/page.html");
      expect(preview.html).toContain("p { color: blue; }");
    }
  });

  it("says clearly when there is no HTML to preview", () => {
    const preview = buildPreviewDocument([{ path: "src/app.ts", content: "x" }]);
    expect(preview.ok).toBe(false);
    if (!preview.ok) {
      expect(preview.code).toBe("NO_PREVIEW");
      expect(preview.detailFa).toContain("HTML");
    }
  });

  it("ignores remote and data URLs and reports only missing local files", () => {
    const preview = buildPreviewDocument([
      { path: "index.html", content: '<link rel="stylesheet" href="https://cdn.example.com/x.css"><img src="data:image/png;base64,AA"><script src="local.js"></script>' },
    ]);
    expect(preview.ok).toBe(true);
    if (preview.ok) {
      expect(preview.missing).toEqual(["local.js"]);
      expect(preview.html).toContain("https://cdn.example.com/x.css");
    }
  });
});

describe("preview report wording", () => {
  it("tells the model plainly when the preview did not open", () => {
    const text = formatPreviewForModel({ opened: false, consoleErrors: [], timedOut: true }, "index.html");
    expect(text).toContain("not opened");
    expect(text).toContain("not verified".replace("not verified", "درست شد"));
  });

  it("passes console errors and visible text word for word to the model", () => {
    const text = formatPreviewForModel({ opened: true, consoleErrors: ["ReferenceError: x is not defined"], title: "Demo", text: "Hello world" }, "index.html");
    expect(text).toContain("ReferenceError: x is not defined");
    expect(text).toContain("Hello world");
    expect(text).toContain("title: Demo");
  });

  it("makes one short chat line", () => {
    expect(previewStepDetail({ opened: true, consoleErrors: [] }, "index.html")).toContain("خطای کنسول نیست");
    expect(previewStepDetail({ opened: true, consoleErrors: ["boom"] })).toContain("boom");
    expect(previewStepDetail({ opened: false, consoleErrors: [], reasonFa: "باز نشد" })).toBe("باز نشد");
  });
});

describe("coding workspace migration", () => {
  const sql = readFileSync(resolve(import.meta.dirname, "../../supabase/migrations/20270101_1300_coding_workspace.sql"), "utf8");

  it("creates owner-scoped file and version tables with row level security", () => {
    expect(sql).toMatch(/create table if not exists public\.coding_files/i);
    expect(sql).toMatch(/create table if not exists public\.coding_file_versions/i);
    expect(sql).toMatch(/alter table public\.coding_files enable row level security/i);
    expect(sql).toMatch(/alter table public\.coding_file_versions enable row level security/i);
    expect(sql).toMatch(/create policy coding_files_own[\s\S]*auth\.uid\(\) = owner_id/i);
    expect(sql).toMatch(/create policy coding_file_versions_own[\s\S]*auth\.uid\(\) = owner_id/i);
    expect(sql).toMatch(/unique \(owner_id, workspace_id, path\)/i);
    expect(sql).toMatch(/revoke all on table public\.coding_files from anon/i);
  });

  it("allows the cancelled status that the stop button writes", () => {
    expect(sql).toMatch(/drop constraint if exists coding_agent_runs_status_check/i);
    expect(sql).toMatch(/add constraint coding_agent_runs_status_check[\s\S]*'cancelled'/i);
  });

  it("never drops a table or a column", () => {
    expect(sql).not.toMatch(/drop\s+(table|column)/i);
    for (const line of sql.split("\n").filter(item => /drop\s+policy/i.test(item))) {
      expect(line).toMatch(/drop policy if exists/i);
    }
  });
});
