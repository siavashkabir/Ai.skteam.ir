import { afterEach, describe, expect, it, vi } from "vitest";
import { downloadBlobWeb, saveOrShare } from "./saveOrShare";

describe("saveOrShare", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("uses a browser download on the web", async () => {
    const click = vi.fn();
    const remove = vi.fn();
    const link = { href: "", download: "", click, remove } as unknown as HTMLAnchorElement;
    vi.stubGlobal("URL", { createObjectURL: vi.fn(() => "blob:test"), revokeObjectURL: vi.fn() });
    vi.stubGlobal("document", {
      createElement: vi.fn(() => link),
      body: { appendChild: vi.fn() },
    });

    const result = await saveOrShare(new Blob(["hello"]), "chat.md");

    expect(result).toBe("downloaded");
    expect(link.download).toBe("chat.md");
    expect(click).toHaveBeenCalledOnce();
  });

  it("downloads without the native plugins", () => {
    vi.stubGlobal("URL", { createObjectURL: () => "blob:test", revokeObjectURL: () => {} });
    vi.stubGlobal("document", {
      createElement: () => ({ href: "", download: "", click: () => {}, remove: () => {} }),
      body: { appendChild: () => {} },
    });
    expect(() => downloadBlobWeb(new Blob(["x"]), "a.txt")).not.toThrow();
  });
});
