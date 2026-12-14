import { describe, expect, it } from "vitest";
import {
  canStart, canStop, groupSteps, groupTitle, isGroupOpen, kindOf, modelActive, readMode, stepsFromRun, toggleOpen,
  type ToolStep,
} from "./codingChat";
import { canClaimFixed, EMPTY_PREVIEW, previewMessage } from "./previewCheck";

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
    expect(kindOf("read")).toBe("read");
    expect(kindOf("commit")).toBe("edit");
    expect(kindOf("stop")).toBe("think");
  });
});

describe("live preview gate", () => {
  it("does not accept a fixed claim without opening the page", () => {
    expect(canClaimFixed(EMPTY_PREVIEW)).toBe(false);
    expect(previewMessage(EMPTY_PREVIEW, "fa")).toContain("باز نشده");
  });

  it("needs a picture and a clean console", () => {
    expect(canClaimFixed({ opened: true, screenshot: false, url: "/", consoleErrors: [] })).toBe(false);
    expect(canClaimFixed({ opened: true, screenshot: true, url: "/", consoleErrors: ["boom"] })).toBe(false);
    expect(canClaimFixed({ opened: true, screenshot: true, url: "/", consoleErrors: [] })).toBe(true);
    expect(previewMessage({ opened: true, screenshot: true, url: "/", consoleErrors: [] }, "fa")).toContain("خطای کنسول نیست");
  });
});
