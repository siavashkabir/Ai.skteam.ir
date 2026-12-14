import { readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import RobotAvatar from "./RobotAvatar";
import { Avatar } from "@/components/account/ProfileAvatar";

describe("robot avatar", () => {
  it("draws the white robot with the blue glowing eyes", () => {
    const html = renderToStaticMarkup(<RobotAvatar size={44} />);
    expect(html).toContain("sk-robot-avatar");
    expect(html).toContain("#6ff2ff");
    expect(html).toContain('stop-color="#ffffff"');
    // No green from the old cube and no emoji.
    expect(html).not.toContain("#23a06a");
    expect(/[\u{1F000}-\u{1FAFF}]/u.test(html)).toBe(false);
  });

  it("is the default avatar when the account has no picture", () => {
    const html = renderToStaticMarkup(<Avatar fileId={null} name="سیاوش" size={40} />);
    expect(html).toContain("sk-robot-avatar");
    expect(html).not.toContain("سیاوش");
  });

  it("keeps a real picture on top of the robot base", () => {
    const html = renderToStaticMarkup(<Avatar fileId="file-1" name="سیاوش" size={40} />);
    // The robot is only the base layer; the picture replaces it as soon as its link is ready.
    expect(html).not.toContain("سیاوش");
    const css = readFileSync(path.resolve(import.meta.dirname, "../../index.css"), "utf8");
    expect(css).toContain(".sk-avatar img { width: 100%; height: 100%; object-fit: cover; object-position: center; display: block; }");
  });

  it("keeps the header picture a square circle that never stretches", () => {
    const css = readFileSync(path.resolve(import.meta.dirname, "../../index.css"), "utf8");
    const block = css.slice(css.indexOf(".top-avatar {\n  display: inline-grid"));
    const rule = block.slice(0, block.indexOf("}"));
    expect(rule).toContain("width: 44px");
    expect(rule).toContain("height: 44px");
    expect(rule).toContain("aspect-ratio: 1 / 1");
    expect(rule).toContain("border-radius: 50%");
    expect(css).toContain(".top-avatar .sk-avatar img { width: 100%; height: 100%; object-fit: cover;");
  });
});
