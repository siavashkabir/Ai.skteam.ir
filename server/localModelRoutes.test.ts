import { describe, expect, it } from "vitest";
import { localModelTarget } from "./localModelRoutes";

describe("local model proxy target", () => {
  it("maps an MLC HuggingFace path to huggingface.co", () => {
    expect(localModelTarget("mlc-ai/Qwen2.5-0.5B-Instruct-q4f16_1-MLC/resolve/main/ndarray-cache.json"))
      .toBe("https://huggingface.co/mlc-ai/Qwen2.5-0.5B-Instruct-q4f16_1-MLC/resolve/main/ndarray-cache.json");
  });

  it("maps a GitHub MLC path to raw.githubusercontent.com", () => {
    expect(localModelTarget("gh/b/Qwen-0.5B-MLC/resolve/main/libs/qwen-webgpu.wasm"))
      .toBe("https://media.githubusercontent.com/media/b/Qwen-0.5B-MLC/main/libs/qwen-webgpu.wasm");
  });

  it("refuses traversal, other orgs and malformed github paths", () => {
    expect(localModelTarget("mlc-ai/../secret/resolve/main/x")).toBeNull();
    expect(localModelTarget("other-org/model/resolve/main/x")).toBeNull();
    expect(localModelTarget("gh/b/Qwen-0.5B-MLC/main/libs/x.wasm")).toBeNull();
    expect(localModelTarget("gh/b/Qwen-0.5B-MLC/resolve/main/")).toBeNull();
  });
});

import { afterEach, vi } from "vitest";
import { app } from "./worker";

afterEach(() => { vi.unstubAllGlobals(); });

describe("local model proxy route", () => {
  it("streams a 206 range answer and keeps content-range", async () => {
    const upstream = vi.fn(async () => new Response(new Uint8Array(1024), {
      status: 206,
      headers: { "content-type": "application/json", "content-range": "bytes 0-1023/102431", "content-length": "1024" },
    }));
    vi.stubGlobal("fetch", upstream);
    const response = await app.request("https://ai.skteam.ir/api/local-model/mlc-ai/Qwen2.5-0.5B-Instruct-q4f16_1-MLC/resolve/main/ndarray-cache.json", {
      headers: { Range: "bytes=0-1023" },
    });
    expect(response.status).toBe(206);
    expect(response.headers.get("content-range")).toBe("bytes 0-1023/102431");
    expect((await response.arrayBuffer()).byteLength).toBe(1024);
    expect(String(upstream.mock.calls[0][0])).toBe("https://huggingface.co/mlc-ai/Qwen2.5-0.5B-Instruct-q4f16_1-MLC/resolve/main/ndarray-cache.json");
  });

  it("refuses an unsafe path before calling upstream", async () => {
    const upstream = vi.fn();
    vi.stubGlobal("fetch", upstream);
    const response = await app.request("https://ai.skteam.ir/api/local-model/other-org/secret/resolve/main/key");
    expect(response.status).toBe(400);
    expect(upstream).not.toHaveBeenCalled();
  });
});
