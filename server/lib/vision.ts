/**
 * Which chat models can read a picture.
 *
 * A model that only writes text must never be handed an image: it answers \"I cannot see pictures\"
 * or something vague. The panel checks the chain first and puts a vision model in front, or says
 * clearly that the panel has no vision model.
 */
const VISION_NAME = /(vision|llava|pixtral|internvl|molmo|qwen[\d.]*-?vl|gpt-4o|gpt-4\.1|gpt-5|gemini|claude-3|claude-4|claude-sonnet|claude-opus|llama-3\.2-(11|90)b|llama-4|mistral-small|phi-3\.5-vision|phi-4-multimodal)/i;

/** A capability list may name an image input, e.g. `{ input: ["text", "image"] }`. */
export function capabilitySaysImage(capabilities: unknown): boolean {
  if (!capabilities || typeof capabilities !== "object") return false;
  const text = JSON.stringify(capabilities).toLowerCase();
  if (!text.includes("image")) return false;
  // Text-to-image generation is not image input.
  if (text.includes("text-to-image") || text.includes("image-generation")) return false;
  return /(image[_-]?(input|understanding|vision)|vision|multimodal|"image")/.test(text);
}

export function isVisionCapable(name: string, capabilities?: unknown): boolean {
  if (VISION_NAME.test(name)) return true;
  return capabilitySaysImage(capabilities);
}

/**
 * The chain with vision models first, keeping the owner's order inside each group. Returns the
 * same chain when every model already reads images.
 */
export function orderVisionFirst<T extends { model: string }>(chain: T[], visionModels: Set<string>): T[] {
  return [...chain.filter(target => visionModels.has(target.model)), ...chain.filter(target => !visionModels.has(target.model))];
}

export const MODEL_CANNOT_READ_IMAGE_FA =
  "این مدل عکس را نمی‌خواند و مدل بینایی هم در پنل آماده نیست. به مدیر بگو یک مدل بینایی فعال کند، یا عکس را بردار و دوباره بفرست.";

/** Higher score means a stronger preference when the chain has no vision model yet. */
export function visionPriority(model: string): number {
  const name = model.toLowerCase();
  if (/^gemini-3\.1-flash-lite$/.test(name)) return 120;
  if (/^gemini-3\.5-flash-lite$/.test(name)) return 110;
  if (/gemini-3\.1-flash-lite|gemini-3\.5-flash/.test(name)) return 100;
  if (/gemini/.test(name)) return 90;
  if (/gpt-4o|gpt-4\.1|gpt-5/.test(name)) return 80;
  if (/claude-(3|4|sonnet|opus)/.test(name)) return 70;
  if (/vision|vl|multimodal/.test(name)) return 60;
  return 50;
}

/**
 * Builds the chain for an image turn: vision models already in the chain first (owner order),
 * then other enabled vision models, then the text-only models as a last resort.
 */
export function buildVisionChain<T extends { providerId: string; model: string }>(chain: T[], visionTargets: T[]): T[] {
  const key = (target: T) => `${target.providerId}|${target.model}`;
  const seen = new Set<string>();
  const unique = (list: T[]) => list.filter(target => {
    const id = key(target);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  const visionKeys = new Set(visionTargets.map(key));
  const inChainVision = chain.filter(target => visionKeys.has(key(target)));
  const chainKeys = new Set(chain.map(key));
  const extra = visionTargets
    .filter(target => !chainKeys.has(key(target)))
    .map((target, index) => ({ target, index }))
    .sort((a, b) => visionPriority(b.target.model) - visionPriority(a.target.model) || a.index - b.index)
    .map(row => row.target);
  const rest = chain.filter(target => !visionKeys.has(key(target)));
  return unique([...inChainVision, ...extra, ...rest]);
}
