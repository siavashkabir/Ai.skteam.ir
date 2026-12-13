import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import CodingPage, { readLayout } from "./CodingPage";

const html = renderToStaticMarkup(<CodingPage />);

describe("coding page layout", () => {
  it("shows the four panes and the phone tabs", () => {
    for (const label of ["مخزن و فایل‌ها", "ادیتور", "گزارش و ترمینال", "عامل"]) {
      expect(html).toContain(label);
    }
    expect(html).toContain('class="coding-tabs"');
    expect(html).toContain('data-pane="files"');
    expect(html).toContain('data-pane="editor"');
    expect(html).toContain('data-pane="output"');
    expect(html).toContain('data-pane="agent"');
  });

  it("keeps the report panel with its own scroll and a jump button", () => {
    expect(html).toContain("terminal-output");
    expect(html).toContain("پرش به آخرین خط");
  });

  it("has a visible shortcut button and the Ctrl+/ hint", () => {
    expect(html).toContain("میان‌برها");
    expect(html).toContain("Ctrl+/");
  });

  it("disables run and the tree before a connection, with a reason", () => {
    expect(html).toContain("برای این کار اول گیت‌هاب را وصل کن");
    expect(html).toMatch(/<button[^>]*\sdisabled=""[^>]*>[\s\S]*?خواندن درخت/);
    expect(html).toMatch(/<button[^>]*\sdisabled=""[^>]*>[\s\S]*?اجرا/);
  });

  it("keeps the connect input and the token button", () => {
    expect(html).toContain('type="password"');
    expect(html).toContain("اتصال با توکن");
  });

  it("speaks English when the panel language is English", () => {
    const english = renderToStaticMarkup(<CodingPage language="en" />);
    expect(english).toContain("Repository and files");
    expect(english).toContain("Report and terminal");
  });
});

describe("saved pane choice", () => {
  it("reads a stored layout and falls back to all panes open", () => {
    expect(readLayout(null)).toEqual({ files: true, editor: true, output: true, agent: true });
    expect(readLayout('{"files":false,"output":false}')).toEqual({ files: false, editor: true, output: false, agent: true });
    expect(readLayout("not json")).toEqual({ files: true, editor: true, output: true, agent: true });
  });
});
