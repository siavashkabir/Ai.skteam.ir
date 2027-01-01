import { describe, expect, it } from "vitest";
import { askCodingModel, modelFailureFa } from "./model";

describe("coding category model", () => {
  it("asks the panel's coding category with the member id and returns the model name", async () => {
    const calls: Array<{ ownerId: string; category: string; prompt: string }> = [];
    const answer = await askCodingModel(async input => {
      calls.push({ ownerId: input.ownerId, category: input.category, prompt: input.prompt });
      return { text: '{"tool":"list_files"}', model: "deepseek-coder-v2", latencyMs: 12 };
    }, "user-1", "do the work");
    expect(answer).toMatchObject({ ok: true, via: "coding", reason: "MODEL_OK", model: "deepseek-coder-v2" });
    expect(answer.text).toContain("list_files");
    expect(calls).toEqual([{ ownerId: "user-1", category: "coding", prompt: "do the work" }]);
  });

  it("turns a panel error code into a clear Persian sentence", async () => {
    const answer = await askCodingModel(async () => {
      throw Object.assign(new Error("no model"), { code: "AI_NOT_CONFIGURED" });
    }, "user-1", "prompt");
    expect(answer.ok).toBe(false);
    expect(answer.via).toBe("coding");
    expect(answer.reason).toBe("AI_NOT_CONFIGURED");
    expect(answer.detailFa).toContain("هیچ مدل کدنویسی");
  });

  it("reports an empty answer instead of a silent success", async () => {
    const answer = await askCodingModel(async () => ({ text: "   ", model: "m", latencyMs: 1 }), "user-1", "prompt");
    expect(answer).toMatchObject({ ok: false, reason: "EMPTY_ANSWER", via: "coding" });
    expect(answer.detailFa).toContain("پاسخ خالی");
  });

  it("turns a thrown error without a code into AI_REQUEST_FAILED with a clear message", async () => {
    const answer = await askCodingModel(async () => { throw new Error("network"); }, "user-1", "prompt");
    expect(answer.reason).toBe("AI_REQUEST_FAILED");
    expect(answer.detailFa).toContain("پاسخ نداد");
  });
});

describe("model failure sentences", () => {
  it("names the model and the cause", () => {
    expect(modelFailureFa("MODEL_401", "coder-x")).toContain("coder-x");
    expect(modelFailureFa("MODEL_401", "coder-x")).toContain("MODEL_401");
    expect(modelFailureFa("TIMEOUT")).toContain("زمان");
    expect(modelFailureFa("MODEL_NOT_CONFIGURED")).toContain("دستهٔ کدنویسی");
    expect(modelFailureFa("EMPTY_ANSWER")).toContain("پاسخ خالی");
    expect(modelFailureFa("WHATEVER", "m")).toContain("m");
  });
});
