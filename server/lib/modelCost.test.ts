import { describe, expect, it } from "vitest";
import { modelBilling } from "./modelCost";

const base = { costPer1kTokens: 0, freeDailyUnits: 0, freeRemaining: 0, hasActiveKey: true };

describe("model billing tag", () => {
  it("keeps a free daily quota free while it is not used up", () => {
    const tag = modelBilling({ ...base, freeDailyUnits: 200, freeRemaining: 40 });
    expect(tag.kind).toBe("free");
    expect(tag.reason).toContain("سهمیهٔ رایگان");
    expect(tag.testable).toBe(true);
  });

  it("turns paid when today's free quota is finished", () => {
    const tag = modelBilling({ ...base, freeDailyUnits: 200, freeRemaining: 0 });
    expect(tag.kind).toBe("paid");
    expect(tag.reason).toContain("تمام شده");
  });

  it("turns paid when the owner set a price per 1000 tokens", () => {
    const tag = modelBilling({ ...base, costPer1kTokens: 2, freeDailyUnits: 500, freeRemaining: 500 });
    expect(tag.kind).toBe("paid");
    expect(tag.reason).toContain("کلید پولی");
  });

  it("marks a model without an active key as not testable", () => {
    const tag = modelBilling({ ...base, hasActiveKey: false });
    expect(tag.testable).toBe(false);
    expect(tag.kind).toBe("paid");
  });

  it("accepts a provider the owner marked as a free tier", () => {
    const tag = modelBilling({ ...base, providerFree: true });
    expect(tag.kind).toBe("free");
    expect(tag.reason).toContain("ارائه‌دهنده");
  });
});
