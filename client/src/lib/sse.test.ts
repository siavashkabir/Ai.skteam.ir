import { describe, expect, it } from "vitest";
import { parseSseBlock } from "./sse";

describe("parseSseBlock", () => {
  it("parses id, event and JSON data", () => {
    const result = parseSseBlock(["id: event-1", "event: run.progress", 'data: {"progress":25}'].join("\n"));

    expect(result).toEqual({
      id: "event-1",
      event: "run.progress",
      data: '{"progress":25}',
      retry: undefined,
    });
  });

  it("joins multiline data", () => {
    const result = parseSseBlock(["event: assistant.delta", "data: first", "data: second"].join("\n"));
    expect(result?.data).toBe("first\nsecond");
  });

  it("ignores heartbeat comments", () => {
    expect(parseSseBlock(": heartbeat")).toBeNull();
  });
});
