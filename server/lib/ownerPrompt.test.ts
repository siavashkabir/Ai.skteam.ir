import { describe, expect, it } from "vitest";
import { ASSISTANT_IDENTITY, CAPABILITIES_PROMPT, OWNER_IDENTITY, OWNER_PERSON, composeSystemPrompt } from "./prompts";
import { ASSISTANT_DEFAULTS } from "./assistantDefaults";

const OWNER_PROMPT = "تو نیلا هستی و همسر مالک پنل هستی. با لحن گرم و صمیمی جواب بده.";

describe("role system prompts", () => {
  it("keeps the default owner prompt free of SK Team and panel identity", () => {
    const defaultOwner = ASSISTANT_DEFAULTS.owner.systemPrompt;
    expect(defaultOwner).not.toContain("SK Team");
    expect(defaultOwner).not.toContain("پنل");
    const prompt = composeSystemPrompt({ kind: "owner", category: "chat", profileText: defaultOwner });
    expect(prompt).not.toContain("SK Team");
    expect(prompt).not.toContain("دستیار پنل");
    expect(prompt).not.toContain(CAPABILITIES_PROMPT);
  });

  it("sends only the owner's own persona and the prohibition line to the owner model", () => {
    const prompt = composeSystemPrompt({
      kind: "owner", category: "chat", profileText: OWNER_PROMPT,
      languageRule: "به زبان کاربر جواب بده.", style: "", scope: "",
    });
    expect(prompt).toContain(OWNER_PROMPT);
    expect(prompt).toContain("نیلا");
    expect(prompt).toContain(OWNER_IDENTITY);
    expect(prompt).toContain(OWNER_PERSON);
    // The owner is known by name, so "what is my name?" has the right answer.
    expect(prompt).toContain("سیاوش");
    expect(prompt).toContain("Siavash");
    expect(prompt).toContain("اگر مالک نام خودش را پرسید، پاسخ درست «سیاوش» است");
    // No fixed panel identity, no company name, no capabilities text and no rewrite to SK Team.
    expect(prompt).not.toContain(ASSISTANT_IDENTITY);
    expect(prompt).not.toContain(CAPABILITIES_PROMPT);
    expect(prompt).not.toContain("SK Team");
    expect(prompt).not.toContain("دستیار پنل");
    expect(prompt).not.toContain("دربارهٔ بخش‌های پنل");
    expect(OWNER_IDENTITY).toContain("هرگز نام مدل");
    expect(OWNER_IDENTITY).toContain("provider");
    expect(OWNER_IDENTITY).not.toContain("SK Team");
    // The owner path has no language or content scope guard from the member/admin prompt.
    expect(prompt).not.toContain("به زبان کاربر جواب بده.");
  });

  it("tells admin and member models that the panel has image, video, music and coding tools", () => {
    for (const kind of ["admin", "member"] as const) {
      const prompt = composeSystemPrompt({
        kind, category: "chat", profileText: "persona",
        languageRule: "rule", style: "style", scope: "scope",
      });
      expect(prompt, kind).toContain(CAPABILITIES_PROMPT);
      expect(prompt, kind).toContain(ASSISTANT_IDENTITY);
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

  it("adds the coding instruction for the coding category but never the owner panel identity", () => {
    const coding = composeSystemPrompt({ kind: "owner", category: "coding", profileText: OWNER_PROMPT });
    expect(coding).toContain("WebContainer");
    expect(coding).not.toContain(CAPABILITIES_PROMPT);
    expect(coding).not.toContain("SK Team");
    expect(coding).not.toContain("دستیار پنل");
  });
});
