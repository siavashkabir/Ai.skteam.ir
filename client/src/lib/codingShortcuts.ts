/**
 * The one source of truth for the panel shortcuts.
 *
 * A key event becomes an action id. The page that can do the action listens for the matching
 * window event, so the same shortcut works from the coding page, the chat page and the bottom bar.
 */
export type ShortcutAction =
  | "toggleSidebar"
  | "toggleTerminal"
  | "openSearch"
  | "focusSearch"
  | "focusChatSearch"
  | "toggleFiles"
  | "help"
  | "newChat"
  | "stop";

export type ShortcutEvent = {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
};

export type ShortcutDefinition = {
  action: ShortcutAction;
  keys: string;
  label: string;
  /** The window event that performs the action. */
  event: string;
};

export const SHORTCUTS: ShortcutDefinition[] = [
  { action: "toggleSidebar", keys: "Ctrl+B", label: "نوار کنار", event: "sk-toggle-sidebar" },
  { action: "toggleTerminal", keys: "Ctrl+`", label: "ترمینال", event: "sk-toggle-terminal" },
  { action: "openSearch", keys: "Ctrl+K", label: "جستجوی سراسری", event: "sk-open-global-search" },
  { action: "focusSearch", keys: "Ctrl+Shift+F", label: "جستجو در همین صفحه", event: "sk-focus-search" },
  { action: "focusChatSearch", keys: "Ctrl+F", label: "جستجو در چت", event: "sk-focus-chat-search" },
  { action: "toggleFiles", keys: "Ctrl+Shift+E", label: "فایل‌ها", event: "sk-toggle-files" },
  { action: "help", keys: "Ctrl+/", label: "راهنمای میان‌برها", event: "sk-shortcuts-help" },
  { action: "newChat", keys: "Ctrl+Alt+N", label: "گفتگوی تازه", event: "sk-new-chat" },
  { action: "stop", keys: "Ctrl+.", label: "توقف", event: "sk-stop-work" },
];

/** The action for this key event, or null. Ctrl and Meta (Mac) are the same. */
export function shortcutFor(event: ShortcutEvent): ShortcutAction | null {
  if (!event.ctrlKey && !event.metaKey) return null;
  const key = event.key.toLowerCase();
  const shift = event.shiftKey === true;
  const alt = event.altKey === true;
  if (key === "b" && !shift && !alt) return "toggleSidebar";
  if (key === "`" && !shift && !alt) return "toggleTerminal";
  if (key === "k" && !shift && !alt) return "openSearch";
  if (key === "f" && shift && !alt) return "focusSearch";
  if (key === "f" && !shift && !alt) return "focusChatSearch";
  if (key === "e" && shift && !alt) return "toggleFiles";
  if (key === "/" && !shift && !alt) return "help";
  if (key === "n" && shift && alt) return "newChat";
  if (key === "." && !shift && !alt) return "stop";
  return null;
}

/** Fires the event of that action. Returns false when the action is unknown. */
export function runShortcut(action: ShortcutAction): boolean {
  const found = SHORTCUTS.find(item => item.action === action);
  if (!found) return false;
  window.dispatchEvent(new Event(found.event));
  return true;
}

/** The key name used by the panel, for the help list. */
export const shortcutHelp = SHORTCUTS.map(item => ({ keys: item.keys, label: item.label }));
