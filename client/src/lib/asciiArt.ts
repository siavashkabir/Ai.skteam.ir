/**
 * Text drawn with keyboard signs: arrows, frames, trees, diagrams. Such a block must keep its
 * spaces and every line break, so the chat shows it in a fixed-width box with its own scrollbar.
 */
export function looksLikeAsciiArt(text: string): boolean {
  const lines = text.split(/\r?\n/).filter(line => line.trim().length > 0);
  if (lines.length < 2) return false;
  // A diagram has several lines built from symbols, not words.
  const drawn = lines.filter(line => {
    const trimmed = line.trim();
    if (trimmed.length < 3) return false;
    const symbols = (trimmed.match(/[|+\-_=/\\<>*^~[\]{}()#.:@`]/g) ?? []).length;
    const letters = (trimmed.match(/[A-Za-z\u0600-\u06FF0-9]/g) ?? []).length;
    return symbols >= 3 && symbols >= letters;
  });
  if (drawn.length >= 2) return true;
  // Box drawing and arrows alone are enough.
  const special = (text.match(/[┌┐└┘─│├┤┬┴┼╔╗╚╝═║╬▲▼◄►←→↑↓]/g) ?? []).length;
  return special >= 6;
}

/** Keeps each line exactly as typed: only trailing blank lines are dropped. */
export function asciiBlock(text: string): string {
  return text.replace(/\s+$/, "");
}
