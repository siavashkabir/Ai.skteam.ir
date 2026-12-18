/**
 * Scroll and text memory for the panel: one key per page (and per admin tab), and one chat draft
 * per role. Pure helpers so a test can prove the keys and restore rules without a browser.
 */
export type KeyValueStorage = Pick<Storage, "getItem" | "setItem">;

export const PAGE_SCROLL_PREFIX = "sk-scroll:";
const CHAT_DRAFT_PREFIX = "sk-chat-draft:";

/** The key of one page; an admin tab has its own key so members and models do not share a place. */
export function pageScrollKey(view: string, tab?: string | null): string {
  const cleanView = view.replace(/^#\/?/, "");
  const cleanTab = typeof tab === "string" ? tab.trim() : "";
  return `${PAGE_SCROLL_PREFIX}${cleanView}${cleanTab ? `:${cleanTab}` : ""}`;
}

export function readScrollTop(storage: KeyValueStorage | null | undefined, key: string): number {
  try {
    const value = Number(storage?.getItem(key) ?? 0);
    return Number.isFinite(value) && value > 0 ? value : 0;
  } catch {
    return 0;
  }
}

export function saveScrollTop(storage: KeyValueStorage | null | undefined, key: string, top: number): void {
  try {
    storage?.setItem(key, String(Math.max(0, Math.round(top))));
  } catch {
    /* private mode or full storage: scrolling still works, only the memory is lost */
  }
}

export type ChatRole = "owner" | "admin" | "member";

export function chatRoleOf(isAdmin: boolean, isOwner: boolean): ChatRole {
  if (isOwner) return "owner";
  if (isAdmin) return "admin";
  return "member";
}

/** Each role keeps its own half-written chat text. */
export function chatDraftKey(role: ChatRole): string {
  return `${CHAT_DRAFT_PREFIX}${role}`;
}

export function readChatDraft(storage: KeyValueStorage | null | undefined, role: ChatRole): string {
  try {
    return storage?.getItem(chatDraftKey(role)) ?? "";
  } catch {
    return "";
  }
}

export function saveChatDraft(storage: KeyValueStorage | null | undefined, role: ChatRole, text: string): void {
  try {
    storage?.setItem(chatDraftKey(role), text);
  } catch {
    /* private mode */
  }
}
