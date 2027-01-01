import { describe, expect, it, vi } from "vitest";
import { adapterFor, normalizeSpec, openAiImageSize, zhipuVideoSize } from "./mediaProviders";
import { pickMediaModels, hasReadyMediaModel, type MediaModelRow } from "./mediaModels";
import { checkMediaKind, summarizeMediaHealth } from "./mediaHealth";

const png = Buffer.from("x".repeat(400)).toString("base64");

describe("output spec", () => {
  it("reads aspect, size, seed, format, duration and fps from a job", () => {
    const spec = normalizeSpec({ spec: { aspect: "16:9", width: "1280", height: "720", seed: "42", format: "WEBP", seconds: "6", fps: "30" } });
    expect(spec).toEqual({ aspect: "16:9", width: 1280, height: 720, seed: 42, format: "webp", duration: 6, fps: 30 });
  });

  it("maps the wanted shape to the fixed sizes the providers accept", () => {
    expect(openAiImageSize(normalizeSpec({ aspect: "9:16" }))).toBe("1024x1536");
    expect(openAiImageSize(normalizeSpec({ width: 512, height: 512 }))).toBe("1024x1024");
    expect(zhipuVideoSize(normalizeSpec({ aspect: "16:9" }))).toBe("1920x1080");
  });
});

describe("image adapters", () => {
  const openai = { provider_name: "OpenAI", display_name: "OpenAI", endpoint: "https://api.openai.com/v1" };
  const gemini = { provider_name: "Google Gemini", display_name: "Gemini", endpoint: "https://generativelanguage.googleapis.com/v1beta" };

  it("sends OpenAI an images/generations request with size and format", () => {
    const adapter = adapterFor(openai);
    expect(adapter.id).toBe("openai-images");
    const request = adapter.build({ endpoint: openai.endpoint, model: "gpt-image-1", apiKey: "k", prompt: "a cat", kind: "image", spec: { aspect: "16:9", format: "webp" } });
    expect(request?.url).toBe("https://api.openai.com/v1/images/generations");
    const body = JSON.parse(request!.body!);
    expect(body.size).toBe("1536x1024");
    expect(body.output_format).toBe("webp");
    // GPT Image models return base64 and reject response_format; only DALL-E takes it.
    expect(body.response_format).toBeUndefined();
    const dalle = adapter.build({ endpoint: openai.endpoint, model: "dall-e-3", apiKey: "k", prompt: "a cat", kind: "image", spec: {} });
    expect(JSON.parse(dalle!.body!).response_format).toBe("b64_json");
  });

  it("never sends the chat default model to an image endpoint", () => {
    const request = adapterFor(openai).build({ endpoint: openai.endpoint, model: "gpt-4o", apiKey: "k", prompt: "a cat", kind: "image", spec: {} });
    expect(request).toBeNull();
    const withImageModel = adapterFor(openai).build({ endpoint: openai.endpoint, model: "gpt-image-2", apiKey: "k", prompt: "a cat", kind: "image", spec: {} });
    expect(JSON.parse(withImageModel!.body!).model).toBe("gpt-image-2");
  });

  it("strips the /openai suffix from a Gemini connection for native generateContent", () => {
    const request = adapterFor(gemini).build({ endpoint: "https://generativelanguage.googleapis.com/v1beta/openai", model: "gemini-2.5-flash-image", apiKey: "k", prompt: "a cat", kind: "image", spec: {} });
    expect(request?.url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-image:generateContent");
  });

  it("reads the base64 picture from an OpenAI answer", () => {
    const outputs = adapterFor(openai).parse({ data: [{ b64_json: png }] }, "image");
    expect(outputs[0].mimeType).toBe("image/png");
    expect(outputs[0].bytes.byteLength).toBe(400);
  });

  it("uses Gemini generateContent with IMAGE modality and the aspect ratio", () => {
    const adapter = adapterFor(gemini);
    expect(adapter.id).toBe("gemini-images");
    const request = adapter.build({ endpoint: gemini.endpoint, model: "gemini-2.5-flash-image", apiKey: "k", prompt: "a cat", kind: "image", spec: { aspect: "4:3" } });
    expect(request?.url).toContain("/models/gemini-2.5-flash-image:generateContent");
    const body = JSON.parse(request!.body!);
    expect(body.generationConfig.responseModalities).toContain("IMAGE");
    expect(body.generationConfig.imageConfig.aspectRatio).toBe("4:3");
    const outputs = adapter.parse({ candidates: [{ content: { parts: [{ inlineData: { data: png, mimeType: "image/png" } }] } }] }, "image");
    expect(outputs[0].bytes.byteLength).toBe(400);
  });

  it("never calls the chat endpoint for an image", () => {
    const adapter = adapterFor(openai);
    const request = adapter.build({ endpoint: "https://x.test/v1/chat/completions", model: "gpt-image-1", apiKey: "k", prompt: "a cat", kind: "image", spec: {} });
    expect(request?.url).toBe("https://x.test/v1/images/generations");
  });
});

describe("video adapters", () => {
  const zhipu = { provider_name: "Zhipu", display_name: "CogVideoX", endpoint: "https://open.bigmodel.cn" };

  it("creates a CogVideoX task with duration, fps and size", () => {
    const request = adapterFor(zhipu).build({ endpoint: zhipu.endpoint, model: "cogvideox-3", apiKey: "k", prompt: "a cat", kind: "video", spec: { aspect: "9:16", seconds: 6, fps: 30 } });
    expect(request?.url).toBe("https://open.bigmodel.cn/api/paas/v4/videos/generations");
    const body = JSON.parse(request!.body!);
    expect(body.size).toBe("1080x1920");
    expect(body.duration).toBe(6);
    expect(body.fps).toBe(30);
  });

  it("polls the task and downloads the video file", async () => {
    const calls: string[] = [];
    const doFetch = vi.fn(async (url: string) => {
      calls.push(url);
      if (url.endsWith("/videos/generations")) return new Response(JSON.stringify({ id: "t1" }), { status: 200 });
      if (url.includes("/async-result/t1")) return new Response(JSON.stringify({ task_status: "SUCCESS", video_result: [{ url: "https://cdn.test/a.mp4" }] }), { status: 200 });
      return new Response("video-bytes", { status: 200, headers: { "content-type": "video/mp4" } });
    });
    const request = adapterFor(zhipu).build({ endpoint: zhipu.endpoint, model: "cogvideox-3", apiKey: "k", prompt: "a cat", kind: "video", spec: {} })!;
    const adapter = adapterFor(zhipu);
    const outputs = await adapter.run!({ request, kind: "video", spec: normalizeSpec({}), fetch: doFetch as unknown as typeof fetch });
    expect(outputs[0].mimeType).toBe("video/mp4");
    expect(calls.some(url => url.includes("/async-result/t1"))).toBe(true);
  }, 20_000);
});

describe("music adapter", () => {
  const music = { provider_name: "MusicAPI", display_name: "MusicAPI", endpoint: "https://api.musicapi.ai/api/v1" };

  it("polls the music task and returns the audio file", async () => {
    const doFetch = vi.fn(async (url: string) => {
      if (url.endsWith("/sonic/create")) return new Response(JSON.stringify({ task_id: "m1" }), { status: 200 });
      if (url.includes("/sonic/task/m1")) return new Response(JSON.stringify({ status: "SUCCESS", audio_url: "https://cdn.test/a.mp3" }), { status: 200 });
      return new Response("mp3-bytes", { status: 200, headers: { "content-type": "audio/mpeg" } });
    });
    const adapter = adapterFor(music);
    const request = adapter.build({ endpoint: music.endpoint, model: null, apiKey: "k", prompt: "calm piano", kind: "music", spec: { duration: 30 } })!;
    const outputs = await adapter.run!({ request, kind: "music", spec: normalizeSpec({ duration: 30 }), fetch: doFetch as unknown as typeof fetch });
    expect(outputs[0].mimeType).toBe("audio/mpeg");
    expect(JSON.parse(request.body!).duration).toBe(30);
  }, 20_000);
});

describe("model pick", () => {
  const rows: MediaModelRow[] = [
    { provider_connection_id: "p1", catalog_key: "gpt-image-1", category: "image", enabled: true, availability_status: "ready" },
    { provider_connection_id: "p1", catalog_key: "gpt-4o", category: "chat", enabled: true },
    { provider_connection_id: "p2", catalog_key: "cogvideox-3", category: "video", enabled: true },
    { provider_connection_id: "p2", catalog_key: "off-video", category: "video", enabled: false },
  ];

  it("uses a ready model of the same group, not the chat default", () => {
    expect(pickMediaModels("image", rows)).toEqual({ p1: "gpt-image-1" });
    expect(pickMediaModels("video", rows)).toEqual({ p2: "cogvideox-3" });
    expect(hasReadyMediaModel("video", rows)).toBe(true);
    expect(hasReadyMediaModel("music", rows)).toBe(false);
  });

  it("keeps plain image generation on flux-1-schnell even when flux-2 is marked ready", () => {
    const rows: MediaModelRow[] = [
      { provider_connection_id: "p1", catalog_key: "@cf/black-forest-labs/flux-1-schnell", category: "image", enabled: true, availability_status: "available" },
      { provider_connection_id: "p1", catalog_key: "@cf/black-forest-labs/flux-2-klein-4b", category: "image", enabled: true, availability_status: "ready", capabilities: { image_edit: true } },
    ];
    expect(pickMediaModels("image", rows)).toEqual({ p1: "@cf/black-forest-labs/flux-1-schnell" });
    expect(pickMediaModels("image", rows, { edit: true })).toEqual({ p1: "@cf/black-forest-labs/flux-2-klein-4b" });
  });

  it("picks an edit-capable model for photo editing and skips ineffective rows", () => {
    const editRows: MediaModelRow[] = [
      { provider_connection_id: "p1", catalog_key: "@cf/black-forest-labs/flux-1-schnell", category: "image", enabled: true, availability_status: "available" },
      { provider_connection_id: "p1", catalog_key: "@cf/black-forest-labs/flux-2-klein-4b", category: "image", enabled: true, availability_status: "available", capabilities: { image_edit: true } },
      { provider_connection_id: "p1", catalog_key: "@cf/stabilityai/stable-diffusion-xl-base-1.0", category: "image", enabled: true, availability_status: "available", capabilities: { ineffective: true, ineffectiveReason: "retired" } },
    ];
    expect(pickMediaModels("image", editRows, { edit: true })).toEqual({ p1: "@cf/black-forest-labs/flux-2-klein-4b" });
    expect(hasReadyMediaModel("image", [editRows[0]], { edit: true })).toBe(false);
    expect(hasReadyMediaModel("image", editRows, { edit: true })).toBe(true);
  });
});

describe("honest media health", () => {
  const connections = [{ id: "p1", provider_name: "OpenAI", display_name: "OpenAI", endpoint: "https://api.openai.com/v1", default_model: "gpt-image-1", enabled: true, metadata: { media_kinds: ["image", "video"] } }];

  /** A tiny fake of the Supabase chains the check uses. */
  function fakeSvc(opts: { keys?: Array<{ provider_connection_id: string }>; models?: MediaModelRow[]; failedTable?: string }) {
    return {
      from: (table: string) => {
        const result = table === "ai_provider_keys" ? (opts.keys ?? []) : table === "ai_models" ? (opts.models ?? []) : table === "provider_connections" ? connections : [];
        const chain = {
          select: () => chain,
          eq: () => chain,
          in: () => chain,
          limit: async () => ({ data: opts.failedTable === table ? null : result, error: opts.failedTable === table ? { message: "database down" } : null }),
        };
        return chain;
      },
    } as never;
  }

  const readyModel: MediaModelRow = { provider_connection_id: "p1", catalog_key: "gpt-image-1", category: "image", enabled: true, availability_status: "ready" };

  it("says no_key instead of green when no active key is stored", async () => {
    const health = await checkMediaKind(fakeSvc({ keys: [], models: [readyModel] }), "image");
    expect(health.state).toBe("no_key");
    expect(health.detailFa).toContain("کلید");
  });

  it("says no_provider when nothing is connected", async () => {
    const health = await checkMediaKind(fakeSvc({}), "image", { connections: [] });
    expect(health.state).toBe("no_provider");
  });

  it.each(["provider_connections", "ai_models", "ai_provider_keys"])("reports a database error for %s failures, not no_provider/no_model/no_key", async table => {
    const health = await checkMediaKind(fakeSvc({
      keys: [{ provider_connection_id: "p1" }],
      models: [readyModel],
      failedTable: table,
    }), "image");
    expect(health).toMatchObject({ state: "error", reason: "DATABASE_ERROR" });
    expect(health.detailFa).toContain("دیتابیس");
  });

  it("does not treat analysis-only Everypixel as a working video provider", async () => {
    const everypixel = [{ id: "p2", provider_name: "Everypixel", display_name: "Everypixel", endpoint: "https://api.everypixel.com/v1", default_model: null, enabled: true, metadata: { media: true, media_kinds: ["video"] } }];
    const svc = {
      from: (table: string) => {
        const result = table === "ai_provider_keys" ? [{ provider_connection_id: "p2" }] : table === "ai_models" ? [{ provider_connection_id: "p2", catalog_key: "video-1", category: "video", enabled: true }] : [];
        const chain = { select: () => chain, eq: () => chain, in: () => chain, limit: async () => ({ data: result, error: null }) };
        return chain;
      },
    } as never;
    const health = await checkMediaKind(svc, "video", { connections: everypixel });
    expect(health.state).toBe("no_provider");
  });

  it("is green only when a real file comes back", async () => {
    const runner = vi.fn(async () => ({ ok: true as const, provider: "OpenAI", adapter: "openai-images", output: { kind: "image" as const, bytes: new Uint8Array(2048), mimeType: "image/png", extension: "png" } }));
    const health = await checkMediaKind(fakeSvc({ keys: [{ provider_connection_id: "p1" }], models: [readyModel] }), "image", { runner });
    expect(health.state).toBe("ok");
    expect(health.provider).toBe("OpenAI");
    expect(health.bytes).toBe(2048);
  });

  it("reports an error with a Persian reason, not a green tick", async () => {
    const runner = vi.fn(async () => ({ ok: false as const, attempts: [{ provider: "OpenAI", status: 401, error: "HTTP_401" }] }));
    const health = await checkMediaKind(fakeSvc({ keys: [{ provider_connection_id: "p1" }], models: [readyModel] }), "image", { runner });
    expect(health.state).toBe("error");
    expect(health.detailFa).toContain("رد شد");
    expect(summarizeMediaHealth([health]).state).toBe("error");
  });
});
