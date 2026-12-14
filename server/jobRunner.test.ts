import { describe, expect, it } from "vitest";
import { appendStep, stepLine, JOB_KEEP_DAYS } from "./jobRunner";

describe("server job log", () => {
  it("keeps the log short and free of newlines", () => {
    expect(stepLine("  خط اول\nخط دوم\t ")).toBe("خط اول خط دوم");
    expect(stepLine("x".repeat(900)).length).toBe(500);
  });

  it("appends to an existing list and ignores broken stored values", () => {
    expect(appendStep(null, "a")).toEqual(["a"]);
    expect(appendStep(["a", 3, null], "b")).toEqual(["a", "b"]);
  });

  it("drops the oldest lines when the log is full", () => {
    const start = Array.from({ length: 400 }, (_item, index) => `line-${index}`);
    const next = appendStep(start, "new");
    expect(next.length).toBe(400);
    expect(next[next.length - 1]).toBe("new");
    expect(next[0]).toBe("line-1");
  });

  it("keeps finished jobs for a week", () => {
    expect(JOB_KEEP_DAYS).toBe(7);
  });
});
