import { readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import ChatMascot from "./ChatMascot";
import type { MascotMood } from "@/lib/mascotMood";

const moods: MascotMood[] = ["idle", "greeting", "typing", "thinking", "ready", "laugh", "love", "shy", "refuse", "hush", "wow", "cry", "sleepy", "unknown", "awkward", "error", "lowcredit"];

describe("chat mascot", () => {
  it("draws the character with the table line and both arms", () => {
    const html = renderToStaticMarkup(<ChatMascot mood="ready" language="fa" greetKey="chat-1" />);
    expect(html).toContain("sk-mascot-table");
    expect(html).toContain("sk-mascot-arm-left");
    expect(html).toContain("sk-mascot-arm-right");
  });

  it("puts the mood on the face and never in an emoji bubble", () => {
    for (const mood of moods) {
      const html = renderToStaticMarkup(<ChatMascot mood={mood} language="fa" greetKey={`k-${mood}`} />);
      // A fresh chat greets before the idle face, so `idle` shows `mood-greeting`.
      expect(html).toContain(mood === "idle" ? "mood-greeting" : `mood-${mood}`);
      expect(html).not.toContain("sk-mascot-bubble");
      // No emoji character and no heart symbol anywhere in the drawing.
      expect(/[\u{1F000}-\u{1FAFF}\u{2665}]/u.test(html)).toBe(false);
    }
  });

  it("shows the greeting face when the chat opens", () => {
    const html = renderToStaticMarkup(<ChatMascot mood="idle" language="fa" greetKey="chat-2" />);
    expect(html).toContain("mood-greeting");
  });

  it("has a face rule and a movement for each named mood", () => {
    const css = readFileSync(path.resolve(import.meta.dirname, "../../index.css"), "utf8");
    for (const mood of ["laugh", "wow", "shy", "refuse", "cry", "lowcredit", "thinking", "unknown"]) {
      expect(css).toContain(`.sk-mascot.mood-${mood}`);
      expect(css).toMatch(new RegExp(`\\.sk-mascot\\.mood-${mood} [^{]*\\{[^}]*animation`, "u"));
    }
    expect(css).not.toContain("sk-mascot-bubble");
  });
});
