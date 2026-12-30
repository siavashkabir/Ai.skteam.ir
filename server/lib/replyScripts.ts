/**
 * A Persian or English answer sometimes carries a stray Chinese word or two, Chinese
 * punctuation, or Latin letters glued to a Persian word (like «جونتdataم»). Such a piece is never
 * part of the answer the member asked for, and it must not reach the screen or the history.
 * Code blocks are left alone.
 *
 * A whole answer that really is in Chinese stays as it is: the filter only turns on for an answer
 * that is mostly another script and has a few Chinese pieces inside it.
 */

const CJK = /[\u3000-\u303f\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef]/u;

/** One CJK character, for removal. Kept apart from `CJK` because a global regex keeps state. */
const CJK_ANY = /[\u3000-\u303f\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef]/gu;

/** Persian/Arabic letters and their diacritics (the range also covers «جانِdelta»). */
const PERSIAN_RANGE = /[\u0600-\u06ff]/u;

/** Latin letters A-Z and common Latin accents, but not digits or Persian letters. */
const LATIN_RUN = "[A-Za-z\\u00C0-\\u024F]+";
const LATIN_AT_START = new RegExp(`^${LATIN_RUN}`, "u");

/** A Latin run directly before or after a Persian letter is glued noise, not a technical name. */
const GLUED_LATIN_ANY = new RegExp(`(?<=[\\u0600-\\u06ff])${LATIN_RUN}|${LATIN_RUN}(?=[\\u0600-\\u06ff])`, "gu");
const DANGLING_MARK = /[\u064B-\u065F]+/gu;
const TRAILING_MARK = /[\u064B-\u065F]+$/u;

const CODE_FENCE = /```[\s\S]*?```/gu;

function cleanDanglingMarks(text: string): string {
  return text
    .replace(/(^|[\s،,.!?؟:؛])[\u064B-\u065F]+/gu, "$1")
    // A mark left right before punctuation belonged to the removed glued Latin word (جانِdelta.).
    .replace(/[\u064B-\u065F]+(?=[،,.!?؟:؛])/gu, "")
    .replace(TRAILING_MARK, "");
}

function stripGluedLatin(text: string, previousChar = ""): { text: string; changed: boolean } {
  let clean = text;
  clean = clean.replace(GLUED_LATIN_ANY, "");
  if (PERSIAN_RANGE.test(previousChar) && LATIN_AT_START.test(clean)) {
    clean = clean.replace(LATIN_AT_START, "");
  }
  const changed = clean !== text;
  if (changed) clean = cleanDanglingMarks(clean);
  return { text: clean, changed };
}

function stripOutsideCode(text: string): string {
  const blocks: string[] = [];
  const masked = text.replace(CODE_FENCE, block => {
    blocks.push(block);
    return `\u0000${blocks.length - 1}\u0000`;
  });
  let clean = masked.replace(CJK_ANY, "");
  clean = stripGluedLatin(clean).text;
  return clean.replace(/\u0000(\d+)\u0000/gu, (_match, index: string) => blocks[Number(index)] ?? "");
}

/** True when the text has Chinese script in it. */
export function hasCjk(text: string): boolean {
  return CJK.test(text);
}

/** True when a Latin word is glued to a Persian letter (for example «نگiran» or «جانِdelta»). */
export function hasGluedLatin(text: string): boolean {
  if (!text || !PERSIAN_RANGE.test(text)) return false;
  const masked = text.replace(CODE_FENCE, " ");
  GLUED_LATIN_ANY.lastIndex = 0;
  return GLUED_LATIN_ANY.test(masked);
}

/**
 * The answer with stray Chinese script and Latin pieces glued to Persian removed, code blocks
 * kept. When the answer is Chinese throughout (more Chinese than anything else) it is returned
 * unchanged (except that glued Latin noise is still removed outside code).
 */
export function stripStrayScripts(text: string): string {
  if (!text) return text;
  if (hasCjk(text)) {
    const outside = text.replace(CODE_FENCE, " ");
    const cjkCount = (outside.match(CJK_ANY) ?? []).length;
    const otherLetters = (outside.replace(CJK_ANY, "").match(/\p{L}/gu) ?? []).length;
    if (cjkCount > otherLetters) return text;
  }
  return stripOutsideCode(text);
}

/**
 * The same rule for a live stream, where a Chinese piece or a glued Latin word may be cut across
 * two deltas.
 *
 * Nothing is held back: a delta with Chinese in it is cleaned as it arrives, and the filter
 * decides once, from the first real text, whether this answer is Chinese (keep everything) or
 * not (clean everything). For Latin, the last emitted character is remembered so a Latin delta
 * that arrives right after a Persian letter is dropped as glued noise.
 */
export class ReplyScriptFilter {
  private mode: "unknown" | "clean" | "keep" = "unknown";
  private lastChar = "";

  push(delta: string): string {
    if (!delta) return "";
    if (this.mode === "keep") return delta;
    let work = delta;
    if (hasCjk(work)) {
      if (this.mode === "unknown") {
        // The first real text decides: only Chinese so far means the answer is in Chinese.
        if (stripOutsideCode(work).trim()) this.mode = "clean";
        else {
          this.mode = "keep";
          return work;
        }
      }
      work = stripOutsideCode(work);
    } else {
      if (work.trim() && this.mode === "unknown") this.mode = "clean";
      work = stripGluedLatin(work, this.lastChar).text;
    }
    if (work) this.lastChar = work[work.length - 1];
    return work;
  }
}
