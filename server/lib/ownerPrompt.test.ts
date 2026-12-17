import { describe, expect, it } from "vitest";
import { ASSISTANT_IDENTITY, CAPABILITIES_PROMPT, OWNER_IDENTITY, composeSystemPrompt } from "./prompts";

const OWNER_PROMPT = "تو نیلا هستی و همسر مالک پنل هستی. با لحن گرم و صمیمی جواب بده.";

describe("role system prompts", () => {
  it("sends the owner's own persona and the panel capabilities to the owner model", () => {
    const prompt = composeSystemPrompt({
      kind: "owner", category: "chat", profileText: OWNER_PROMPT,
      languageRule: "به زبان کاربر جواب بده.", style: "", scope: "",
    });
    expect(prompt).toContain(OWNER_PROMPT);
    expect(prompt).toContain("نیلا");
    expect(prompt).toContain(OWNER_IDENTITY);
    expect(prompt).toContain(CAPABILITIES_PROMPT);
    // The fixed "SK Team assistant" identity must not override the owner's own persona.
    expect(prompt).not.toContain(ASSISTANT_IDENTITY);
    // The owner path has no language or content scope guard from the member/admin prompt.
    expect(prompt).not.toContain("به زبان کاربر جواب بده.");
  });

  it("tells every model that the panel has image, video, music and coding tools", () => {
    for (const kind of ["owner", "admin", "member"] as const) {
      const prompt = composeSystemPrompt({
        kind, category: "chat", profileText: "persona",
        languageRule: "rule", style: "style", scope: "scope",
      });
      expect(prompt, kind).toContain(CAPABILITIES_PROMPT);
      expect(prompt, kind).toContain("ساخت عکس");
      expect(prompt, kind).toContain("ساخت ویدیو");
      expect(prompt, kind).toContain("کدنویسی");
      expect(prompt, kind).toContain("هرگز نگو به ساخت عکس");
    }
  });

  it("keeps the admin and member prompts separate and still uses the panel identity", () => {
    const admin = composeSystemPrompt({
      kind: "admin", category: "chat", profileText: "پرامپت مدیر",
      languageRule: "rule", style: "style", scope: "scope",
    });
    const member = composeSystemPrompt({
      kind: "member", category: "chat", profileText: "پرامپت عضو",
      languageRule: "rule", style: "style", scope: "scope",
    });
    expect(admin).toContain(ASSISTANT_IDENTITY);
    expect(member).toContain(ASSISTANT_IDENTITY);
    expect(admin).toContain("پرامپت مدیر");
    expect(admin).not.toContain("پرامپت عضو");
    expect(member).not.toContain("پرامپت مدیر");
    expect(member).not.toContain(OWNER_PROMPT);
  });

  it("adds the coding instruction and panel capabilities for coding category", () => {
    const coding = composeSystemPrompt({ kind: "owner", category: "coding", profileText: OWNER_PROMPT });
    expect(coding).toContain(CAPABILITIES_PROMPT);
    expect(coding).toContain("WebContainer");
  });
});
