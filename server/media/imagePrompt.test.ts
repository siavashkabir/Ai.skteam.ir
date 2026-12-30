import { beforeEach, describe, expect, it, vi } from "vitest";

const callAssistantModel = vi.fn();
const resolveAssistantModel = vi.fn();

vi.mock("../social/modelTools", () => ({
  callAssistantModel: (...args: unknown[]) => callAssistantModel(...args),
  resolveAssistantModel: (...args: unknown[]) => resolveAssistantModel(...args),
}));

import {
  detectImageRequestShape, finalizeImagePrompt, IMAGE_PROMPT_SYSTEM, IMAGE_TOOL, planImagePrompt, validateImagePlan,
} from "./imagePrompt";
import { IMAGE_FACE_FA, IMAGE_PROMPT_FAILED_FA } from "../tools/toolRouter";

const singlePrompt = "A young woman wearing a blue coat and blue headscarf walks along a rainy city street at dusk, cinematic photograph, soft street lights, shallow depth of field";
const twoPrompt = "Two young friends, a young man and a young woman, sit together on a park bench in autumn, candid photograph, soft daylight, natural colors";
const productPrompt = "A clear glass perfume bottle on a clean white studio background, product photography, soft shadow, gentle reflection";

const goodCall = (args: Record<string, unknown>, id = "call_1") => ({
  ok: true as const,
  content: "",
  toolCalls: [{ id, type: "function" as const, function: { name: "generate_image", arguments: JSON.stringify(args) } }],
  usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
  keyId: "env:test",
});

beforeEach(() => {
  callAssistantModel.mockReset();
  resolveAssistantModel.mockReset();
  resolveAssistantModel.mockResolvedValue({
    ok: true,
    value: { target: { providerId: "env:test", provider: "test", endpoint: "https://example.test", model: "text-model" }, model: "text-model", capabilities: null },
  });
});

describe("image request shape", () => {
  it("reads one person, young and woman, from a Persian request", () => {
    const shape = detectImageRequestShape("یک عکس از یک زن جوان با مانتو و روسری آبی در خیابان بارانی");
    expect(shape.expectedPeople).toBe(1);
    expect(shape.wantsWoman).toBe(true);
    expect(shape.wantsYoung).toBe(true);
  });

  it("reads two people, a boy and a girl, from a Persian request", () => {
    const shape = detectImageRequestShape("یک عکس از دو دوست جوان، یک پسر و یک دختر، کنار هم روی نیمکت پارک");
    expect(shape.expectedPeople).toBe(2);
    expect(shape.wantsMan).toBe(true);
    expect(shape.wantsWoman).toBe(true);
    expect(shape.wantsYoung).toBe(true);
  });

  it("reads a product request with no people", () => {
    const shape = detectImageRequestShape("یک عکس تبلیغاتی از بطری عطر شیشه‌ای روی پس‌زمینه ساده");
    expect(shape.expectedPeople).toBe(0);
    expect(shape.expectsProduct).toBe(true);
  });
});

describe("image tool and plan validation", () => {
  it("exposes one generate_image tool with subject count and prompt fields", () => {
    expect(IMAGE_TOOL.function.name).toBe("generate_image");
    expect(IMAGE_TOOL.function.parameters).toMatchObject({ type: "object" });
    expect(IMAGE_PROMPT_SYSTEM).toContain("generate_image");
    expect(IMAGE_PROMPT_SYSTEM).toContain("Never make a real person");
  });

  it("accepts exactly one young woman and rejects a second person or an old person", () => {
    const ok = validateImagePlan({ prompt: singlePrompt, subject_count: 1, subjects: ["young woman in a blue coat and headscarf"] }, "یک عکس از یک زن جوان با مانتو و روسری آبی");
    expect(ok.ok).toBe(true);
    const two = validateImagePlan({ prompt: singlePrompt, subject_count: 2, subjects: ["young woman", "another woman"] }, "یک عکس از یک زن جوان با مانتو و روسری آبی");
    expect(two.ok).toBe(false);
    const old = validateImagePlan({ prompt: singlePrompt.replace("young woman", "old woman"), subject_count: 1, subjects: ["old woman"] }, "یک عکس از یک زن جوان");
    expect(old.ok).toBe(false);
  });

  it("accepts exactly two young friends and rejects a plate of food", () => {
    const ok = validateImagePlan({ prompt: twoPrompt, subject_count: 2, subjects: ["young man", "young woman"] }, "یک عکس از دو دوست جوان، یک پسر و یک دختر، روی نیمکت پارک");
    expect(ok.ok).toBe(true);
    const maleFemale = validateImagePlan({
      prompt: "Two young friends, a young male and a young female, sit together on a park bench in soft daylight",
      subject_count: 2,
      subjects: ["young male", "young female"],
    }, "یک عکس از دو دوست جوان، یک پسر و یک دختر، روی نیمکت پارک");
    expect(maleFemale.ok).toBe(true);
    const food = validateImagePlan({
      prompt: `${twoPrompt} with a plate of food in front of them`,
      subject_count: 2,
      subjects: ["young man", "young woman"],
    }, "یک عکس از دو دوست جوان، یک پسر و یک دختر، روی نیمکت پارک");
    expect(food.ok).toBe(false);
    if (!food.ok) expect(food.error).toContain("plates or food");
  });

  it("accepts a product with zero people and rejects a person in a product photo", () => {
    const ok = validateImagePlan({ prompt: productPrompt, subject_count: 0, subjects: [], product: "a clear glass perfume bottle" }, "یک عکس تبلیغاتی از بطری عطر شیشه‌ای روی پس‌زمینه ساده");
    expect(ok.ok).toBe(true);
    const person = validateImagePlan({ prompt: productPrompt, subject_count: 1, subjects: ["a woman"] }, "یک عکس تبلیغاتی از بطری عطر شیشه‌ای روی پس‌زمینه ساده");
    expect(person.ok).toBe(false);
  });

  it("adds an exact-count prefix and keeps the product photo free of people", () => {
    expect(finalizeImagePrompt({
      prompt: singlePrompt, subjectCount: 1, subjects: ["young woman"], product: "", scene: "", style: "", aspectRatio: "1:1", negativePrompt: "old man, extra people",
    })).toMatch(/^A solo photograph of exactly one person/);
    expect(finalizeImagePrompt({
      prompt: twoPrompt, subjectCount: 2, subjects: ["young man", "young woman"], product: "", scene: "", style: "", aspectRatio: "4:3", negativePrompt: "",
    })).toMatch(/^A photograph of exactly two people/);
    const product = finalizeImagePrompt({
      prompt: productPrompt, subjectCount: 0, subjects: [], product: "a clear glass perfume bottle", scene: "white studio", style: "product photography", aspectRatio: "1:1", negativePrompt: "no text, without extra objects",
    });
    expect(product).toMatch(/^Clean product photograph of a clear glass perfume bottle, with no people/);
    expect(product).toContain("Avoid: text, extra objects.");
    expect(product).not.toContain("Avoid: no");
  });
});

describe("planImagePrompt with the text model", () => {
  it("calls generate_image with an English structured prompt from a Persian wish", async () => {
    callAssistantModel.mockResolvedValue(goodCall({
      prompt: singlePrompt, subject_count: 1, subjects: ["young woman in a blue coat and blue headscarf"],
      product: "", scene: "rainy city street at dusk", style: "cinematic photography", aspect_ratio: "4:3", negative_prompt: "old man, extra people",
    }));
    const result = await planImagePrompt({ svc: {} as never, text: "یک عکس از یک زن جوان با مانتو و روسری آبی در خیابان بارانی" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.plan.tool).toBe("generate_image");
    expect(result.plan.subjectCount).toBe(1);
    expect(result.prompt).toContain("A solo photograph of exactly one person");
    expect(result.prompt).toContain("young woman");
    expect(result.prompt).not.toMatch(/[\u0600-\u06FF]/);
    const call = callAssistantModel.mock.calls[0][0] as { tools: unknown[]; messages: Array<{ role: string; content: string }> };
    expect(call.tools).toEqual([IMAGE_TOOL]);
    expect(call.messages.find(message => message.role === "user")?.content).toContain("زن جوان");
  });

  it("returns the validation error to the model and accepts the corrected call", async () => {
    callAssistantModel
      .mockResolvedValueOnce(goodCall({
        prompt: twoPrompt, subject_count: 2, subjects: ["young man", "young woman"],
      }))
      .mockResolvedValueOnce(goodCall({
        prompt: singlePrompt, subject_count: 1, subjects: ["young woman in blue"],
      }, "call_2"));
    const result = await planImagePrompt({ svc: {} as never, text: "یک عکس از یک زن جوان با مانتو و روسری آبی" });
    expect(result.ok).toBe(true);
    expect(callAssistantModel).toHaveBeenCalledTimes(2);
    const second = callAssistantModel.mock.calls[1][0] as { messages: Array<{ role: string; content: string | null }> };
    const toolMessage = second.messages.find(message => message.role === "tool");
    expect(toolMessage?.content).toContain("subject_count must be 1");
  });

  it("fails clearly when the model never calls the tool", async () => {
    callAssistantModel.mockResolvedValue({ ok: true, content: "Sure, here is an idea", toolCalls: [], usage: {}, keyId: "env:test" });
    const result = await planImagePrompt({ svc: {} as never, text: "یک عکس از گربه", maxAttempts: 2 });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("PROMPT_FAILED");
    expect(result.messageFa).toBe(IMAGE_PROMPT_FAILED_FA);
  });

  it("refuses a real-face request before calling any model", async () => {
    const result = await planImagePrompt({ svc: {} as never, text: "یک عکس از چهرهٔ بازیگر مشهور بساز" });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("FACE_NOT_ALLOWED");
    expect(result.messageFa).toBe(IMAGE_FACE_FA);
    expect(callAssistantModel).not.toHaveBeenCalled();
  });
});
