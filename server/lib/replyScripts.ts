/**
 * A Persian or English answer sometimes carries a stray Chinese word or two, or Chinese
 * punctuation, from the model. Such a piece is never part of the answer the member asked for, and
 * it must not reach the screen or the history. Code blocks are left alone.
 *
 * A whole answer that really is in Chinese stays as it is: the filter only turns on for an answer
 * that is mostly another script and has a few Chinese pieces inside it.
 */

const CJK = /[\u3000-\u303f\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef]/u;

/** One CJK character, for removal. Kept apart from `CJK` because a global regex keeps state. */
const CJK_ANY = /[\u3000-\u303f\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef]/gu;

const CODE_FENCE = /```[\s\S]*?```/gu;

function stripOutsideCode(text: string): string {
  const blocks: string[] = [];
  const masked = text.replace(CODE_FENCE, block => {
    blocks.push(block);
    return `\u0000${blocks.length - 1}\u0000`;
  });
  const clean = masked.replace(CJK_ANY, "");
  return clean.replace(/\u0000(\d+)\u0000/gu, (_match, index: string) => blocks[Number(index)] ?? "");
}

/** True when the text has Chinese script in it. */
export function hasCjk(text: string): boolean {
  return CJK.test(text);
}

/**
 * The answer with stray Chinese script removed, code blocks kept. When the answer is Chinese
 * throughout (more Chinese than anything else) it is returned unchanged.
 */
export function stripStrayScripts(text: string): string {
  if (!text || !hasCjk(text)) return text;
  const outside = text.replace(CODE_FENCE, " ");
  const cjkCount = (outside.match(CJK_ANY) ?? []).length;
  const otherLetters = (outside.replace(CJK_ANY, "").match(/\p{L}/gu) ?? []).length;
  if (cjkCount > otherLetters) return text;
  return stripOutsideCode(text);
}

/**
 * The same rule for a live stream, where a Chinese piece may be cut across two deltas.
 *
 * Nothing is held back: a delta with Chinese in it is cleaned as it arrives, and the filter
 * decides once, from the first real text, whether this answer is Chinese (keep everything) or
 * not (clean everything).
 */
export class ReplyScriptFilter {
  private mode: "unknown" | "clean" | "keep" = "unknown";

  push(delta: string): string {
    if (!delta) return "";
    if (this.mode === "keep") return delta;
    if (!hasCjk(delta)) {
      if (delta.trim()) this.mode = "clean";
      return delta;
    }
    if (this.mode === "unknown") {
      // The first real text decides: only Chinese so far means the answer is in Chinese.
      if (stripOutsideCode(delta).trim()) this.mode = "clean";
      else {
        this.mode = "keep";
        return delta;
      }
    }
    return stripOutsideCode(delta);
  }
}
