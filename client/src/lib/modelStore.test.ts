import { afterEach, describe, expect, it, vi } from "vitest";
import { chunkKey, downloadModel, manifestKey, MODEL_CACHE, verifyStoredModel } from "./modelStore";

class MemCache {
  store = new Map<string, Response>();
  async match(key: string) { return this.store.get(key)?.clone(); }
  async put(key: string, response: Response) { this.store.set(key, response); }
  async keys() { return [...this.store.keys()].map(url => ({ url })); }
  async delete(key: string) { return this.store.delete(key); }
}

const bytes = (text: string) => new Response(text, { status: 206, headers: { "content-range": `bytes 0-${text.length - 1}/${text.length}` } });
const rangeText = (text: string, range: string) => {
  const match = /bytes=(\d+)-(\d+)/.exec(range);
  const start = Number(match?.[1] ?? 0);
  const end = Number(match?.[2] ?? text.length - 1);
  const part = text.slice(start, end + 1);
  return new Response(part, { status: 206, headers: { "content-range": `bytes ${start}-${end}/${text.length}` } });
};

afterEach(() => { vi.unstubAllGlobals(); });

describe("model download size fallback", () => {
  it("continues when a range probe has no size header", async () => {
    const cache = new MemCache();
    vi.stubGlobal("caches", { open: async () => cache });
    const files: Record<string, string> = {
      "mlc-chat-config.json": "{}",
      "ndarray-cache.json": JSON.stringify({ records: [{ dataPath: "params_shard_0.bin", nbytes: 4 }] }),
      "tokenizer.json": "tok",
      "params_shard_0.bin": "wxyz",
    };
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const name = Object.keys(files).find(key => String(input).endsWith(`/${key}`));
      if (!name) return new Response("missing", { status: 404 });
      const text = files[name];
      const range = new Headers(init?.headers).get("range");
      if (!range) {
        // The first ndarray read has no length header either; the body still parses.
        return new Response(text, { status: 200, headers: { "content-type": "application/json" } });
      }
      if (range === "bytes=0-0" && name === "params_shard_0.bin") {
        // A probe that hides the total size: only one byte, no Content-Range or X-Linked-Size.
        return new Response("w", { status: 206, headers: { "content-length": "1" } });
      }
      if (range === "bytes=0-0" && name === "mlc-chat-config.json") {
        return new Response("{", { status: 206, headers: { "content-length": "1" } });
      }
      return rangeText(text, range);
    });
    vi.stubGlobal("fetch", fetchMock);
    const manifest = await downloadModel("Qwen2.5-0.5B-Instruct-q4f16_1-MLC", "https://ai.skteam.ir/api/local-model", () => {});
    const sizes = Object.fromEntries(manifest.files.map(file => [file.path, file.total]));
    expect(sizes).toEqual({
      "mlc-chat-config.json": 2,
      "ndarray-cache.json": files["ndarray-cache.json"].length,
      "tokenizer.json": 3,
      "params_shard_0.bin": 4,
    });
    expect(await verifyStoredModel("Qwen2.5-0.5B-Instruct-q4f16_1-MLC")).toBe(true);
    expect(await cache.match(manifestKey("Qwen2.5-0.5B-Instruct-q4f16_1-MLC"))).toBeTruthy();
    expect(await cache.match(chunkKey("Qwen2.5-0.5B-Instruct-q4f16_1-MLC", "params_shard_0.bin", 0))).toBeTruthy();
    expect(MODEL_CACHE).toBe("sk-local-model-files-v1");
  });
});
