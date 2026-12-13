import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import ChatMascot, { MOOD_EMOJI } from "./ChatMascot";
import type { MascotMood } from "@/lib/mascotMood";

const moods: MascotMood[] = ["idle", "greeting", "typing", "thinking", "ready", "laugh", "love", "shy", "refuse", "hush", "wow", "cry", "sleepy", "unknown", "awkward", "error", "lowcredit"];

describe("chat mascot", () => {
  it("has one emoji for every mood", () => {
    for (const mood of moods) expect(MOOD_EMOJI[mood]).toBeTruthy();
  });

  it("draws the character with the table line, both arms and the face bubble", () => {
    const html = renderToStaticMarkup(<ChatMascot mood="ready" language="fa" greetKey="chat-1" />);
    expect(html).toContain("sk-mascot-table");
    expect(html).toContain("sk-mascot-arm-left");
    expect(html).toContain("sk-mascot-arm-right");
    expect(html).toContain("sk-mascot-bubble");
    expect(html).toContain(MOOD_EMOJI.ready);
  });

  it("shows the greeting face when the chat opens", () => {
    const html = renderToStaticMarkup(<ChatMascot mood="idle" language="fa" greetKey="chat-2" />);
    expect(html).toContain("mood-greeting");
    expect(html).toContain(MOOD_EMOJI.greeting);
  });

  it("shows the sad face on an error and the sleepy face on low credits", () => {
    expect(renderToStaticMarkup(<ChatMascot mood="error" language="fa" />)).toContain(MOOD_EMOJI.error);
    expect(renderToStaticMarkup(<ChatMascot mood="lowcredit" language="fa" />)).toContain(MOOD_EMOJI.lowcredit);
  });
});
