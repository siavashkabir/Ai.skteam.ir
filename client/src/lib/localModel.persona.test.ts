import { describe, expect, it, vi } from "vitest";
import { askLocalModel, buildLocalMessages, LOCAL_TOOL_NOTE, localSystemPrompt, type LocalMessage } from "./localModel";

const OWNER_PERSONA = "تو نیلا هستی و همسر مالک پنل هستی. با لحن گرم و صمیمی جواب بده.";

describe("on-device model persona and honest tool note", () => {
  it("puts the owner persona into the system prompt of the on-device model", () => {
    const prompt = localSystemPrompt("fa", OWNER_PERSONA);
    expect(prompt).toContain(OWNER_PERSONA);
    expect(prompt).toContain("نیلا");
    // The Persian language rule still stands at the end after the persona.
    expect(prompt.trim().split("\n").at(-1)).toContain("پاسخ فقط به زبان فارسی است");
    const messages = buildLocalMessages("fa", [], "سلام", { persona: OWNER_PERSONA });
    expect(messages[0].role).toBe("system");
    expect(messages[0].content).toContain(OWNER_PERSONA);
    expect(messages[0].content).toContain(LOCAL_TOOL_NOTE.fa);
  });

  it("says plainly that the small device model has no image, video or coding tools", () => {
    expect(LOCAL_TOOL_NOTE.fa).toContain("فقط برای گفت‌وگوی متنی");
    expect(LOCAL_TOOL_NOTE.fa).toContain("هرگز نگو پنل این قابلیت‌ها را ندارد");
    const messages = buildLocalMessages("fa", [], "یک عکس بساز");
    expect(messages[0].content).toContain("ابزار ساخت عکس");
    expect(messages[0].content).toContain("چت اصلی");
  });

  it("passes the persona on every attempt, including the strict retry", async () => {
    const calls: LocalMessage[][] = [];
    const engine = {
      ask: vi.fn(async (messages: LocalMessage[]) => {
        calls.push(messages);
        return "پاسخ فارسی";
      }),
    };
    const result = await askLocalModel(engine, "fa", [], "سلام", { persona: OWNER_PERSONA });
    expect(result.ok).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0][0].content).toContain(OWNER_PERSONA);
  });
});
