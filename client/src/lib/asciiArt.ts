// Persian/Arabic text is never a diagram: it must keep normal right-to-left rendering.
const PERSIAN = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
// Markdown formatting and lists are normal answers, not drawn shapes.
const MARKDOWN = /\*\*|__|```|^#{1,6}\s|^\s*[-*+]\s+\S|^\s*\d+[.)]\s+\S|\]\([^)]*\)|^\s*\|?\s*:?-{3,}:?\s*\|/m;
const DRAW_CHARS = /[|+\-_=/\\<>*^~[\]{}()#.:@`─│┌┐└┘├┤┬┴┼╔╗╚╝═║╬▲▼◄►←→↑↓]/;
const BOX_CHARS = /[┌┐└┘─│├┤┬┴┼╔╗╚╝═║╬▲▼◄►←→↑↓]/g;

/**
 * Text drawn with keyboard signs: arrows, frames, trees, diagrams. Such a block must keep its
 * spaces and every line break, so the chat shows it in a fixed-width box with its own scrollbar.
 * Persian text and markdown are never a diagram, even with long lines and many symbols.
 */
export function looksLikeAsciiArt(text: string): boolean {
  if (!text || PERSIAN.test(text) || MARKDOWN.test(text)) return false;
  const lines = text.split(/\r?\n/).filter(line => line.trim().length > 0);
  if (lines.length < 2) return false;
  // Box drawing and arrows alone are enough, but the lines must stay short like a drawing.
  const special = (text.match(BOX_CHARS) ?? []).length;
  if (special >= 6 && lines.every(line => line.length <= 120)) return true;
  // A diagram has several lines built from symbols, not words.
  const drawn = lines.filter(line => {
    const trimmed = line.trim();
    if (trimmed.length < 3) return false;
    const symbols = (trimmed.match(new RegExp(DRAW_CHARS.source, "g")) ?? []).length;
    const letters = (trimmed.match(/[A-Za-z0-9]/g) ?? []).length;
    return symbols >= 3 && symbols >= letters;
  });
  if (drawn.length < 2) return false;
  if (drawn.length / lines.length < 0.5) return false;
  if (!lines.every(line => line.length <= 120)) return false;
  // Most of the whole block must be symbols, not prose around a few dashes.
  const totalSymbols = (text.match(new RegExp(DRAW_CHARS.source, "g")) ?? []).length;
  const totalLetters = (text.match(/[A-Za-z0-9]/g) ?? []).length;
  return totalSymbols >= 6 && totalSymbols >= totalLetters;
}

/** Keeps each line exactly as typed: only trailing blank lines are dropped. */
export function asciiBlock(text: string): string {
  return text.replace(/\s+$/, "");
}
