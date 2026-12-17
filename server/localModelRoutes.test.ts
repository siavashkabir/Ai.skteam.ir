import { afterEach, describe, expect, it, vi } from "vitest";
import { allowedHfUrl, localModelTarget } from "./localModelRoutes";
import { app } from "./worker";

afterEach(() => { vi.unstubAllGlobals(); });

describe("local model proxy target", () => {
  it("maps an MLC HuggingFace path to huggingface.co", () => {
    expect(localModelTarget("mlc-ai/Qwen2.5-0.5B-Instruct-q4f16_1-MLC/resolve/main/ndarray-cache.json"))
      .toBe("https://huggingface.co/mlc-ai/Qwen2.5-0.5B-Instruct-q4f16_1-MLC/resolve/main/ndarray-cache.json");
  });

  it("maps a bare known WebLLM model id to the mlc-ai repo", () => {
    expect(localModelTarget("Qwen2.5-0.5B-Instruct-q4f16_1-MLC/resolve/main/mlc-chat-config.json"))
      .toBe("https://huggingface.co/mlc-ai/Qwen2.5-0.5B-Instruct-q4f16_1-MLC/resolve/main/mlc-chat-config.json");
    expect(localModelTarget("Llama-3.2-1B-Instruct-q4f16_1-MLC/resolve/main/tokenizer.json"))
      .toBe("https://huggingface.co/mlc-ai/Llama-3.2-1B-Instruct-q4f16_1-MLC/resolve/main/tokenizer.json");
    expect(localModelTarget("Qwen2.5-0.5B-Instruct-q4f32_1-MLC/resolve/main/ndarray-cache.json"))
      .toBe("https://huggingface.co/mlc-ai/Qwen2.5-0.5B-Instruct-q4f32_1-MLC/resolve/main/ndarray-cache.json");
    expect(localModelTarget("SmolLM2-360M-Instruct-q4f32_1-MLC/resolve/main/ndarray-cache.json"))
      .toBe("https://huggingface.co/mlc-ai/SmolLM2-360M-Instruct-q4f32_1-MLC/resolve/main/ndarray-cache.json");
  });

  it("accepts an allowed ?url= for Qwen base config and mlc-ai model files", () => {
    expect(localModelTarget("", "https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct/resolve/main/config.json"))
      .toBe("https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct/resolve/main/config.json");
    expect(allowedHfUrl("https://huggingface.co/mlc-ai/Qwen2.5-0.5B-Instruct-q4f16_1-MLC/resolve/main/ndarray-cache.json"))
      .toBe("https://huggingface.co/mlc-ai/Qwen2.5-0.5B-Instruct-q4f16_1-MLC/resolve/main/ndarray-cache.json");
  });

  it("refuses other hosts, other orgs and foreign URLs", () => {
    expect(allowedHfUrl("https://example.com/Qwen/Qwen2.5-0.5B-Instruct/resolve/main/config.json")).toBeNull();
    expect(allowedHfUrl("http://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct/resolve/main/config.json")).toBeNull();
    expect(allowedHfUrl("https://huggingface.co/evil/secret/resolve/main/config.json")).toBeNull();
    expect(localModelTarget("", "https://evil.test/secret")).toBeNull();
  });

  it("maps a GitHub MLC path to media.githubusercontent.com", () => {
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

  it("serves the ?url= form for the Qwen config file", async () => {
    const upstream = vi.fn(async () => new Response("{}", { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", upstream);
    const response = await app.request("https://ai.skteam.ir/api/local-model?url=https%3A%2F%2Fhuggingface.co%2FQwen%2FQwen2.5-0.5B-Instruct%2Fresolve%2Fmain%2Fconfig.json");
    expect(response.status).toBe(200);
    expect(String(upstream.mock.calls[0][0])).toBe("https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct/resolve/main/config.json");
  });

  it("refuses an unsafe path before calling upstream", async () => {
    const upstream = vi.fn();
    vi.stubGlobal("fetch", upstream);
    const response = await app.request("https://ai.skteam.ir/api/local-model/other-org/secret/resolve/main/key");
    expect(response.status).toBe(400);
    expect((await response.json()).error).toBe("MODEL_PATH_NOT_ALLOWED");
    expect(upstream).not.toHaveBeenCalled();
  });

  it("asks for a model path when the proxy route is called bare", async () => {
    const response = await app.request("https://ai.skteam.ir/api/local-model");
    expect(response.status).toBe(400);
    expect((await response.json()).error).toBe("MODEL_PATH_REQUIRED");
  });

  it("reports a missing upstream file as 404, not a generic failure", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("Entry not found", { status: 404 })));
    const response = await app.request("https://ai.skteam.ir/api/local-model/mlc-ai/Qwen2.5-0.5B-Instruct-q4f16_1-MLC/resolve/main/missing.bin");
    expect(response.status).toBe(404);
    expect((await response.json()).error).toBe("MODEL_FILE_NOT_FOUND");
  });

  it("reports denied upstream access as 403", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("Forbidden", { status: 403 })));
    const response = await app.request("https://ai.skteam.ir/api/local-model/mlc-ai/Qwen2.5-0.5B-Instruct-q4f16_1-MLC/resolve/main/x.bin");
    expect(response.status).toBe(403);
    expect((await response.json()).error).toBe("MODEL_SOURCE_DENIED");
  });

  it("adds content-length on HEAD from a one-byte GET probe when upstream omits it", async () => {
    const upstream = vi.fn(async (_input: unknown, init?: { method?: string }) => {
      if (init?.method === "HEAD") return new Response(null, { status: 200, headers: { "content-type": "text/plain" } });
      return new Response(new Uint8Array(1), { status: 206, headers: { "content-range": "bytes 0-0/2041", "content-length": "1" } });
    });
    vi.stubGlobal("fetch", upstream);
    const response = await app.request("https://ai.skteam.ir/api/local-model/Qwen2.5-0.5B-Instruct-q4f16_1-MLC/resolve/main/mlc-chat-config.json", { method: "HEAD" });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-length")).toBe("2041");
    expect(response.headers.get("accept-ranges")).toBe("bytes");
    expect(upstream).toHaveBeenCalledTimes(2);
  });

  it("uses x-linked-size for HEAD when the length header is missing", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 200, headers: { "content-type": "application/json", "x-linked-size": "2041" } })));
    const response = await app.request("https://ai.skteam.ir/api/local-model/mlc-ai/Qwen2.5-0.5B-Instruct-q4f16_1-MLC/resolve/main/mlc-chat-config.json", { method: "HEAD" });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-length")).toBe("2041");
  });

  it("sets the real content-length on a GET whose upstream has no length header", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{\"a\":1}", { status: 200, headers: { "content-type": "application/json" } })));
    const response = await app.request("https://ai.skteam.ir/api/local-model/mlc-ai/Qwen2.5-0.5B-Instruct-q4f16_1-MLC/resolve/main/mlc-chat-config.json");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-length")).toBe("7");
    expect(response.headers.get("accept-ranges")).toBe("bytes");
    expect(await response.text()).toBe("{\"a\":1}");
  });

  it("fills in the slice length for a 206 without content-length", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array(4), { status: 206, headers: { "content-range": "bytes 0-3/2041" } })));
    const response = await app.request("https://ai.skteam.ir/api/local-model/mlc-ai/Qwen2.5-0.5B-Instruct-q4f16_1-MLC/resolve/main/mlc-chat-config.json", { headers: { Range: "bytes=0-3" } });
    expect(response.status).toBe(206);
    expect(response.headers.get("content-length")).toBe("4");
    expect(response.headers.get("content-range")).toBe("bytes 0-3/2041");
  });
});
