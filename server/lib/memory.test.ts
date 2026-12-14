import { describe, expect, it } from "vitest";
import { extractMemories, extractName, memoryBlock } from "./memory";

describe("member memory extraction", () => {
  it("finds the member name", () => {
    expect(extractName("سلام، اسم من سارا است")).toBe("سارا");
    expect(extractName("نامم رضا")).toBe("رضا");
    expect(extractName("سلام")).toBeNull();
  });

  it("keeps a fact the member asks to remember", () => {
    const items = extractMemories("یادت باشه پروژه‌ام آبی است و هر جمعه تحویل دارم");
    expect(items).toEqual([{ kind: "fact", body: "پروژه‌ام آبی است و هر جمعه تحویل دارم" }]);
  });

  it("keeps a stated preference", () => {
    const items = extractMemories("ترجیح می‌دهم کوتاه جواب بدهی");
    expect(items).toEqual([{ kind: "preference", body: "کوتاه جواب بدهی" }]);
  });

  it("drops duplicates and empty text", () => {
    expect(extractMemories("سلام، حال شما؟")).toEqual([]);
  });

  it("builds a Persian memory block", () => {
    const block = memoryBlock([{ kind: "name", body: "سارا" }, { kind: "fact", body: "پروژه‌اش آبی است" }, { kind: "preference", body: "جواب کوتاه" }]);
    expect(block).toContain("نام: سارا");
    expect(block).toContain("پروژه‌اش آبی است");
    expect(block).toContain("جواب کوتاه");
    expect(block).not.toMatch(/model|provider|claude|gpt/i);
  });

  it("returns nothing when memory is empty", () => {
    expect(memoryBlock([])).toBe("");
  });
});
