import type { SupabaseClient } from "@supabase/supabase-js";
import { callAssistantModel, resolveAssistantModel, type ToolCall, type ToolDefinition, type WireMessage } from "../social/modelTools";
import { IMAGE_FACE_FA, IMAGE_PROMPT_FAILED_FA, isEnglishImagePrompt, mentionsFaceOrPerson } from "../tools/toolRouter";

/**
 * The image prompt tool: the text model writes a precise, structured English prompt and calls
 * `generate_image` itself. The route only validates the plan and runs the real media job. A raw
 * Persian sentence never goes to an image model.
 */
export const IMAGE_TOOL: ToolDefinition = {
  type: "function",
  function: {
    name: "generate_image",
    description:
      "Generate one image with a detailed English prompt. Call this tool for every image request. " +
      "Fill subject_count, subjects and prompt with the exact people and objects the user asked for.",
    parameters: {
      type: "object",
      properties: {
        prompt: {
          type: "string",
          description:
            "Detailed English image-generation prompt. State the exact number of people, each person's age, " +
            "gender, hair, clothing, pose and expression, the setting, composition, camera, lighting, colors, " +
            "style and the exact visible objects. Use fictional people only. No text, logo or watermark unless asked.",
        },
        subject_count: {
          type: "integer",
          minimum: 0,
          maximum: 8,
          description: "Exact number of visible people. 0 for products, objects, landscapes or animals.",
        },
        subjects: {
          type: "array",
          items: { type: "string" },
          description:
            "One English description per person (exact count = subject_count). Empty array when there are no people. " +
            "Never include real or famous people.",
        },
        product: { type: "string", description: "Main product or object for a product photo; empty string when none." },
        scene: { type: "string", description: "English setting and background." },
        style: { type: "string", description: "English visual style, for example photorealistic editorial photography." },
        aspect_ratio: { type: "string", enum: ["1:1", "16:9", "9:16", "4:3", "3:4"], description: "Best framing for the request." },
        negative_prompt: { type: "string", description: "Short English list of things to avoid that were not requested." },
      },
      required: ["prompt", "subject_count", "subjects"],
      additionalProperties: false,
    },
  },
};

export const IMAGE_PROMPT_SYSTEM = [
  "You are the image prompt writer and image tool caller for the Ai.Skteam panel.",
  "The user writes Persian, English or Turkish. You MUST call the tool `generate_image` for every image request. Do not answer with text only.",
  "Write the prompt in clear, concrete, structured English for a text-to-image model. Mention the exact subject count and every requested detail: age, gender, hair, clothing, pose, location, lighting, camera angle, style and colors.",
  "Exact count rule: a single-person request must show exactly one person. A two-person request must show exactly two distinct people (for example one young man and one young woman), never a plate of food, objects or extra people. A product request must show that product alone, with no people and no unrelated food.",
  "Never swap the subject: 'جوان' means young adult, not old; 'زن' means woman, not man. Never add objects, people or food the user did not ask for.",
  "Use fictional, generic people only. Never make a real person, a celebrity, a public figure, a selfie, a real face or a likeness of the user or the assistant. If asked for a real face, do not call the tool and answer briefly that a real face cannot be made.",
  "Keep the prompt under 900 characters. One vivid paragraph, no markdown, no quotes.",
].join(" ");

export type ImagePlan = {
  prompt: string;
  subjectCount: number;
  subjects: string[];
  product: string;
  scene: string;
  style: string;
  aspectRatio: string;
  negativePrompt: string;
  original: string;
  tool: "generate_image";
};

export type ImagePromptResult =
  | { ok: true; plan: ImagePlan; prompt: string }
  | { ok: false; code: "FACE_NOT_ALLOWED" | "PROMPT_FAILED" | "MODEL_UNAVAILABLE"; messageFa: string };

export type ImageRequestShape = {
  expectedPeople: number | null;
  expectsProduct: boolean;
  wantsYoung: boolean;
  wantsOld: boolean;
  wantsMan: boolean;
  wantsWoman: boolean;
  wantsChild: boolean;
  wantsFood: boolean;
};

const TWO_PEOPLE = /(دو\s*نفر|۲\s*نفر|2\s*نفر|دو\s*نفره|دوتایی|دو\s*(دوست|جوان|مرد|زن|دختر|پسر|کودک|بچه|نوجوان|شخص|آدم|کاراکتر)|(مرد|زن|دختر|پسر|جوان)\s*(و|با)\s*(مرد|زن|دختر|پسر|جوان|دوست)|زوج|زن\s*و\s*شوهر|شوهر\s*و\s*زن|\btwo\s+(people|persons|friends|young|men|women|boys|girls|persons|characters|models)\b|\bcouple\b|\bpair\s+of\s+(people|friends|young))/i;

const ONE_PERSON = /(تک[‌\s-]*نفره|یک\s*نفر|۱\s*نفر|1\s*نفر|فقط\s*یک|یک\s*(جوان|مرد|زن|پسر|دختر|کودک|بچه|نوجوان|شخص|آدم)|(مرد|زن|پسر|دختر)\s*جوان|\bsingle\s+(person|man|woman|model|subject)\b|\bone\s+(person|man|woman|boy|girl|model)\b|\bsolo\b)/i;

const PEOPLE_WORDS = /(جوان|مرد|زن|پسر|دختر|کودک|بچه|نوجوان|نفر|آدم|شخص|مدل|دوست|زوج|خانم|آقا|people|person|man|woman|men|women|girl|boy|child|kid|model|friend|couple|guy|lady)/i;

const PRODUCT_WORDS = /(محصول|بطری|عطر|ادکلن|کفش|کتانی|ساعت|هدفون|لیوان|فنجان|شمع|شامپو|کرم|لباس|کیف|عینک|لپ.?تاپ|موبایل|گوشی|جعبه|بسته.?بندی|بسته|قوطی|\bproduct\b|\bbottle\b|\bperfume\b|\bsneaker|\bshoe\b|\bwatch\b|\bheadphones?\b|\bmug\b|\bcup\b|\bshampoo\b|\bcream\b|\bbag\b|\bglasses\b|\blaptop\b|\bphone\b|\bpackshot\b|\bpackage\b)/i;

const FOOD_WORDS = /(غذا|بشقاب|کاسه|پرس|پیتزا|برگر|همبرگر|ساندویچ|پاستا|برنج|مرغ|کباب|دسر|میوه|شیرینی|بستنی|\bfood\b|\bplate\b|\bdish\b|\bbowl\b|\bpizza\b|\bburger\b|\bsandwich\b|\bpasta\b|\bmeal\b|\bdessert\b|\bfruit\b)/i;

const YOUNG = /(جوان|جوانان|جوانی|جوانانه|\byoung\b|\byouth\b)/i;
const OLD = /(پیر|سالخورده|مسن|میان‌سال|\bold\b|\belderly\b|\bsenior\b|\baged\b)/i;
const MAN = /(مرد|پسر|آقا|\bman\b|\bmale\b|\bboy\b|\bguy\b)/i;
const WOMAN = /(زن|دختر|خانم|\bwoman\b|\bfemale\b|\bgirl\b|\blady\b)/i;
const CHILD = /(کودک|بچه|نوجوان|\bchild\b|\bkid\b|\bteen\b)/i;

/** Reads the request to know exactly how many people (or which product) the image must show. */
export function detectImageRequestShape(text: string): ImageRequestShape {
  const normalized = text
    .replace(/[۰-۹]/g, digit => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, digit => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)));
  const wantsFood = FOOD_WORDS.test(normalized);
  const expectsProduct = PRODUCT_WORDS.test(normalized) && !wantsFood;
  const hasPeople = PEOPLE_WORDS.test(normalized);
  let expectedPeople: number | null = null;
  if (expectsProduct && !hasPeople) expectedPeople = 0;
  else if (TWO_PEOPLE.test(normalized)) expectedPeople = 2;
  else if (ONE_PERSON.test(normalized)) expectedPeople = 1;
  else if (hasPeople) expectedPeople = 1;
  return {
    expectedPeople,
    expectsProduct,
    wantsYoung: YOUNG.test(normalized),
    wantsOld: OLD.test(normalized),
    wantsMan: MAN.test(normalized),
    wantsWoman: WOMAN.test(normalized),
    wantsChild: CHILD.test(normalized),
    wantsFood,
  };
}

function personMentions(prompt: string): number {
  const matches = prompt.match(/\b(man|woman|men|women|boy|girl|person|people|guy|lady|male|female|child|kid|model|friends?)\b/gi) ?? [];
  return matches.length;
}

export type PlanValidation = { ok: true; prompt: string } | { ok: false; error: string };

/** Rejects a plan that does not match the exact subject count or adds unwanted people/food. */
export function validateImagePlan(raw: { prompt?: unknown; subject_count?: unknown; subjects?: unknown; product?: unknown; scene?: unknown; style?: unknown; aspect_ratio?: unknown; negative_prompt?: unknown }, original: string): PlanValidation {
  const prompt = typeof raw.prompt === "string" ? raw.prompt.trim() : "";
  const count = Number(raw.subject_count);
  const subjects = Array.isArray(raw.subjects) ? raw.subjects.filter((item): item is string => typeof item === "string" && item.trim().length > 0).map(item => item.trim()) : [];
  if (!isEnglishImagePrompt(prompt) || prompt.length < 35) return { ok: false, error: "prompt must be a detailed English paragraph without Persian characters" };
  if (!Number.isInteger(count) || count < 0 || count > 8) return { ok: false, error: "subject_count must be an integer between 0 and 8" };
  if (subjects.length !== count) return { ok: false, error: `subjects must list exactly ${count} item(s), one per person` };
  const shape = detectImageRequestShape(original);
  const lower = prompt.toLowerCase();
  const noPeoplePhrase = /\b(no|without|zero)\s+(people|persons?|humans?)\b/i;
  const peopleOnly = prompt.replace(noPeoplePhrase, "");

  if (shape.expectedPeople !== null && count !== shape.expectedPeople) {
    return { ok: false, error: `subject_count must be ${shape.expectedPeople} for this request, not ${count}` };
  }
  if (shape.expectedPeople === 2) {
    if (!/\b(two|2|couple|pair)\b/i.test(lower)) return { ok: false, error: "the prompt must clearly say exactly two people" };
    if (personMentions(lower) < 2) return { ok: false, error: "the prompt must describe two distinct people" };
    if (shape.wantsWoman && !/\b(woman|women|girl|female|lady)\b/i.test(lower)) return { ok: false, error: "the request includes a woman/girl; keep her in the prompt" };
    if (shape.wantsMan && !/\b(man|men|boy|male|guy)\b/i.test(lower)) return { ok: false, error: "the request includes a man/boy; keep him in the prompt" };
    if (shape.wantsYoung && !/\b(young|youth|youthful)\b/i.test(lower)) return { ok: false, error: "the request asks for young people; keep 'young' in the prompt" };
    if (!shape.wantsOld && /\b(old|elderly|senior)\b/i.test(lower)) return { ok: false, error: "the request asks for young people, not old people" };
    if (!shape.wantsFood && /\b(plate|bowl|dish|pizza|burger|sandwich|pasta|meal|food)\b/i.test(lower)) return { ok: false, error: "do not add plates or food that the user did not ask for" };
  }
  if (shape.expectedPeople === 1) {
    if (/\b(two|three|four|five|group|crowd|couple)\b/i.test(lower)) return { ok: false, error: "the request asks for one person; show exactly one, not a group" };
    if (/\b(old|elderly|senior)\b/i.test(lower) && !shape.wantsOld) return { ok: false, error: "the request does not ask for an old person" };
    if (shape.wantsWoman && !/\b(woman|girl|female|lady)\b/i.test(lower)) return { ok: false, error: "the request includes a woman/girl; keep her in the prompt" };
    if (shape.wantsMan && !/\b(man|boy|male|guy)\b/i.test(lower)) return { ok: false, error: "the request includes a man/boy; keep him in the prompt" };
    if (shape.wantsYoung && !/\b(young|youth|youthful)\b/i.test(lower)) return { ok: false, error: "the request asks for a young person; keep 'young' in the prompt" };
    if (shape.wantsChild && !/\b(child|kid|teen|boy|girl)\b/i.test(lower)) return { ok: false, error: "the request includes a child; keep the child in the prompt" };
    if (!shape.wantsFood && /\b(plate|bowl|dish|pizza|burger|sandwich|pasta|meal|food)\b/i.test(lower)) return { ok: false, error: "do not add plates or food that the user did not ask for" };
  }
  if (shape.expectedPeople === 0 && shape.expectsProduct) {
    if (count !== 0 || subjects.length !== 0) return { ok: false, error: "a product request must have subject_count 0 and no people" };
    if (personMentions(peopleOnly) > 0) return { ok: false, error: "do not put people in a product photo" };
    const product = typeof raw.product === "string" ? raw.product.trim() : "";
    if (!product && !PRODUCT_WORDS.test(lower)) return { ok: false, error: "describe the requested product clearly in the prompt/product field" };
    if (!shape.wantsFood && /\b(plate|bowl|dish|pizza|burger|sandwich|pasta|meal|food)\b/i.test(lower)) return { ok: false, error: "do not add food that the user did not ask for" };
  }
  return { ok: true, prompt };
}

/** Adds a short exact-count prefix so the image model cannot drift to another subject or headcount. */
export function finalizeImagePrompt(plan: Omit<ImagePlan, "original" | "tool">): string {
  let prefix = "";
  if (plan.subjectCount === 1) prefix = "A solo photograph of exactly one person (single subject). ";
  else if (plan.subjectCount === 2) prefix = "A photograph of exactly two people (two distinct individuals). ";
  else if (plan.subjectCount === 0 && plan.product) prefix = `Clean product photograph of ${plan.product}, with no people. `;
  const cleanNegative = plan.negativePrompt
    .replace(/^avoid[:\s]+/i, "")
    .split(",")
    .map(part => part.trim().replace(/^(?:no|without)\s+/i, ""))
    .filter(Boolean)
    .join(", ");
  const negative = cleanNegative ? ` Avoid: ${cleanNegative}.` : "";
  return `${prefix}${plan.prompt}${negative}`.replace(/\s+/g, " ").trim().slice(0, 1_200);
}

function parseArgs(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw || "{}");
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function planFromArgs(args: Record<string, unknown>, original: string): ImagePlan | null {
  const checked = validateImagePlan(args, original);
  if (!checked.ok) return null;
  const product = typeof args.product === "string" ? args.product.trim() : "";
  const scene = typeof args.scene === "string" ? args.scene.trim() : "";
  const style = typeof args.style === "string" ? args.style.trim() : "";
  const aspectRatio = typeof args.aspect_ratio === "string" && ["1:1", "16:9", "9:16", "4:3", "3:4"].includes(args.aspect_ratio) ? args.aspect_ratio : "1:1";
  const negativePrompt = typeof args.negative_prompt === "string" ? args.negative_prompt.trim() : "";
  const base = {
    prompt: checked.prompt,
    subjectCount: Number(args.subject_count),
    subjects: (Array.isArray(args.subjects) ? args.subjects : []).filter((item): item is string => typeof item === "string").map(item => item.trim()).filter(Boolean),
    product,
    scene,
    style,
    aspectRatio,
    negativePrompt,
  };
  return { ...base, prompt: finalizeImagePrompt(base), original, tool: "generate_image" };
}

/**
 * Calls the text model with the `generate_image` tool. The model writes the English prompt and
 * calls the tool; a validation error is returned to the model so it can fix the count or subject.
 */
export async function planImagePrompt(input: {
  svc: SupabaseClient;
  text: string;
  fetchImpl?: typeof fetch;
  maxAttempts?: number;
}): Promise<ImagePromptResult> {
  const original = input.text.trim();
  if (!original) return { ok: false, code: "PROMPT_FAILED", messageFa: IMAGE_PROMPT_FAILED_FA };
  if (mentionsFaceOrPerson(original)) return { ok: false, code: "FACE_NOT_ALLOWED", messageFa: IMAGE_FACE_FA };

  const model = await resolveAssistantModel(input.svc, { requireTools: false });
  if (!model.ok) return { ok: false, code: "MODEL_UNAVAILABLE", messageFa: model.error.message || IMAGE_PROMPT_FAILED_FA };

  const shape = detectImageRequestShape(original);
  const shapeNote = shape.expectedPeople !== null
    ? `Detected target: exactly ${shape.expectedPeople} people${shape.expectsProduct ? " and a product" : ""}.`
    : "Detected target: no specific headcount.";
  const messages: WireMessage[] = [
    { role: "system", content: `${IMAGE_PROMPT_SYSTEM}\n${shapeNote}` },
    { role: "user", content: original },
  ];
  const attempts = Math.min(Math.max(input.maxAttempts ?? 3, 1), 4);

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    let answer: Awaited<ReturnType<typeof callAssistantModel>>;
    try {
      answer = await callAssistantModel({
        svc: input.svc,
        target: model.value.target,
        messages,
        tools: [IMAGE_TOOL],
        maxTokens: 1_200,
        fetchImpl: input.fetchImpl,
      });
    } catch {
      return { ok: false, code: "MODEL_UNAVAILABLE", messageFa: IMAGE_PROMPT_FAILED_FA };
    }
    if (!answer.ok) {
      if (answer.error.code === "MODEL_TOOLS_UNSUPPORTED") {
        // A model without tool support still gets one chance to write strict JSON; the route
        // never sends raw Persian text to the image model.
        messages.push({ role: "user", content: "Return only JSON with fields: prompt (detailed English), subject_count, subjects (array), product, scene, style, aspect_ratio, negative_prompt." });
        continue;
      }
      return { ok: false, code: "MODEL_UNAVAILABLE", messageFa: IMAGE_PROMPT_FAILED_FA };
    }
    const call: ToolCall | undefined = answer.toolCalls.find(item => item.function.name === "generate_image");
    if (!call) {
      if (attempt === attempts - 1) break;
      messages.push(
        { role: "assistant", content: answer.content || "" },
        { role: "user", content: "Call the generate_image tool now. Do not answer with text." },
      );
      continue;
    }
    const args = parseArgs(call.function.arguments);
    const checked = validateImagePlan(args, original);
    if (checked.ok) {
      const plan = planFromArgs(args, original);
      if (plan) return { ok: true, plan, prompt: plan.prompt };
    }
    if (attempt === attempts - 1) break;
    messages.push(
      { role: "assistant", content: answer.content || "", tool_calls: [call] },
      { role: "tool", tool_call_id: call.id, name: "generate_image", content: JSON.stringify({ ok: false, error: checked.ok ? "invalid plan" : checked.error }) },
      { role: "user", content: `Call generate_image again and fix this error: ${checked.ok ? "invalid plan" : checked.error}. Keep the exact subject count and do not add people or objects the user did not ask for.` },
    );
  }
  return { ok: false, code: "PROMPT_FAILED", messageFa: IMAGE_PROMPT_FAILED_FA };
}
