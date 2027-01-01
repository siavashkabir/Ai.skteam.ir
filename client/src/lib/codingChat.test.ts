import { describe, expect, it } from "vitest";
import {
  canStart, canStop, clearDraft, groupSteps, groupTitle, isGroupOpen, kindOf, modelActive, readDraft, readMode, stepsFromRun,
  toggleOpen, writeDraft, type ToolStep,
} from "./codingChat";
import { canClaimFixed, EMPTY_PREVIEW, previewMessage, previewReportFromMessage } from "./previewCheck";

const step = (over: Partial<ToolStep> & { kind: ToolStep["kind"]; at: string }): ToolStep => ({
  id: Math.random().toString(36).slice(2), title: "کار", detail: "انجام شد", status: "done", ...over,
});

describe("coding modes", () => {
  it("reads a saved mode and falls back to user with model", () => {
    expect(readMode("solo")).toBe("solo");
    expect(readMode("auto")).toBe("auto");
    expect(readMode(null)).toBe("pair");
    expect(readMode("other")).toBe("pair");
  });

  it("does nothing in user-only mode", () => {
    expect(modelActive("solo")).toBe(false);
    expect(canStart("solo", "سلام", "w1")).toBe(false);
    expect(modelActive("pair")).toBe(true);
  });

  it("starts only when the member sends a message", () => {
    expect(canStart("pair", "  ", "w1")).toBe(false);
    expect(canStart("auto", "تست را اجرا کن", "")).toBe(false);
    expect(canStart("auto", "تست را اجرا کن", "w1")).toBe(true);
  });

  it("offers stop only while a run is active", () => {
    expect(canStop(true)).toBe(true);
    expect(canStop(false)).toBe(false);
  });
});

describe("step groups", () => {
  const steps = stepsFromRun([
    { key: "read", title: "خواندن", detail: "۲ فایل", status: "done", at: "2026-12-13T10:00:00Z" },
    { key: "test", title: "اجرای تست", detail: "green", status: "done", at: "2026-12-13T10:00:04Z" },
    { key: "test", title: "اجرای تست", detail: "red", status: "failed", at: "2026-12-13T10:00:09Z" },
    { key: "diff", title: "diff", detail: "۱ فایل", status: "done", at: "2026-12-13T10:00:12Z" },
  ]);

  it("puts neighbouring steps of one kind in one group with a count", () => {
    const groups = groupSteps(steps, "fa");
    expect(groups.map(group => group.kind)).toEqual(["read", "command", "edit"]);
    expect(groups[1].steps).toHaveLength(2);
    expect(groups[1].title).toBe("۲ دستور اجرا شد");
    expect(groups[1].seconds).toBe(5);
  });

  it("keeps the running group open and folds a finished group", () => {
    const groups = groupSteps(steps, "fa");
    for (const group of groups) expect(isGroupOpen(group, [])).toBe(group.finished ? false : true);
    expect(isGroupOpen(groups[0], [groups[0].key])).toBe(true);
    expect(toggleOpen([], "a")).toEqual(["a"]);
    expect(toggleOpen(["a", "b"], "a")).toEqual(["b"]);
  });

  it("writes the group title in each language", () => {
    expect(groupTitle("command", 5, "fa")).toBe("۵ دستور اجرا شد");
    expect(groupTitle("command", 5, "en")).toBe("5 commands ran");
    expect(groupTitle("edit", 2, "fa")).toBe("۲ فایل تغییر کرد");
  });

  it("maps server step keys to a kind", () => {
    expect(kindOf("test")).toBe("command");
    expect(kindOf("command")).toBe("command");
    expect(kindOf("read")).toBe("read");
    expect(kindOf("edit")).toBe("edit");
    expect(kindOf("commit")).toBe("edit");
    expect(kindOf("preview")).toBe("preview");
    expect(kindOf("stop")).toBe("think");
    expect(kindOf("done")).toBe("think");
  });

  it("shows the real command line of a command step instead of a fixed npm test", () => {
    const steps = stepsFromRun([
      { key: "command", title: "اجرای دستور: npm run build", detail: "built", status: "done", at: "2027-01-01T10:00:00Z", command: "npm run build" },
      { key: "edit", title: "نوشتن index.html", detail: "ذخیره شد", status: "done", at: "2027-01-01T10:00:01Z" },
      { key: "preview", title: "باز کردن پیش‌نمایش", detail: "باز شد", status: "done", at: "2027-01-01T10:00:02Z" },
    ]);
    expect(steps[0].command).toBe("npm run build");
    expect(steps[0].output).toBe("built");
    const groups = groupSteps(steps, "fa");
    expect(groups.map(group => group.kind)).toEqual(["command", "edit", "preview"]);
  });
});

describe("unsent draft", () => {
  function memoryStorage() {
    const map = new Map<string, string>();
    return {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => { map.set(key, value); },
      removeItem: (key: string) => { map.delete(key); },
      map,
    };
  }

  it("keeps the half-written text per workspace and clears it after send", () => {
    const storage = memoryStorage();
    expect(readDraft(storage, "w1")).toBe("");
    writeDraft(storage, "w1", "پیام نیمه‌نوشته");
    writeDraft(storage, "w2", "کار دیگر");
    expect(readDraft(storage, "w1")).toBe("پیام نیمه‌نوشته");
    expect(readDraft(storage, "w2")).toBe("کار دیگر");
    clearDraft(storage, "w1");
    expect(readDraft(storage, "w1")).toBe("");
    expect(readDraft(storage, "w2")).toBe("کار دیگر");
  });

  it("never throws when storage is missing or blocked", () => {
    expect(readDraft(null, "w1")).toBe("");
    expect(readDraft(null, "")).toBe("");
    expect(() => writeDraft(null, "w1", "x")).not.toThrow();
    const blocked = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); }, removeItem: () => { throw new Error("blocked"); } };
    expect(readDraft(blocked, "w1")).toBe("");
    expect(() => writeDraft(blocked, "w1", "x")).not.toThrow();
    expect(() => clearDraft(blocked, "w1")).not.toThrow();
  });
});

describe("live preview gate", () => {
  it("does not accept a fixed claim without opening the page", () => {
    expect(canClaimFixed(EMPTY_PREVIEW)).toBe(false);
    expect(previewMessage(EMPTY_PREVIEW, "fa")).toContain("باز نشده");
  });

  it("reads the report the live preview iframe sends, and ignores everything else", () => {
    const valid = previewReportFromMessage({
      type: "sk-preview-report", reportId: "run-1", opened: true, title: "Demo", text: "Hello", consoleErrors: ["boom", 7],
    }, "run-1");
    expect(valid?.reportId).toBe("run-1");
    expect(valid?.report.opened).toBe(true);
    expect(valid?.report.consoleErrors).toEqual(["boom"]);
    expect(valid?.report.title).toBe("Demo");
    expect(valid?.report.text).toBe("Hello");
    expect(valid?.report.screenshot).toBe(false);
    // A report from another run or another message type is ignored.
    expect(previewReportFromMessage({ type: "sk-preview-report", reportId: "run-2", opened: true, consoleErrors: [] }, "run-1")).toBeNull();
    expect(previewReportFromMessage({ type: "other", reportId: "run-1", opened: true }, "run-1")).toBeNull();
    expect(previewReportFromMessage("hello", "run-1")).toBeNull();
    // A preview that never opens can never be claimed as fixed.
    expect(canClaimFixed(valid!.report)).toBe(false);
    expect(previewMessage(valid!.report, "fa")).toContain("خطای کنسول");
  });

  it("needs a picture and a clean console", () => {
    expect(canClaimFixed({ opened: true, screenshot: false, url: "/", consoleErrors: [] })).toBe(false);
    expect(canClaimFixed({ opened: true, screenshot: true, url: "/", consoleErrors: ["boom"] })).toBe(false);
    expect(canClaimFixed({ opened: true, screenshot: true, url: "/", consoleErrors: [] })).toBe(true);
    expect(previewMessage({ opened: true, screenshot: true, url: "/", consoleErrors: [] }, "fa")).toContain("خطای کنسول نیست");
  });
});
