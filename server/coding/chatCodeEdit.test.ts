import { describe, expect, it, vi } from "vitest";
import { fencedContent, filePathFromText, runChatCodeEdit } from "./chatCodeEdit";

describe("reading a code request", () => {
  it("finds the file path in a sentence", () => {
    expect(filePathFromText("این باگ را در server/chat.ts رفع کن")).toBe("server/chat.ts");
    expect(filePathFromText("اصلاح کن")).toBeNull();
  });

  it("takes the fenced block as the new file", () => {
    expect(fencedContent("```ts\nconst a = 1;\n```")).toBe("const a = 1;\n");
    expect(fencedContent("let b = 2;")).toBe("let b = 2;\n");
  });
});

/** A GitHub fake: file read, branch, commit, pull. No real network, no real commit. */
function fakeGithub(opts: { treeSha?: string; commitSha?: string; pullOk?: boolean } = {}) {
  const calls: string[] = [];
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? "GET"} ${url}`);
    if (url.includes("/contents/") && (!init || init.method === undefined)) {
      return new Response(JSON.stringify({ content: Buffer.from("const x = 1;\n").toString("base64"), encoding: "base64", sha: "file-sha" }), { status: 200 });
    }
    if (url.includes("/git/ref/heads/main")) return new Response(JSON.stringify({ object: { sha: opts.treeSha ?? "base-sha" } }), { status: 200 });
    if (url.endsWith("/git/refs")) return new Response(JSON.stringify({ object: { sha: "base-sha" } }), { status: 201 });
    if (url.includes("/contents/") && init?.method === "PUT") return new Response(JSON.stringify({ content: { sha: opts.commitSha ?? "commit-sha" } }), { status: 200 });
    if (url.endsWith("/pulls")) {
      return new Response(JSON.stringify({ html_url: opts.pullOk === false ? undefined : "https://github.com/o/r/pull/7" }), { status: opts.pullOk === false ? 403 : 201 });
    }
    return new Response("{}", { status: 404 });
  });
  return { fetcher, calls };
}

describe("chat code edit", () => {
  it("reads, branches, commits on the branch and opens a pull request", async () => {
    const { fetcher, calls } = fakeGithub();
    const result = await runChatCodeEdit({
      fetcher: fetcher as unknown as typeof fetch,
      token: "t", repo: "o/r", path: "server/chat.ts", request: "رفع باگ",
      branchName: "sk/chat-1",
      edit: async () => "```ts\nconst x = 2;\n```",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.files).toEqual(["server/chat.ts"]);
    expect(result.commitUrl).toContain("/commit/commit-sha");
    expect(result.pullUrl).toBe("https://github.com/o/r/pull/7");
    expect(calls.some(call => call.startsWith("POST") && call.endsWith("/git/refs"))).toBe(true);
    expect(calls.some(call => call.startsWith("PUT") && call.includes("/contents/server/chat.ts"))).toBe(true);
    expect(calls.some(call => call.startsWith("POST") && call.endsWith("/pulls"))).toBe(true);
    // Main is never the commit branch.
    expect(calls.some(call => call.includes("branch=main"))).toBe(false);
  });

  it("keeps the commit when a pull request is refused", async () => {
    const { fetcher } = fakeGithub({ pullOk: false });
    const result = await runChatCodeEdit({
      fetcher: fetcher as unknown as typeof fetch,
      token: "t", repo: "o/r", path: "server/chat.ts", request: "تغییر",
      branchName: "sk/chat-2",
      edit: async () => "const x = 3;\n",
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.pullUrl).toBeNull();
      expect(result.summary).toContain("Pull Request");
    }
  });

  it("stops with a Persian reason when the file does not exist", async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ message: "Not Found" }), { status: 404 }));
    const result = await runChatCodeEdit({
      fetcher: fetcher as unknown as typeof fetch,
      token: "t", repo: "o/r", path: "missing.ts", request: "تغییر",
      branchName: "sk/chat-3",
      edit: async () => "x",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe("FILE_NOT_FOUND");
      expect(result.detailFa).toContain("پیدا نشد");
    }
  });

  it("does not commit when the model returns the same text", async () => {
    const { fetcher, calls } = fakeGithub();
    const result = await runChatCodeEdit({
      fetcher: fetcher as unknown as typeof fetch,
      token: "t", repo: "o/r", path: "server/chat.ts", request: "تغییر",
      branchName: "sk/chat-4",
      edit: async () => "const x = 1;\n",
    });
    expect(result.ok).toBe(false);
    expect(calls.some(call => call.startsWith("PUT"))).toBe(false);
  });
});
