import type { SupabaseClient } from "@supabase/supabase-js";
import { decryptSecret, providerKeyAad } from "../providerSecrets";
import { cloudflareAccountBase, isCloudflareAi } from "../providers/modelList";
import { isImageEditModel, isUsableMediaModel } from "./mediaModels";

export type MediaKind = "image" | "video" | "music" | "voice";
export const MEDIA_KINDS: MediaKind[] = ["image", "video", "music", "voice"];

/** What the member asked for: format, shape, size, seed, duration and frame rate. */
export type MediaSpec = {
  aspect: string;
  width: number | null;
  height: number | null;
  seed: number | null;
  format: string;
  duration: number | null;
  fps: number | null;
};

export type MediaRequest = {
  url: string;
  method: "POST" | "GET";
  headers: Record<string, string>;
  body: string | null;
  /** Multipart body for image-to-image edit endpoints (OpenAI /images/edits). */
  form?: FormData | null;
};

/** One uploaded reference photo that travels with an image edit request. */
export type MediaReferenceImage = {
  id?: string;
  name: string;
  mimeType: string;
  base64: string;
};

export type MediaOutput = { kind: MediaKind; bytes: Uint8Array; mimeType: string; extension: string };

export type MediaBuildInput = {
  endpoint: string;
  model: string | null;
  apiKey: string;
  prompt: string;
  kind: MediaKind;
  spec: Record<string, unknown>;
  /** True for an image-to-image edit request with one or more reference photos. */
  edit?: boolean;
  referenceImages?: MediaReferenceImage[];
};

export type MediaRunContext = {
  request: MediaRequest;
  kind: MediaKind;
  spec: MediaSpec;
  fetch: typeof fetch;
};

export type MediaAdapter = {
  id: string;
  label: string;
  kinds: MediaKind[];
  /** True when this adapter handles the connection (by provider name or a metadata hint). */
  matches(connection: { provider_name?: string | null; display_name?: string | null; endpoint?: string | null; metadata?: Record<string, unknown> | null }): boolean;
  build(input: MediaBuildInput): MediaRequest | null;
  parse(payload: unknown, kind: MediaKind): MediaOutput[];
  /** True when the adapter can edit a photo with reference images (image-to-image). */
  supportsEdit?: boolean;
  /** False for analysis-only providers (Everypixel); they never enter a generation chain. */
  generation?: boolean;
  /** For providers that answer with a task id (video, music): create, poll, then return the file. */
  run?(ctx: MediaRunContext): Promise<MediaOutput[]>;
};

/** Builds the multipart body for an OpenAI-compatible /images/edits request. */
function openAiEditRequest(input: MediaBuildInput, baseEndpoint: string): MediaRequest | null {
  const refs = (input.referenceImages ?? []).filter(ref => ref.base64);
  if (refs.length === 0) return null;
  const base = normalizeBase(baseEndpoint);
  const url = /\/images\/(?:generations|edits)$/.test(base)
    ? base.replace(/\/images\/(?:generations|edits)$/, "/images/edits")
    : base.endsWith("/v1")
      ? `${base}/images/edits`
      : `${base}/v1/images/edits`;
  const parsed = normalizeSpec(input.spec);
  const editModel = input.model && !isUsableImageModel(input.model) ? "gpt-image-1" : input.model || "gpt-image-1";
  const form = new FormData();
  form.append("model", editModel);
  form.append("prompt", input.prompt);
  form.append("n", "1");
  form.append("size", openAiImageSize(parsed));
  // One reference photo is sent as `image`; two or more use the `image[]` list (person + garment).
  const field = refs.length > 1 ? "image[]" : "image";
  refs.forEach((ref, index) => {
    const bytes = base64Bytes(ref.base64);
    const blob = new Blob([bytes], { type: ref.mimeType || "image/png" });
    form.append(field, blob, ref.name || `reference-${index + 1}.png`);
  });
  return {
    url,
    method: "POST",
    headers: { Authorization: `Bearer ${input.apiKey}` },
    body: null,
    form,
  };
}

/** Reads the output spec from a job's params: `spec` first, then the flat form fields. */
export function normalizeSpec(input: Record<string, unknown> | null | undefined): MediaSpec {
  const raw = (input && typeof input.spec === "object" && input.spec ? input.spec : input) as Record<string, unknown> | null;
  const num = (value: unknown): number | null => {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : null;
  };
  const str = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
  const aspect = str(raw?.aspect ?? raw?.aspectRatio ?? raw?.ratio) || "1:1";
  const format = (str(raw?.format) || (raw?.formatType ? str(raw?.formatType) : "") || "").toLowerCase();
  return {
    aspect,
    width: num(raw?.width),
    height: num(raw?.height),
    seed: Number.isFinite(Number(raw?.seed)) && String(raw?.seed ?? "").trim() !== "" ? Math.max(0, Math.round(Number(raw?.seed))) : null,
    format,
    duration: num(raw?.duration ?? raw?.seconds),
    fps: num(raw?.fps ?? raw?.frameRate),
  };
}

export function base64Bytes(value: string): Uint8Array {
  const clean = value.replace(/^data:[^,]+,/, "");
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

export function extensionForMime(mimeType: string): { mimeType: string; extension: string } {
  const type = mimeType.split(";")[0].trim().toLowerCase();
  if (type.includes("png")) return { mimeType: "image/png", extension: "png" };
  if (type.includes("jpeg") || type.includes("jpg")) return { mimeType: "image/jpeg", extension: "jpg" };
  if (type.includes("webp")) return { mimeType: "image/webp", extension: "webp" };
  if (type.includes("gif")) return { mimeType: "image/gif", extension: "gif" };
  if (type.includes("mp4")) return { mimeType: "video/mp4", extension: "mp4" };
  if (type.includes("webm")) return { mimeType: "video/webm", extension: "webm" };
  if (type.includes("mpeg") && type.startsWith("audio/")) return { mimeType: "audio/mpeg", extension: "mp3" };
  if (type.includes("wav")) return { mimeType: "audio/wav", extension: "wav" };
  if (type.includes("ogg")) return { mimeType: "audio/ogg", extension: "ogg" };
  return { mimeType: type || "application/octet-stream", extension: "bin" };
}

/** OpenAI image sizes are fixed; the nearest allowed size is sent for the requested shape. */
export function openAiImageSize(spec: MediaSpec): string {
  const width = spec.width ?? 0;
  const height = spec.height ?? 0;
  if (width >= 1024 && height >= 1024) return width >= height ? "1536x1024" : "1024x1536";
  const ratio = width && height ? width / height : null;
  const map: Record<string, string> = { "1:1": "1024x1024", "16:9": "1536x1024", "3:2": "1536x1024", "4:3": "1536x1024", "9:16": "1024x1536", "2:3": "1024x1536", "3:4": "1024x1536" };
  return map[spec.aspect] ?? (ratio && ratio > 1.2 ? "1536x1024" : ratio && ratio < 0.83 ? "1024x1536" : "1024x1024");
}

/** Zhipu / CogVideoX only accepts fixed sizes; pick the closest supported one. */
export function zhipuVideoSize(spec: MediaSpec): string {
  const map: Record<string, string> = { "1:1": "1024x1024", "16:9": "1920x1080", "9:16": "1080x1920", "4:3": "1280x960", "3:4": "960x1280" };
  return map[spec.aspect] ?? "1920x1080";
}

const normalizeBase = (endpoint: string) => endpoint.replace(/\/+$/, "").replace(/\/chat\/completions$/, "");

/** True when a catalog key can really draw an image (not a chat/audio model). */
function isUsableImageModel(model: string | null | undefined): boolean {
  return Boolean(model) && isUsableMediaModel("image", { provider_connection_id: null, catalog_key: String(model) });
}

/** Some panels store the full path already; both forms work. */
function joinPath(base: string, path: string, suffix: string): string {
  if (base.endsWith(suffix)) return base;
  return `${base}${path}`;
}

/** Cloudflare Workers AI: one model call, JSON with base64 or raw bytes. */
const workersAi: MediaAdapter = {
  id: "workers-ai",
  label: "Cloudflare Workers AI",
  kinds: ["image", "voice"],
  matches: connection => isCloudflareAi(connection),
  supportsEdit: true,
  build: ({ endpoint, model, apiKey, prompt, kind, spec, edit, referenceImages }) => {
    const base = cloudflareAccountBase(endpoint);
    if (!base) return null;
    const parsed = normalizeSpec(spec);
    if (edit) {
      // Only a real image-to-image model may edit: flux-1-schnell is text-to-image only.
      if (!model || !isImageEditModel({ provider_connection_id: null, catalog_key: model })) return null;
      const refs = (referenceImages ?? []).filter(ref => ref.base64);
      if (refs.length === 0) return null;
      const url = `${base}/ai/run/${model.replace(/^\/+/, "")}`;
      if (/^@cf\/black-forest-labs\/flux-2-/i.test(model)) {
        // FLUX.2 takes multipart form data with up to four reference photos (person, garment, ...).
        const form = new FormData();
        form.append("prompt", prompt);
        form.append("width", String(Math.min(1920, Math.max(256, parsed.width ?? 1024))));
        form.append("height", String(Math.min(1920, Math.max(256, parsed.height ?? 1024))));
        if (parsed.seed !== null) form.append("seed", String(parsed.seed));
        refs.slice(0, 4).forEach((ref, index) => {
          const bytes = base64Bytes(ref.base64);
          const blob = new Blob([bytes], { type: ref.mimeType || "image/png" });
          form.append(`input_image_${index}`, blob, ref.name || `reference-${index + 1}.png`);
        });
        const headers: Record<string, string> = { Authorization: `Bearer ${apiKey}` };
        return { url, method: "POST", headers, body: null, form };
      }
      // Stable Diffusion img2img takes one input photo as base64.
      const headers: Record<string, string> = { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" };
      return {
        url,
        method: "POST",
        headers,
        body: JSON.stringify({
          prompt,
          image_b64: refs[0].base64,
          strength: 0.75,
          num_steps: 12,
          ...(parsed.seed !== null ? { seed: parsed.seed } : {}),
        }),
      };
    }
    // Only an image model may draw; the chat default model is replaced.
    const imageModel = model && /flux|stable-diffusion|sdxl|image/i.test(model) ? model : "@cf/black-forest-labs/flux-1-schnell";
    const voiceModel = "@cf/openai/whisper-large-v3-turbo";
    const chosen = kind === "image" ? imageModel : kind === "voice" ? voiceModel : model;
    if (!chosen) return null;
    const url = `${base}/ai/run/${chosen.replace(/^\/+/, "")}`;
    if (kind === "image" && /^@cf\/black-forest-labs\/flux-2-/i.test(chosen)) {
      // FLUX.2 takes multipart form data even for a text-only prompt.
      const form = new FormData();
      form.append("prompt", prompt);
      form.append("width", String(Math.min(1920, Math.max(256, parsed.width ?? 1024))));
      form.append("height", String(Math.min(1920, Math.max(256, parsed.height ?? 1024))));
      if (parsed.seed !== null) form.append("seed", String(parsed.seed));
      const headers: Record<string, string> = { Authorization: `Bearer ${apiKey}` };
      return { url, method: "POST", headers, body: null, form };
    }
    return {
      url,
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(kind === "image" ? { prompt, steps: 4, ...(parsed.seed !== null ? { seed: parsed.seed } : {}) } : { prompt }),
    };
  },
  parse: (payload, kind) => {
    const record = (payload ?? {}) as { result?: { image?: string; audio?: string }; image?: string; audio?: string };
    const result = record.result ?? record;
    const encoded = result.image ?? result.audio;
    if (typeof encoded === "string" && encoded.length > 100) {
      const bytes = base64Bytes(encoded);
      // Workers AI answers JPEG for some image models and PNG for others; sniff the real type.
      const starts = typeof encoded === "string" ? encoded.slice(0, 16) : "";
      const imageType = starts.startsWith("/9j/") ? { mimeType: "image/jpeg", extension: "jpg" } : { mimeType: "image/png", extension: "png" };
      return [{ kind, bytes, ...(kind === "image" ? imageType : { mimeType: "audio/mpeg", extension: "mp3" }) }];
    }
    return [];
  },
};

/** OpenAI (and every OpenAI-compatible image API): POST /v1/images/generations. */
const openAiImages: MediaAdapter = {
  id: "openai-images",
  label: "تصویر سازگار با OpenAI",
  kinds: ["image"],
  matches: connection => /openai|dall-?e|gpt-image|images?\b/i.test(`${connection.provider_name ?? ""} ${connection.display_name ?? ""}`) && !isCloudflareAi(connection),
  supportsEdit: true,
  build: (input) => {
    const { endpoint, model, apiKey, prompt, spec, edit } = input;
    if (edit) return openAiEditRequest(input, endpoint);
    // A chat default model (for example gpt-4o) must never be sent to an image endpoint: it returns 400.
    if (model && !isUsableImageModel(model)) return null;
    const chosen = model || "gpt-image-1";
    const parsed = normalizeSpec(spec);
    const base = normalizeBase(endpoint);
    const url = /\/images\/generations$/.test(base) ? base : base.endsWith("/v1") ? `${base}/images/generations` : `${base}/v1/images/generations`;
    return {
      url,
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: chosen,
        prompt,
        n: 1,
        size: openAiImageSize(parsed),
        ...(parsed.format === "png" || parsed.format === "jpeg" || parsed.format === "webp" ? { output_format: parsed.format } : {}),
        // DALL-E accepts response_format; GPT Image models always return base64 and reject the parameter.
        ...(/^dall-e/i.test(chosen) ? { response_format: "b64_json" } : {}),
      }),
    };
  },
  parse: (payload, kind) => {
    const record = (payload ?? {}) as { data?: Array<{ b64_json?: string; url?: string; revised_prompt?: string }> };
    const first = record.data?.[0];
    if (typeof first?.b64_json === "string" && first.b64_json.length > 100) {
      return [{ kind, bytes: base64Bytes(first.b64_json), mimeType: "image/png", extension: "png" }];
    }
    if (typeof first?.url === "string" && /^https?:\/\//i.test(first.url)) {
      return [{ kind, bytes: new TextEncoder().encode(JSON.stringify({ url: first.url })), mimeType: "application/json", extension: "json" }];
    }
    return [];
  },
};

/** Google Gemini image models: generateContent with IMAGE in responseModalities. */
const geminiImages: MediaAdapter = {
  id: "gemini-images",
  label: "تصویر Gemini",
  kinds: ["image"],
  matches: connection => /gemini|generativelanguage|google ai/i.test(`${connection.provider_name ?? ""} ${connection.display_name ?? ""} ${connection.endpoint ?? ""}`),
  supportsEdit: true,
  build: (input) => {
    const { endpoint, model, apiKey, prompt, spec, edit, referenceImages } = input;
    if (model && !isUsableImageModel(model)) return null;
    const parsed = normalizeSpec(spec);
    // The connection may store the OpenAI-compatible endpoint (.../v1beta/openai); native generateContent lives under /v1beta.
    const base = normalizeBase(endpoint).replace(/\/openai$/i, "");
    const chosen = (model || "gemini-2.5-flash-image").replace(/^models\//, "");
    const url = `${base}/models/${chosen}:generateContent`;
    const refs = edit ? (referenceImages ?? []).filter(ref => ref.base64) : [];
    const parts: Array<Record<string, unknown>> = [{ text: prompt }];
    // Both uploaded photos must travel as real image inputs: the person and the garment/product.
    for (const ref of refs) parts.push({ inlineData: { mimeType: ref.mimeType || "image/png", data: ref.base64 } });
    return {
      url,
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        contents: [{ role: "user", parts }],
        generationConfig: {
          responseModalities: ["TEXT", "IMAGE"],
          imageConfig: { aspectRatio: parsed.aspect },
          ...(parsed.seed !== null ? { seed: parsed.seed } : {}),
        },
      }),
    };
  },
  parse: (payload, kind) => {
    const record = (payload ?? {}) as {
      candidates?: Array<{ content?: { parts?: Array<{ inlineData?: { data?: string; mimeType?: string }; inline_data?: { data?: string; mime_type?: string } }> } }>;
    };
    for (const part of record.candidates?.[0]?.content?.parts ?? []) {
      const inline = (part as { inlineData?: { data?: string; mimeType?: string }; inline_data?: { data?: string; mime_type?: string } }).inlineData
        ?? (part as { inline_data?: { data?: string; mime_type?: string } }).inline_data;
      const data = inline?.data;
      const mime = (inline as { mimeType?: string; mime_type?: string } | undefined)?.mimeType
        ?? (inline as { mime_type?: string } | undefined)?.mime_type
        ?? "image/png";
      if (typeof data === "string" && data.length > 100) {
        const typed = extensionForMime(mime);
        return [{ kind, bytes: base64Bytes(data), mimeType: typed.mimeType, extension: typed.extension }];
      }
    }
    return [];
  },
};

/** Zhipu / CogVideoX: create a video task, then poll the async result. */
const cogVideo: MediaAdapter = {
  id: "cogvideo",
  label: "CogVideoX (Zhipu)",
  kinds: ["video"],
  matches: connection => /zhipu|cogvideo|bigmodel/i.test(`${connection.provider_name ?? ""} ${connection.display_name ?? ""} ${connection.endpoint ?? ""}`),
  build: ({ endpoint, model, apiKey, prompt, spec }) => {
    const parsed = normalizeSpec(spec);
    const base = normalizeBase(endpoint);
    return {
      url: joinPath(base, "/api/paas/v4/videos/generations", "/videos/generations"),
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: model || "cogvideox-3",
        prompt,
        quality: "speed",
        with_audio: false,
        size: zhipuVideoSize(parsed),
        fps: Math.max(24, Math.min(60, parsed.fps ?? 30)),
        duration: Math.max(5, Math.min(10, parsed.duration ?? 5)),
      }),
    };
  },
  parse: payload => {
    const record = (payload ?? {}) as { video_result?: Array<{ url?: string }>; url?: string; data?: Array<{ url?: string }> };
    const link = record.video_result?.[0]?.url ?? record.url ?? record.data?.[0]?.url ?? null;
    if (!link) return [];
    return [{ kind: "video", bytes: new TextEncoder().encode(JSON.stringify({ url: link })), mimeType: "application/json", extension: "json" }];
  },
  async run({ request, fetch: doFetch }) {
    const created = await doFetch(request.url, { method: request.method, headers: request.headers, body: request.body, signal: AbortSignal.timeout(60_000) });
    if (!created.ok) throw new Error(`MEDIA_HTTP_${created.status}`);
    const createdBody = (await created.json().catch(() => null)) as { id?: string; request_id?: string } | null;
    const id = createdBody?.id ?? createdBody?.request_id;
    if (!id) throw new Error("TASK_ID_MISSING");
    const pollBase = request.url.replace(/\/videos\/generations$/, "");
    for (let attempt = 0; attempt < 20; attempt += 1) {
      await new Promise(resolve => setTimeout(resolve, attempt === 0 ? 3_000 : 6_000));
      const poll = await doFetch(`${pollBase}/async-result/${id}`, { headers: request.headers, signal: AbortSignal.timeout(30_000) });
      if (!poll.ok) continue;
      const payload = (await poll.json().catch(() => null)) as { task_status?: string; video_result?: Array<{ url?: string }> } | null;
      const link = payload?.video_result?.[0]?.url;
      if (link) {
        const file = await doFetch(link, { signal: AbortSignal.timeout(120_000) });
        if (!file.ok) throw new Error(`MEDIA_HTTP_${file.status}`);
        const typed = extensionForMime(String(file.headers.get("content-type") ?? "video/mp4"));
        return [{ kind: "video", bytes: new Uint8Array(await file.arrayBuffer()), ...typed }];
      }
      if (payload?.task_status === "FAIL") throw new Error("VIDEO_TASK_FAILED");
    }
    throw new Error("VIDEO_TASK_TIMEOUT");
  },
};

/** Everypixel: used for video (and stock image) work. Its video API analyses a video, not renders one. */
const everypixel: MediaAdapter = {
  id: "everypixel",
  label: "Everypixel",
  kinds: ["video", "image"],
  generation: false,
  matches: connection => /everypixel/i.test(`${connection.provider_name ?? ""} ${connection.display_name ?? ""} ${connection.endpoint ?? ""}`),
  build: ({ endpoint, apiKey, prompt }) => {
    const base = normalizeBase(endpoint);
    return {
      url: `${base}/keywords?url=${encodeURIComponent(prompt)}&num_keywords=3`,
      method: "GET",
      headers: { Authorization: `Basic ${btoa(apiKey)}` },
      body: null,
    };
  },
  parse: payload => {
    const record = (payload ?? {}) as { data?: Array<{ url?: string; video?: string; preview?: string }>; url?: string };
    const link = record.data?.[0]?.video ?? record.data?.[0]?.url ?? record.url ?? null;
    if (!link) return [];
    return [{ kind: "video", bytes: new TextEncoder().encode(JSON.stringify({ url: link })), mimeType: "application/json", extension: "json" }];
  },
};

/** MusicAPI: create a song, then poll the task for the audio file. */
const musicApi: MediaAdapter = {
  id: "musicapi",
  label: "MusicAPI",
  kinds: ["music", "voice"],
  matches: connection => /musicapi|music api/i.test(`${connection.provider_name ?? ""} ${connection.display_name ?? ""} ${connection.endpoint ?? ""}`),
  build: ({ endpoint, apiKey, prompt, spec }) => {
    const parsed = normalizeSpec(spec);
    const base = normalizeBase(endpoint);
    return {
      url: joinPath(base, "/sonic/create", "/sonic/create"),
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        custom_mode: false,
        mv: "sonic-v5",
        gpt_description_prompt: prompt.slice(0, 200),
        make_instrumental: false,
        ...(parsed.duration ? { duration: Math.max(10, Math.min(300, parsed.duration)) } : {}),
      }),
    };
  },
  parse: payload => {
    const record = (payload ?? {}) as { audio?: string; audio_url?: string; url?: string; data?: Array<{ audio_url?: string; url?: string }> };
    const link = record.audio_url ?? record.audio ?? record.url ?? record.data?.[0]?.audio_url ?? record.data?.[0]?.url ?? null;
    if (typeof link === "string" && link.startsWith("data:")) {
      return [{ kind: "music", bytes: base64Bytes(link), mimeType: "audio/mpeg", extension: "mp3" }];
    }
    if (!link) return [];
    return [{ kind: "music", bytes: new TextEncoder().encode(JSON.stringify({ url: link })), mimeType: "application/json", extension: "json" }];
  },
  async run({ request, fetch: doFetch }) {
    const created = await doFetch(request.url, { method: request.method, headers: request.headers, body: request.body, signal: AbortSignal.timeout(60_000) });
    if (!created.ok) {
      const detail = (await created.text().catch(() => "")).replace(/\s+/g, " ").trim().slice(0, 140);
      throw new Error(`MEDIA_HTTP_${created.status}${detail ? `:${detail}` : ""}`);
    }
    const createdBody = (await created.json().catch(() => null)) as { task_id?: string; data?: { task_id?: string } } | null;
    const id = createdBody?.task_id ?? createdBody?.data?.task_id;
    if (!id) throw new Error("TASK_ID_MISSING");
    const pollBase = request.url.replace(/\/sonic\/create$/, "");
    for (let attempt = 0; attempt < 25; attempt += 1) {
      await new Promise(resolve => setTimeout(resolve, attempt === 0 ? 5_000 : 8_000));
      const poll = await doFetch(`${pollBase}/sonic/task/${id}`, { headers: request.headers, signal: AbortSignal.timeout(30_000) });
      // 202/102 or type not_ready means the song is still rendering.
      if (poll.status === 401 || poll.status === 403) {
        const detail = (await poll.text().catch(() => "")).replace(/\s+/g, " ").trim().slice(0, 140);
        throw new Error(`MEDIA_HTTP_${poll.status}${detail ? `:${detail}` : ""}`);
      }
      if (!poll.ok && poll.status !== 202 && poll.status !== 102) continue;
      type MusicItem = { audio_url?: string; audioUrl?: string; stream_audio_url?: string; state?: string; status?: string };
      const payload = (await poll.json().catch(() => null)) as {
        status?: string; state?: string; type?: string; audio_url?: string;
        data?: MusicItem[] | MusicItem;
      } | null;
      // The live API returns songs in a data array: { data: [{ audio_url, state: "succeeded" }] }.
      const items: MusicItem[] = Array.isArray(payload?.data) ? payload.data : payload?.data ? [payload.data] : [];
      const link = payload?.audio_url
        ?? items.find(item => typeof item.audio_url === "string" && item.audio_url.startsWith("http"))?.audio_url
        ?? items.find(item => typeof item.audioUrl === "string" && item.audioUrl.startsWith("http"))?.audioUrl
        ?? null;
      if (link) {
        const file = await doFetch(link, { signal: AbortSignal.timeout(120_000) });
        if (!file.ok) throw new Error(`MEDIA_HTTP_${file.status}`);
        const typed = extensionForMime(String(file.headers.get("content-type") ?? "audio/mpeg"));
        return [{ kind: "music", bytes: new Uint8Array(await file.arrayBuffer()), ...typed }];
      }
      const state = String(payload?.state ?? items[0]?.state ?? payload?.status ?? items[0]?.status ?? "").toLowerCase();
      if (state === "failed" || state === "error") throw new Error("MUSIC_TASK_FAILED");
    }
    throw new Error("MUSIC_TASK_TIMEOUT");
  },
};

/** Any other OpenAI-style provider: one JSON POST to the documented media path. */
const generic: MediaAdapter = {
  id: "generic",
  label: "سازگار با OpenAI",
  kinds: ["image", "video", "music", "voice"],
  matches: () => false,
  supportsEdit: true,
  build: (input) => {
    if (input.edit) return openAiEditRequest(input, input.endpoint);
    const { endpoint, model, apiKey, prompt, kind, spec } = input;
    if (kind === "image" && model && !isUsableImageModel(model)) return null;
    const parsed = normalizeSpec(spec);
    const base = normalizeBase(endpoint);
    const path = kind === "image" ? "/v1/images/generations" : kind === "video" ? "/v1/videos/generations" : "/v1/audio/generations";
    return {
      url: base.endsWith(path) ? base : `${base}${path}`,
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model, prompt,
        ...(kind === "image" ? { n: 1, size: openAiImageSize(parsed), response_format: "b64_json" } : {}),
        ...(kind === "video" ? { duration: Math.max(1, Math.min(60, parsed.duration ?? 5)), fps: parsed.fps ?? 24, size: parsed.width && parsed.height ? `${parsed.width}x${parsed.height}` : "1280x720" } : {}),
        ...(kind === "music" ? { duration: Math.max(5, Math.min(300, parsed.duration ?? 30)), format: parsed.format || "mp3" } : {}),
        ...(parsed.seed !== null ? { seed: parsed.seed } : {}),
      }),
    };
  },
  parse: (payload, kind) => {
    const record = (payload ?? {}) as { data?: Array<{ b64_json?: string; url?: string }>; audio?: string; url?: string };
    const first = record.data?.[0];
    const encoded = first?.b64_json ?? record.audio;
    if (typeof encoded === "string" && encoded.length > 100) {
      const typed = extensionForMime(kind === "image" ? "image/png" : kind === "voice" || kind === "music" ? "audio/mpeg" : "application/octet-stream");
      return [{ kind, bytes: base64Bytes(encoded), mimeType: typed.mimeType, extension: typed.extension }];
    }
    const link = first?.url ?? record.url;
    if (!link) return [];
    return [{ kind, bytes: new TextEncoder().encode(JSON.stringify({ url: link })), mimeType: "application/json", extension: "json" }];
  },
};

export const MEDIA_ADAPTERS: MediaAdapter[] = [workersAi, openAiImages, geminiImages, cogVideo, everypixel, musicApi];

/** The adapter for a connection: an explicit `metadata.adapter` wins, then the provider name. */
export function adapterFor(connection: { provider_name?: string | null; display_name?: string | null; endpoint?: string | null; metadata?: Record<string, unknown> | null }): MediaAdapter {
  const hint = String(connection.metadata?.adapter ?? "").trim().toLowerCase();
  if (hint) {
    const found = [...MEDIA_ADAPTERS, generic].find(adapter => adapter.id === hint);
    if (found) return found;
  }
  return MEDIA_ADAPTERS.find(adapter => adapter.matches(connection)) ?? generic;
}

export type MediaConnection = {
  id: string;
  provider_name: string | null;
  display_name: string | null;
  endpoint: string | null;
  default_model: string | null;
  enabled: boolean | null;
  metadata: Record<string, unknown> | null;
  last_error?: string | null;
  health_status?: string | null;
};

/** Connections that can serve this kind, in the owner's order (metadata.media_order, then creation). */
/** A real generator comes before a generic or analysis provider for the same kind. */
const ADAPTER_PRIORITY: Record<string, number> = {
  "workers-ai": 0, "openai-images": 1, "gemini-images": 2, "cogvideo": 3, "musicapi": 4, "everypixel": 50, "generic": 90,
};

export function mediaChain(connections: MediaConnection[], kind: MediaKind, options: { edit?: boolean } = {}): MediaConnection[] {
  return connections
    .filter(connection => connection.enabled === true && connection.endpoint)
    .filter(connection => {
      const adapter = adapterFor(connection);
      const metadata = connection.metadata ?? {};
      const declared = Array.isArray(metadata.media_kinds)
        ? (metadata.media_kinds as string[])
        : adapter.id === "generic"
          ? (metadata.media === true ? MEDIA_KINDS : [])
          : adapter.kinds;
      if (!declared.includes(kind)) return false;
      if (adapter.generation === false) return false;
      if (options.edit) return kind === "image" && adapter.supportsEdit === true;
      return true;
    })
    .sort((a, b) => {
      const priority = (item: MediaConnection) => ADAPTER_PRIORITY[adapterFor(item).id] ?? 50;
      return priority(a) - priority(b) || Number(a.metadata?.media_order ?? 100) - Number(b.metadata?.media_order ?? 100);
    });
}

export type MediaRunResult =
  | { ok: true; provider: string; adapter: string; output: MediaOutput }
  | { ok: false; attempts: Array<{ provider: string; status: number; error: string }> };

/** Downloads a link a provider returned, so the job owns a real file. */
async function downloadLink(url: string, kind: MediaKind, doFetch: typeof fetch = fetch): Promise<MediaOutput | null> {
  if (!/^https?:\/\//i.test(url)) return null;
  try {
    const response = await doFetch(url, { signal: AbortSignal.timeout(120_000) });
    if (!response.ok) return null;
    const typed = extensionForMime(String(response.headers.get("content-type") ?? ""));
    if (typed.mimeType === "application/octet-stream") return null;
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength < 200) return null;
    return { kind, bytes, mimeType: typed.mimeType, extension: typed.extension };
  } catch {
    return null;
  }
}

/**
 * Tries each media provider in order and returns the first real file. A provider that answers with
 * a link is downloaded and counts as a file; a provider with no key is reported as such.
 */
export async function generateMedia(
  svc: SupabaseClient,
  input: {
    kind: MediaKind;
    prompt: string;
    spec: Record<string, unknown>;
    connections: MediaConnection[];
    /** Chosen catalog model per connection id; falls back to the connection default model. */
    models?: Record<string, string>;
    /** Image-to-image edit with reference photos instead of plain text-to-image. */
    edit?: boolean;
    referenceImages?: MediaReferenceImage[];
    fetchImpl?: typeof fetch;
  },
  doFetch: typeof fetch = input.fetchImpl ?? fetch,
): Promise<MediaRunResult> {
  const attempts: Array<{ provider: string; status: number; error: string }> = [];
  const spec = normalizeSpec(input.spec);
  const chain = mediaChain(input.connections, input.kind, { edit: input.edit });
  if (input.edit && chain.length === 0) {
    return { ok: false, attempts: [{ provider: "image-edit", status: 0, error: "IMAGE_EDIT_NOT_CONFIGURED" }] };
  }
  for (const connection of chain) {
    const adapter = adapterFor(connection);
    const label = String(connection.display_name ?? connection.provider_name);
    const model = input.models?.[connection.id] ?? connection.default_model;
    // An edit must never ask a provider that has no edit model (for example a chat default).
    if (input.edit && adapter.id !== "generic" && (!model || !isImageEditModel({ provider_connection_id: connection.id, catalog_key: model }))) continue;
    const { data: claimed } = await svc.rpc("claim_provider_key", { p_provider_id: connection.id, p_exclude: [] });
    const claim = Array.isArray(claimed) ? claimed[0] : null;
    if (!claim) { attempts.push({ provider: label, status: 0, error: "NO_KEY" }); continue; }
    const apiKey = await decryptSecret(String(claim.r_ciphertext), providerKeyAad(String(claim.r_id), connection.id));
    if (!apiKey) { attempts.push({ provider: label, status: 0, error: "KEY_DECRYPT_FAILED" }); continue; }
    const request = adapter.build({
      endpoint: String(connection.endpoint),
      model,
      apiKey,
      prompt: input.prompt,
      kind: input.kind,
      spec: input.spec,
      edit: input.edit === true,
      referenceImages: input.referenceImages,
    });
    if (!request) { attempts.push({ provider: adapter.label, status: 0, error: "PROVIDER_NOT_READY" }); continue; }
    try {
      let outputs: MediaOutput[] = [];
      if (adapter.run) {
        outputs = await adapter.run({ request, kind: input.kind, spec, fetch: doFetch });
        if (outputs.length > 0) {
          await svc.rpc("report_provider_key_result", { p_key_id: claim.r_id, p_status: 200, p_tokens: 0, p_retry_after_seconds: null, p_error: null });
          return { ok: true, provider: label, adapter: adapter.id, output: outputs[0] };
        }
        attempts.push({ provider: label, status: 0, error: "PROVIDER_RETURNED_NO_FILE" });
        continue;
      }
      const response = await doFetch(request.url, {
        method: request.method,
        headers: request.headers,
        body: request.form ?? request.body,
        signal: AbortSignal.timeout(120_000),
      });
      await svc.rpc("report_provider_key_result", {
        p_key_id: claim.r_id, p_status: response.status, p_tokens: 0, p_retry_after_seconds: null,
        p_error: response.ok ? null : `MEDIA_HTTP_${response.status}`,
      });
      if (!response.ok) { attempts.push({ provider: label, status: response.status, error: `HTTP_${response.status}` }); continue; }
      const type = String(response.headers.get("content-type") ?? "");
      if (type.includes("application/json")) outputs = adapter.parse(await response.json().catch(() => null), input.kind);
      else if (type.startsWith("image/") || type.startsWith("audio/") || type.startsWith("video/")) {
        const typed = extensionForMime(type);
        outputs = [{ kind: input.kind, bytes: new Uint8Array(await response.arrayBuffer()), ...typed }];
      }
      const usable = outputs.find(output => output.mimeType !== "application/json");
      if (usable) return { ok: true, provider: label, adapter: adapter.id, output: usable };
      // A link is not a file yet: download it and only then call the job finished.
      const link = outputs.find(output => output.mimeType === "application/json");
      if (link) {
        const parsedLink = JSON.parse(new TextDecoder().decode(link.bytes)) as { url?: string };
        const file = parsedLink.url ? await downloadLink(parsedLink.url, input.kind, doFetch) : null;
        if (file) return { ok: true, provider: label, adapter: adapter.id, output: file };
      }
      attempts.push({ provider: label, status: response.status, error: "PROVIDER_RETURNED_LINK_ONLY" });
    } catch (error) {
      attempts.push({ provider: label, status: 0, error: error instanceof Error ? error.message.slice(0, 160) : "MEDIA_REQUEST_FAILED" });
    }
  }
  if (input.edit && attempts.length === 0) {
    return { ok: false, attempts: [{ provider: "image-edit", status: 0, error: "IMAGE_EDIT_NOT_CONFIGURED" }] };
  }
  return { ok: false, attempts };
}

/** A short Persian reason for the member, never a bare HTTP code. */
export function mediaErrorFa(attempts: Array<{ provider: string; status: number; error: string }>, adapterLabel?: string): string {
  if (attempts.length === 0) return "هیچ ارائه‌دهندهٔ رسانه‌ای برای این دسته وصل نیست. در تب رسانه یک ارائه‌دهنده و مدل اضافه کن.";
  if (attempts.some(attempt => attempt.error === "IMAGE_EDIT_NOT_CONFIGURED")) {
    return "مدل یا ارائه‌دهندهٔ ویرایش تصویر تنظیم نشده است. برای ویرایش عکس با عکس آپلودی، یک ارائه‌دهندهٔ تصویری با قابلیت ویرایش (مثل Cloudflare flux-2-klein-4b، Gemini flash-image یا OpenAI gpt-image-1) وصل کن و مدل تصویر قابل ویرایش را روشن کن.";
  }
  const first = attempts[0];
  if (first.error === "NO_KEY") return `برای ${first.provider} کلید فعال نیست. در تب رسانه یک کلید ذخیره کن.`;
  if (first.error === "KEY_DECRYPT_FAILED") return `کلید ${first.provider} رمزگشایی نشد. کلید را دوباره ذخیره کن.`;
  if (first.error === "PROVIDER_NOT_READY") return `آدرس یا مدل ${first.provider} کامل نیست. آدرس پایه و نام مدل را در تب رسانه بررسی کن.`;
  if (first.error.includes("401")) return `کلید ${first.provider} رد شد. کلید را بررسی کن.`;
  if (first.error.includes("429")) return `سهمیه یا اعتبار ${first.provider} برای این درخواست تمام شده یا درخواست‌ها زیاد است (429). کمی بعد یا بعد از شارژ اعتبار دوباره تلاش کن.`;
  if (first.error.includes("410")) return `این مدل در ${first.provider} بازنشسته شده و دیگر در دسترس نیست (410). یک مدل دیگر را روشن کن.`;
  if (first.error.includes("403")) {
    const detail = first.error.split(":").slice(1).join(":").trim();
    return `حساب ${first.provider} درخواست را رد کرد (403)${detail ? `: ${detail}` : ""}. اعتبار/اشتراک یا محدودیت محتوا را بررسی کن.`;
  }
  if (first.error === "PROVIDER_RETURNED_LINK_ONLY") return `پاسخ ${first.provider} فقط یک لینک بود و فایل دانلود نشد. لینک یا دسترسی را بررسی کن.`;
  if (first.error === "VIDEO_TASK_TIMEOUT") return `ساخت ویدیو در ${first.provider} طول کشید و تمام نشد. کمی بعد دوباره بزن.`;
  if (first.error === "MUSIC_TASK_TIMEOUT") return `ساخت آهنگ در ${first.provider} طول کشید و تمام نشد. کمی بعد دوباره بزن.`;
  if (first.error === "TASK_ID_MISSING") return `${first.provider} شناسهٔ کار برنگرداند. آدرس یا مدل را بررسی کن.`;
  if (/^HTTP_\d+$/.test(first.error)) return `${first.provider} پاسخ ${first.status} داد. آدرس، مدل و کلید را بررسی کن.`;
  return `ساخت رسانه انجام نشد. آخرین خطا از ${adapterLabel ?? first.provider}: ${first.error}`;
}
