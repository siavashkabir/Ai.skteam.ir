import { describe, expect, it } from "vitest";
import { buildAgentPrompt } from "./agent";

describe("agent preview rule", () => {
  it("asks the model to open the page, look at it and read the console", () => {
    const prompt = buildAgentPrompt("دکمه را درست کن", [{ path: "src/a.ts", text: "x" }]);
    expect(prompt).toContain("Live preview is a must");
    expect(prompt).toContain("Open the page in a browser");
    expect(prompt).toContain("read the console");
  });

  it("forbids a fixed claim without seeing the page", () => {
    const prompt = buildAgentPrompt("دکمه را درست کن", []);
    expect(prompt).toContain("Never write that something works or is fixed before you saw the page");
    expect(prompt).toContain("not verified");
  });
});
