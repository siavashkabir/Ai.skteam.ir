import { describe, expect, it } from "vitest";
import { asciiBlock, looksLikeAsciiArt } from "./asciiArt";

const tree = `  root
   |
  +-- a
  +-- b`;

const box = `┌──────┐
│ test │
└──────┘`;

describe("ascii art in the chat", () => {
  it("recognises a drawn shape, not a normal paragraph", () => {
    expect(looksLikeAsciiArt(tree)).toBe(true);
    expect(looksLikeAsciiArt(box)).toBe(true);
    expect(looksLikeAsciiArt("سلام، حالت چطور است؟\nامروز هوا خوب است.")).toBe(false);
    expect(looksLikeAsciiArt("یک خط")).toBe(false);
  });

  it("keeps every line and every space", () => {
    expect(asciiBlock(`${tree}\n\n`)).toBe(tree);
    expect(asciiBlock("  a  b\n  c  d").split("\n")[0]).toBe("  a  b");
  });
});
