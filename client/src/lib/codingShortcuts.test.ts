import { describe, expect, it } from "vitest";
import { SHORTCUTS, shortcutFor } from "./codingShortcuts";

describe("panel shortcuts", () => {
  it("maps every listed shortcut to its action", () => {
    expect(shortcutFor({ key: "b", ctrlKey: true })).toBe("toggleSidebar");
    expect(shortcutFor({ key: "`", ctrlKey: true })).toBe("toggleTerminal");
    expect(shortcutFor({ key: "k", ctrlKey: true })).toBe("openSearch");
    expect(shortcutFor({ key: "K", ctrlKey: true })).toBe("openSearch");
    expect(shortcutFor({ key: "f", ctrlKey: true })).toBe("focusChatSearch");
    expect(shortcutFor({ key: "E", ctrlKey: true, shiftKey: true })).toBe("toggleFiles");
    expect(shortcutFor({ key: "/", ctrlKey: true })).toBe("help");
    expect(shortcutFor({ key: "n", ctrlKey: true, shiftKey: true, altKey: true })).toBe("newChat");
    expect(shortcutFor({ key: ".", ctrlKey: true })).toBe("stop");
  });

  it("accepts Meta on a Mac and ignores a plain key", () => {
    expect(shortcutFor({ key: "b", metaKey: true })).toBe("toggleSidebar");
    expect(shortcutFor({ key: "b" })).toBeNull();
    expect(shortcutFor({ key: "x", ctrlKey: true })).toBeNull();
  });

  it("has exactly the eight shortcuts the panel promises", () => {
    expect(SHORTCUTS.map(item => item.keys)).toEqual(["Ctrl+B", "Ctrl+`", "Ctrl+K", "Ctrl+Shift+F", "Ctrl+F", "Ctrl+Shift+E", "Ctrl+/", "Ctrl+Alt+N", "Ctrl+."]);
    expect(new Set(SHORTCUTS.map(item => item.event)).size).toBe(SHORTCUTS.length);
  });
});
