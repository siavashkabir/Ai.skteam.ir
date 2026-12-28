import { describe, expect, it } from "vitest";
import { CODING_PROMPT, UI_DESIGN_GUIDE, composeSystemPrompt } from "./prompts";
import { buildAgentPrompt } from "../coding/agent";

describe("UI design guide in the coding prompt", () => {
  it("adds the guide to the coding category and not to chat", () => {
    const coding = composeSystemPrompt({ kind: "owner", category: "coding", profileText: "x" });
    const chat = composeSystemPrompt({ kind: "owner", category: "chat", profileText: "x" });
    expect(coding).toContain(UI_DESIGN_GUIDE);
    expect(coding).toContain("UI DESIGN GUIDE");
    expect(coding).toContain("راهنمای طراحی رابط");
    expect(coding).toContain("Hallmark");
    expect(coding).toContain("unslop");
    expect(coding).toContain("21st");
    expect(coding).toContain("purple/blue gradients");
    expect(coding).toContain("390px");
    expect(chat).not.toContain(UI_DESIGN_GUIDE);
    expect(CODING_PROMPT).toContain("WebContainer");
  });

  it("keeps the guide compact so the prompt stays balanced", () => {
    expect(UI_DESIGN_GUIDE.length).toBeLessThan(2200);
    expect(UI_DESIGN_GUIDE.split(". ").length).toBeLessThan(16);
  });

  it("reaches the GitHub coding agent prompt too", () => {
    const prompt = buildAgentPrompt("یک فرم ورود قشنگ با HTML/CSS بده", []);
    expect(prompt).toContain(UI_DESIGN_GUIDE);
    expect(prompt).toContain("Live preview is a must");
  });
});
