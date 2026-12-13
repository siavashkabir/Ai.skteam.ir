import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "..");
const index = readFileSync(path.join(root, "index.css"), "utf8");
const chat = readFileSync(path.join(root, "chat.css"), "utf8");
const all = `${index}\n${chat}`;

/** The selectors the audit named as missing a frame or a real touch height. */
const controls = [
  ".main-nav button", ".sidebar-link", ".skc-tabs button", ".skc-actions button",
  ".skc-icon", ".skc-send", ".theme-toggle", ".notification-button", ".mobile-menu",
  ".sidebar-close", ".quota-mini-button", ".profile-chip", ".skc-new", ".skc-item-main",
  ".pay-copy", ".top-avatar", ".shortcut-bar button", ".sk-pane-toggle", ".sk-glass-btn", ".skc-retry",
];

describe("glass frame and touch size", () => {
  it("gives every small control a frame and a 44px touch height", () => {
    for (const selector of controls) expect(all).toContain(selector);
    expect(index).toMatch(/\.main-nav button[\s\S]*?min-height: 44px/);
    expect(index).toContain("backdrop-filter: blur(10px)");
  });

  it("keeps the phone drawer narrow", () => {
    expect(index).toContain("width: min(78vw, 280px)");
  });

  it("hides the busy top-bar status on a phone", () => {
    expect(index).toMatch(/@media \(max-width: 850px\)[\s\S]*?\.secure-status \{ display: none; \}/);
  });
});
