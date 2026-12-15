/**
 * The typing effect in the chat and on the sign-in card.
 *
 * The server streams an answer in pieces. The panel keeps a small queue and shows it a few
 * characters per tick, so the text looks typed instead of pasted. The rule is cheap on a phone:
 * at most `MAX_STEP` characters per frame area, and a still page when the user asked for
 * reduced motion.
 */

/** Never show more than this many characters in one tick, so a big chunk does not jump. */
export const MAX_STEP = 6;

/** How many characters one tick may add. Short queues go faster, so the end is not slow. */
export function nextStep(queueLength: number, reducedMotion: boolean): number {
  if (reducedMotion) return Math.max(queueLength, 1);
  if (queueLength <= 0) return 0;
  return Math.min(MAX_STEP, Math.max(1, Math.ceil(queueLength / 12)));
}

/** Splits the queue into the next piece and the rest, by whole characters (no broken emoji). */
export function splitStep(queue: string, count: number): { step: string; rest: string } {
  if (count <= 0) return { step: "", rest: queue };
  const chars = Array.from(queue);
  return { step: chars.slice(0, count).join(""), rest: chars.slice(count).join("") };
}

/** First `count` characters of the queue, never splitting a surrogate pair. */
export function takeChars(queue: string, count: number): string {
  if (count <= 0) return "";
  return Array.from(queue).slice(0, count).join("");
}

/** True when the browser asks for less motion. Safe on the server (tests, no window). */
export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; }
}
