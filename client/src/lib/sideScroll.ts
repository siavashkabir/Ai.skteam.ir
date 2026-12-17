/** Remembers the vertical scroll of each sidebar tab, so returning to a tab lands where it was. */
export type ScrollStorage = Pick<Storage, "getItem" | "setItem">;

export const SIDE_SCROLL_PREFIX = "skc-side-scroll:";

export function sideScrollKey(tab: string): string {
  return `${SIDE_SCROLL_PREFIX}${tab}`;
}

/** A saved scroll position, or 0 for a missing, bad or negative value. */
export function readSideScroll(storage: ScrollStorage | null | undefined, tab: string): number {
  try {
    const value = Number(storage?.getItem(sideScrollKey(tab)) ?? 0);
    return Number.isFinite(value) && value > 0 ? value : 0;
  } catch {
    return 0;
  }
}

export function saveSideScroll(storage: ScrollStorage | null | undefined, tab: string, top: number): void {
  try {
    storage?.setItem(sideScrollKey(tab), String(Math.max(0, Math.round(top))));
  } catch {
    /* private mode or full storage: the list still scrolls, only the memory is lost */
  }
}
