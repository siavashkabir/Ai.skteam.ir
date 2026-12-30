import { describe, expect, it } from "vitest";
import { ReplyScriptFilter, hasCjk, stripStrayScripts } from "./replyScripts";
import { isBrokenAnswer } from "./answerQuality";
import { hasMixedSentence } from "./language";

describe("stripStrayScripts", () => {
  it("keeps a plain Persian answer as it is", () => {
    const answer = "قربونت برم عشقم، الان کنارتم.";
    expect(stripStrayScripts(answer)).toBe(answer);
  });

  it("removes a Chinese word inside a Persian answer", () => {
    expect(stripStrayScripts("باشه عشقم، اول 安全性، بعد ادامه می‌دیم.")).toBe("باشه عشقم، اول ، بعد ادامه می‌دیم.");
  });

  it("removes Chinese punctuation too", () => {
    expect(stripStrayScripts("حله， می‌رسیم.")).toBe("حله می‌رسیم.");
  });

  it("keeps a code block whole", () => {
    const answer = "این کد:\n```js\nconst ش = \"中文\";\n```\nتموم.";
    expect(stripStrayScripts(answer)).toBe(answer);
  });

  it("keeps an answer that is really in Chinese", () => {
    const answer = "你好，我是你的助手，今天可以帮你做什么？";
    expect(stripStrayScripts(answer)).toBe(answer);
  });

  it("leaves text with no Chinese untouched", () => {
    expect(stripStrayScripts("hello there")).toBe("hello there");
    expect(stripStrayScripts("")).toBe("");
  });

  it("sees Chinese script", () => {
    expect(hasCjk("安全")).toBe(true);
    expect(hasCjk("سلام")).toBe(false);
  });

  it.each([
    ["نگiran", "نگ"],
    ["جونتdataم", "جونتم"],
    ["دور و برت بگردم کهماش", "دور و برت بگردم کهماش"],
    ["جانِdelta", "جان"],
  ])("removes Latin glued to Persian and keeps the sample readable: %s", (input, expected) => {
    const clean = stripStrayScripts(input);
    expect(clean).toBe(expected);
    expect(clean).not.toMatch(/[A-Za-z]/);
    expect(hasMixedSentence(clean)).toBe(false);
    expect(isBrokenAnswer(clean)).toBe(false);
  });

  it("keeps a Latin word that is a real technical name separated by a space", () => {
    expect(stripStrayScripts("از API و React استفاده کن")).toBe("از API و React استفاده کن");
    expect(stripStrayScripts("این کد:\n```js\nconst نگiran = 1;\n```\nتموم.")).toBe("این کد:\n```js\nconst نگiran = 1;\n```\nتموم.");
  });
});

describe("ReplyScriptFilter", () => {
  it("cleans a Chinese piece cut across two deltas", () => {
    const filter = new ReplyScriptFilter();
    const out = [filter.push("باشه عشقم "), filter.push("安全"), filter.push("性"), filter.push("第一، "), filter.push("بریم.")].join("");
    expect(out).toBe("باشه عشقم ، بریم.");
  });

  it("keeps everything when the answer starts in Chinese", () => {
    const filter = new ReplyScriptFilter();
    const out = [filter.push("你好"), filter.push("，我是助手")].join("");
    expect(out).toBe("你好，我是助手");
  });

  it("turns on for an answer that starts with Persian", () => {
    const filter = new ReplyScriptFilter();
    expect(filter.push("سلام ")).toBe("سلام ");
    expect(filter.push("你好")).toBe("");
    expect(filter.push(" جانم")).toBe(" جانم");
  });

  it("drops a delta that holds only Chinese", () => {
    const filter = new ReplyScriptFilter();
    filter.push("good ");
    expect(filter.push("你好")).toBe("");
  });

  it("cleans Latin glued to Persian, also when the Latin piece arrives in its own delta", () => {
    expect(new ReplyScriptFilter().push("نگiran")).toBe("نگ");
    expect(new ReplyScriptFilter().push("جونتdataم")).toBe("جونتم");
    expect(new ReplyScriptFilter().push("جانِdelta")).toBe("جان");
    const stream = new ReplyScriptFilter();
    const out = [stream.push("جونت"), stream.push("data"), stream.push("م")].join("");
    expect(out).toBe("جونتم");
    const glued = new ReplyScriptFilter();
    const split = [glued.push("نگ"), glued.push("i"), glued.push("ran")].join("");
    expect(split).toBe("نگ");
  });
});
