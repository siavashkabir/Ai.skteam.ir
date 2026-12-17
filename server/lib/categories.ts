/**
 * ONE source of truth for the six groups a model can serve.
 * The panel chips, the routing chain, discovery and the health page all use these names.
 * A model may sit in more than one group; `category` on `ai_models` is only a hint.
 */
export const ROUTING_CATEGORIES = ["chat", "coding", "image", "video", "music", "voice"] as const;
export type RoutingCategory = (typeof ROUTING_CATEGORIES)[number];

/** Old single categories and capability words map onto the six groups. */
const ALIASES: Record<string, RoutingCategory> = {
  content: "chat",
  other: "chat",
  text: "chat",
  chat: "chat",
  coding: "coding",
  code: "coding",
  image: "image",
  "image-media": "image",
  "image.gen": "image",
  media: "video",
  video: "video",
  music: "music",
  "voice-music": "voice",
  voice: "voice",
  tts: "voice",
  audio: "voice",
};

export const isRoutingCategory = (value: unknown): value is RoutingCategory =>
  typeof value === "string" && (ROUTING_CATEGORIES as readonly string[]).includes(value);

/** Maps a legacy or unknown value to a routing group; null when it means nothing. */
export function normalizeCategory(value: unknown): RoutingCategory | null {
  if (typeof value !== "string") return null;
  const key = value.trim().toLowerCase();
  if (!key) return null;
  return ALIASES[key] ?? (isRoutingCategory(key) ? key : null);
}

const IMAGE = /(flux|sdxl|stable-diffusion|dall-e|imagen|image|pic|canvas)/;
const VIDEO = /(sora|veo|runway|kling|video|movie|clip)/;
const MUSIC = /(suno|lyria|musicgen|song|music|melody)/;
const VOICE = /(tts|whisper|audio|voice|speech|realtime|orpheus|playai|elevenlabs|kokoro|bark)/;
const CODING = /(codestral|coder|code|developer|deepseek-coder|qwen.*coder)/;
const OTHER = /(embed|embedding|rerank)/;

/** Guesses the group of a model from its name. Never returns "other": every model serves chat at worst. */
export function classifyModelName(name: string): RoutingCategory {
  const key = name.toLowerCase();
  if (OTHER.test(key)) return "chat";
  if (IMAGE.test(key)) return "image";
  if (VIDEO.test(key)) return "video";
  if (MUSIC.test(key)) return "music";
  if (VOICE.test(key)) return "voice";
  if (CODING.test(key)) return "coding";
  return "chat";
}

/**
 * Can this model be tested with a normal `/chat/completions` call?
 *
 * TTS/audio, image, video, music, embedding and batch models are real models, but a chat test
 * cannot judge them: they answer 400 or 404. They get a clear label instead of a fake failure.
 * The batch suffix (`:batch` on OpenRouter) is a separate endpoint, not a chat model.
 */
export function chatTestability(input: { name: string; category?: unknown }): { testable: boolean; reason: "NOT_CHAT_MODEL" | "BATCH_ENDPOINT" | null } {
  const key = String(input.name ?? "").toLowerCase();
  if (/:batch$/i.test(key) || /(^|[\/_-])batch([\/_-]|$)/i.test(key)) return { testable: false, reason: "BATCH_ENDPOINT" };
  // Guard, safety and moderation models only judge text; a chat request is not a fair test for them.
  if (/(embed|embedding|rerank|moderation|moderator|content[-_ ]?filter|prompt[-_ ]?guard|llama[-_ ]?guard|nemoguard|(^|[\/_-])guard([\/_-]|$)|guard[-_ ]?\d|safety[-_ ]?(?:guard|filter|moderator|model|check))/i.test(key)) return { testable: false, reason: "NOT_CHAT_MODEL" };
  const fromDb = normalizeCategory(input.category);
  if (fromDb && fromDb !== "chat" && fromDb !== "coding") return { testable: false, reason: "NOT_CHAT_MODEL" };
  const fromName = classifyModelName(input.name);
  if (fromName !== "chat" && fromName !== "coding") return { testable: false, reason: "NOT_CHAT_MODEL" };
  return { testable: true, reason: null };
}

/** Capability words a provider catalog may send (e.g. "text-to-image", "code", "tts"). */
export function categoryForCapability(capability: string): RoutingCategory | null {
  const key = capability.trim().toLowerCase();
  if (!key) return null;
  if (key.includes("code")) return "coding";
  if (key.includes("embed")) return null;
  if (key.includes("music") || key.includes("audio-generation")) return "music";
  if (key.includes("tts") || key.includes("speech") || key.includes("transcri") || key.includes("audio")) return "voice";
  if (key.includes("video")) return "video";
  if (key.includes("image") || key.includes("vision")) return "image";
  if (key.includes("chat") || key.includes("text")) return "chat";
  return null;
}

/** Groups listed by a model's capabilities; empty when the catalog gave none. */
export function categoriesForCapabilities(capabilities: unknown): RoutingCategory[] {
  if (!capabilities || typeof capabilities !== "object") return [];
  const found = new Set<RoutingCategory>();
  const walk = (value: unknown, depth: number) => {
    if (depth > 3 || value === null || value === undefined) return;
    if (typeof value === "string") {
      const group = categoryForCapability(value);
      if (group) found.add(group);
      return;
    }
    if (Array.isArray(value)) { for (const item of value) walk(item, depth + 1); return; }
    if (typeof value === "object") {
      for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
        // `{ "text-to-image": true }` counts; `{ "text-to-image": false }` does not.
        if (item === false || item === null) continue;
        walk(key, depth + 1);
        if (item !== true) walk(item, depth + 1);
      }
    }
  };
  walk(capabilities, 0);
  return [...found];
}

/** Groups for one catalog row: explicit categories win, then capabilities, then the name. */
export function resolveModelCategories(input: { name: string; categories?: unknown; capabilities?: unknown }): RoutingCategory[] {
  const listed = Array.isArray(input.categories)
    ? input.categories.map(normalizeCategory).filter((value): value is RoutingCategory => value !== null)
    : [];
  if (listed.length > 0) return [...new Set(listed)];
  const fromCapabilities = categoriesForCapabilities(input.capabilities);
  if (fromCapabilities.length > 0) return fromCapabilities;
  return [classifyModelName(input.name)];
}
