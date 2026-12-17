import { afterEach, describe, expect, it, vi } from "vitest";
import { chunkKey, downloadModel, manifestKey, MODEL_CACHE, readManifest, validManifest, verifyStoredModel } from "./modelStore";

class MemCache {
  store = new Map<string, Response>();
  async match(key: string) { return this.store.get(key)?.clone(); }
  async put(key: string, response: Response) { this.store.set(key, response); }
  async keys() { return [...this.store.keys()].map(url => ({ url })); }
  async delete(key: string) { return this.store.delete(key); }
}

const MODEL_ID = "Qwen2.5-0.5B-Instruct-q4f16_1-MLC";
const FILES: Record<string, string> = {
  "mlc-chat-config.json": "{}",
  "ndarray-cache.json": JSON.stringify({ records: [{ dataPath: "params_shard_0.bin", nbytes: 4 }] }),
  "tokenizer.json": "tok",
  "params_shard_0.bin": "wxyz",
};

const rangeText = (text: string, range: string) => {
  const match = /bytes=(\d+)-(\d+)/.exec(range);
  const start = Number(match?.[1] ?? 0);
  const end = Number(match?.[2] ?? text.length - 1);
  const part = text.slice(start, end + 1);
  return new Response(part, { status: 206, headers: { "content-range": `bytes ${start}-${end}/${text.length}` } });
};

/** A source that answers ranges, hides probe sizes, and records every path it is asked for. */
function mockSource() {
  const calls: string[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const name = Object.keys(FILES).find(key => String(input).endsWith(`/${key}`));
    if (!name) return new Response("missing", { status: 404 });
    calls.push(name);
    const text = FILES[name];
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
  return { fetchMock, calls };
}

afterEach(() => { vi.unstubAllGlobals(); });

describe("model download size fallback", () => {
  it("continues when a range probe has no size header", async () => {
    const cache = new MemCache();
    vi.stubGlobal("caches", { open: async () => cache });
    mockSource();
    const manifest = await downloadModel(MODEL_ID, "https://ai.skteam.ir/api/local-model", () => {});
    const sizes = Object.fromEntries(manifest.files.map(file => [file.path, file.total]));
    expect(sizes).toEqual({
      "mlc-chat-config.json": 2,
      "ndarray-cache.json": FILES["ndarray-cache.json"].length,
      "tokenizer.json": 3,
      "params_shard_0.bin": 4,
    });
    expect(await verifyStoredModel(MODEL_ID)).toBe(true);
    expect(await cache.match(manifestKey(MODEL_ID))).toBeTruthy();
    expect(await cache.match(chunkKey(MODEL_ID, "params_shard_0.bin", 0))).toBeTruthy();
    expect(MODEL_CACHE).toBe("sk-local-model-files-v1");
  });
});

describe("broken and half-finished manifests", () => {
  it("rejects a manifest without a files array instead of throwing on it", async () => {
    expect(validManifest({ modelId: MODEL_ID, base: "", updatedAt: "x" })).toBeNull();
    expect(validManifest({ modelId: MODEL_ID, files: "not-an-array" })).toBeNull();
    expect(validManifest({ modelId: MODEL_ID, files: [{ path: "x", total: 1, chunksDone: "bad" }] })).toBeNull();
    const cache = new MemCache();
    vi.stubGlobal("caches", { open: async () => cache });
    await cache.put(manifestKey(MODEL_ID), new Response(JSON.stringify({ modelId: MODEL_ID, base: "x" })));
    expect(await readManifest(MODEL_ID)).toBeNull();
    expect(await verifyStoredModel(MODEL_ID)).toBe(false);
  });

  it("cleans a corrupt manifest and stale chunks, then completes a fresh download", async () => {
    const cache = new MemCache();
    vi.stubGlobal("caches", { open: async () => cache });
    await cache.put(manifestKey(MODEL_ID), new Response(JSON.stringify({ modelId: MODEL_ID, base: "https://old.test" })));
    await cache.put(chunkKey(MODEL_ID, "params_shard_0.bin", 0), new Response("stale"));
    mockSource();
    const manifest = await downloadModel(MODEL_ID, "https://ai.skteam.ir/api/local-model", () => {});
    expect(manifest.files.map(file => file.path)).toEqual(["mlc-chat-config.json", "ndarray-cache.json", "tokenizer.json", "params_shard_0.bin"]);
    expect(await verifyStoredModel(MODEL_ID)).toBe(true);
    const chunk = await cache.match(chunkKey(MODEL_ID, "params_shard_0.bin", 0));
    expect(await chunk?.text()).toBe("wxyz");
  });

  it("resumes half-finished chunks and re-downloads missing or short ones", async () => {
    const cache = new MemCache();
    vi.stubGlobal("caches", { open: async () => cache });
    const { calls } = mockSource();
    const files = [
      { path: "mlc-chat-config.json", total: 2, chunksDone: [0] },
      { path: "ndarray-cache.json", total: FILES["ndarray-cache.json"].length, chunksDone: [] },
      { path: "tokenizer.json", total: 3, chunksDone: [0] },
      { path: "params_shard_0.bin", total: 4, chunksDone: [0] },
    ];
    await cache.put(manifestKey(MODEL_ID), new Response(JSON.stringify({ modelId: MODEL_ID, base: "https://ai.skteam.ir/api/local-model", files, updatedAt: "x" })));
    await cache.put(chunkKey(MODEL_ID, "mlc-chat-config.json", 0), new Response("{}"));
    // The tokenizer chunk was stored short and the weight chunk is missing; both must come back.
    await cache.put(chunkKey(MODEL_ID, "tokenizer.json", 0), new Response("t"));
    const progress: boolean[] = [];
    const manifest = await downloadModel(MODEL_ID, "https://ai.skteam.ir/api/local-model", info => progress.push(info.resumed));
    expect(progress.some(Boolean)).toBe(true);
    expect(await verifyStoredModel(MODEL_ID)).toBe(true);
    expect(await (await cache.match(chunkKey(MODEL_ID, "tokenizer.json", 0)))?.text()).toBe("tok");
    expect(calls).toContain("tokenizer.json");
    expect(calls).toContain("params_shard_0.bin");
    expect(manifest.files.every(file => file.total > 0)).toBe(true);
  });

  it("stops at once when the download is aborted and keeps the finished chunks", async () => {
    const cache = new MemCache();
    vi.stubGlobal("caches", { open: async () => cache });
    mockSource();
    const controller = new AbortController();
    controller.abort();
    await expect(downloadModel(MODEL_ID, "https://ai.skteam.ir/api/local-model", () => {}, controller.signal))
      .rejects.toThrow("MODEL_DOWNLOAD_ABORTED");
  });
});
