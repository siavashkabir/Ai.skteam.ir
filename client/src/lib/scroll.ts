/**
 * Chat scroll rule: follow a new message only while the reader is near the end. A reader who went
 * up to read an old answer keeps their place. Pure, so a test can hold it still.
 */
export type ScrollBox = { scrollTop: number; scrollHeight: number; clientHeight: number };

/** True when the last message is visible, within `threshold` pixels of the end. */
export function isNearBottom(box: ScrollBox, threshold = 80): boolean {
  const distance = box.scrollHeight - box.scrollTop - box.clientHeight;
  return distance <= Math.max(threshold, 0);
}

/** A quota card is scrolled into view only when part of it is outside the window. */
export function needsScrollIntoView(rect: { top: number; bottom: number }, viewportHeight: number): boolean {
  return rect.top < 0 || rect.bottom > viewportHeight;
}
