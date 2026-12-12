import type { SupabaseClient } from "@supabase/supabase-js";
import { decryptSecret, providerKeyAad } from "../providerSecrets";
import { cloudflareAccountBase, isCloudflareAi } from "../providers/modelList";

export type MediaKind = "image" | "video" | "music" | "voice";
export const MEDIA_KINDS: MediaKind[] = ["image", "video", "music", "voice"];

export type MediaRequest = {
  url: string;
  method: "POST" | "GET";
  headers: Record<string, string>;
  body: string | null;
};

export type MediaOutput = { kind: MediaKind; bytes: Uint8Array; mimeType: string; extension: string };

export type MediaAdapter = {
  id: string;
  label: string;
  kinds: MediaKind[];
  /** True when this adapter handles the connection (by provider name or a metadata hint). */
  matches(connection: { provider_name?: string | null; display_name?: string | null; endpoint?: string | null; metadata?: Record<string, unknown> | null }): boolean;
  build(input: { endpoint: string; model: string | null; apiKey: string; prompt: string; kind: MediaKind; spec: Record<string, unknown> }): MediaRequest | null;
  parse(payload: unknown, kind: MediaKind): MediaOutput[];
};

function base64Bytes(value: string): Uint8Array {
  const clean = value.replace(/^data:[^,]+,/, "");
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

/** Cloudflare Workers AI: the prompt model returns JSON with base64, or the raw bytes. */
const workersAi: MediaAdapter = {
  id: "workers-ai",
  label: "Cloudflare Workers AI",
  kinds: ["image", "voice"],
  matches: connection => isCloudflareAi(connection),
  build: ({ endpoint, model, apiKey, prompt, kind }) => {
    const base = cloudflareAccountBase(endpoint);
    if (!base) return null;
    // A text model (the chat default) cannot draw: an image job uses the image model.
    const imageModel = "@cf/black-forest-labs/flux-1-schnell";
    const voiceModel = "@cf/openai/whisper-large-v3-turbo";
    const chosen = kind === "image" ? imageModel : kind === "voice" ? voiceModel : model;
    if (!chosen) return null;
    return {
      url: `${base}/ai/run/${chosen.replace(/^\/+/, "")}`,
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(kind === "image" ? { prompt, steps: 4 } : { prompt }),
    };
  },
  parse: (payload, kind) => {
    const record = (payload ?? {}) as { result?: { image?: string; audio?: string }; image?: string; audio?: string };
    const result = record.result ?? record;
    const encoded = result.image ?? result.audio;
    if (typeof encoded === "string" && encoded.length > 100) {
      return [{ kind, bytes: base64Bytes(encoded), mimeType: kind === "image" ? "image/png" : "audio/mpeg", extension: kind === "image" ? "png" : "mp3" }];
    }
    return [];
  },
};

/** Everypixel: used for video (and stock image) work. The response is a list of URLs or a redirect. */
const everypixel: MediaAdapter = {
  id: "everypixel",
  label: "Everypixel",
  kinds: ["video", "image"],
  matches: connection => /everypixel/i.test(`${connection.provider_name ?? ""} ${connection.display_name ?? ""} ${connection.endpoint ?? ""}`),
  // Everypixel takes HTTP Basic auth (Client ID:Client Secret). Its video API analyses a video,
  // it does not render one, so a generation job reports "link only" instead of a fake file.
  build: ({ endpoint, apiKey, prompt }) => {
    const base = endpoint.replace(/\/+$/, "");
    return {
      url: `${base}/keywords?url=${encodeURIComponent(prompt)}&num_keywords=3`,
      method: "GET",
      headers: { Authorization: `Basic ${btoa(apiKey)}` },
      body: null,
    };
  },
  parse: (payload, kind) => {
    const record = (payload ?? {}) as { data?: Array<{ url?: string; image?: string; video?: string; preview?: string }>; url?: string };
    const first = record.data?.[0];
    const link = first?.video ?? first?.url ?? record.url ?? null;
    // A link is not a file: the job says "download needed" instead of pretending an output exists.
    if (!link) return [];
    return [{ kind, bytes: new TextEncoder().encode(JSON.stringify({ url: link })), mimeType: "application/json", extension: "json" }];
  },
};

/** MusicAPI: text to music. The answer usually carries an audio link. */
const musicApi: MediaAdapter = {
  id: "musicapi",
  label: "MusicAPI",
  kinds: ["music", "voice"],
  matches: connection => /musicapi|music api/i.test(`${connection.provider_name ?? ""} ${connection.display_name ?? ""} ${connection.endpoint ?? ""}`),
  // MusicAPI: POST /sonic/create returns a task id, then /sonic/task/<id> returns the audio URL.
  build: ({ endpoint, apiKey, prompt }) => {
    const base = endpoint.replace(/\/+$/, "");
    return {
      url: `${base}/sonic/create`,
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ custom_mode: false, mv: "sonic-v5", gpt_description_prompt: prompt.slice(0, 200) }),
    };
  },
  parse: (payload, kind) => {
    const record = (payload ?? {}) as { audio?: string; audio_url?: string; url?: string; task_id?: string; data?: Array<{ audio_url?: string; url?: string }> };
    const link = record.audio_url ?? record.audio ?? record.url ?? record.data?.[0]?.audio_url ?? record.data?.[0]?.url ?? null;
    if (typeof link === "string" && link.startsWith("data:")) {
      return [{ kind, bytes: base64Bytes(link), mimeType: "audio/mpeg", extension: "mp3" }];
    }
    if (!link) return [];
    return [{ kind, bytes: new TextEncoder().encode(JSON.stringify({ url: link })), mimeType: "application/json", extension: "json" }];
  },
};

/** Any other OpenAI-style provider: one JSON POST to the endpoint the owner typed. */
const generic: MediaAdapter = {
  id: "generic",
  label: "سازگار با OpenAI",
  kinds: ["image", "video", "music", "voice"],
  matches: () => false,
  build: ({ endpoint, model, apiKey, prompt }) => ({
    url: endpoint,
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ model, prompt }),
  }),
  parse: (payload, kind) => {
    const record = (payload ?? {}) as { data?: Array<{ b64_json?: string; url?: string }>; audio?: string; url?: string };
    const first = record.data?.[0];
    const encoded = first?.b64_json ?? record.audio;
    if (typeof encoded === "string") {
      return [{ kind, bytes: base64Bytes(encoded), mimeType: kind === "image" ? "image/png" : kind === "voice" ? "audio/mpeg" : "application/octet-stream", extension: kind === "image" ? "png" : kind === "music" || kind === "voice" ? "mp3" : "bin" }];
    }
    const link = first?.url ?? record.url;
    if (!link) return [];
    return [{ kind, bytes: new TextEncoder().encode(JSON.stringify({ url: link })), mimeType: "application/json", extension: "json" }];
  },
};

export const MEDIA_ADAPTERS: MediaAdapter[] = [workersAi, everypixel, musicApi];

/** The adapter for a connection: an explicit `metadata.adapter` wins, then the provider name. */
export function adapterFor(connection: { provider_name?: string | null; display_name?: string | null; endpoint?: string | null; metadata?: Record<string, unknown> | null }): MediaAdapter {
  const hint = String(connection.metadata?.adapter ?? "").trim().toLowerCase();
  if (hint) {
    const found = MEDIA_ADAPTERS.find(adapter => adapter.id === hint);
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
};

/** Connections that can serve this kind, in the owner's order (metadata.media_order, then creation). */
export function mediaChain(connections: MediaConnection[], kind: MediaKind): MediaConnection[] {
  return connections
    .filter(connection => connection.enabled === true && connection.endpoint)
    .filter(connection => {
      const adapter = adapterFor(connection);
      const declared = Array.isArray(connection.metadata?.media_kinds) ? (connection.metadata!.media_kinds as string[]) : adapter.kinds;
      return declared.includes(kind);
    })
    .sort((a, b) => Number(a.metadata?.media_order ?? 100) - Number(b.metadata?.media_order ?? 100));
}

export type MediaRunResult =
  | { ok: true; provider: string; adapter: string; output: MediaOutput }
  | { ok: false; attempts: Array<{ provider: string; status: number; error: string }> };

/**
 * Tries each media provider in order and returns the first real file.
 * A provider that answers with a link (not a file) does not count as a finished job.
 */
export async function generateMedia(
  svc: SupabaseClient,
  input: { kind: MediaKind; prompt: string; spec: Record<string, unknown>; connections: MediaConnection[] },
): Promise<MediaRunResult> {
  const attempts: Array<{ provider: string; status: number; error: string }> = [];
  for (const connection of mediaChain(input.connections, input.kind)) {
    const adapter = adapterFor(connection);
    const { data: claimed } = await svc.rpc("claim_provider_key", { p_provider_id: connection.id, p_exclude: [] });
    const claim = Array.isArray(claimed) ? claimed[0] : null;
    if (!claim) { attempts.push({ provider: String(connection.display_name ?? connection.provider_name), status: 0, error: "NO_KEY" }); continue; }
    const apiKey = await decryptSecret(String(claim.r_ciphertext), providerKeyAad(String(claim.r_id), connection.id));
    if (!apiKey) { attempts.push({ provider: String(connection.display_name ?? connection.provider_name), status: 0, error: "KEY_DECRYPT_FAILED" }); continue; }
    const request = adapter.build({
      endpoint: String(connection.endpoint),
      model: connection.default_model,
      apiKey,
      prompt: input.prompt,
      kind: input.kind,
      spec: input.spec,
    });
    if (!request) { attempts.push({ provider: adapter.label, status: 0, error: "PROVIDER_NOT_READY" }); continue; }
    try {
      const response = await fetch(request.url, {
        method: request.method,
        headers: request.headers,
        body: request.body,
        signal: AbortSignal.timeout(120_000),
      });
      await svc.rpc("report_provider_key_result", {
        p_key_id: claim.r_id, p_status: response.status, p_tokens: 0, p_retry_after_seconds: null,
        p_error: response.ok ? null : `MEDIA_HTTP_${response.status}`,
      });
      if (!response.ok) { attempts.push({ provider: adapter.label, status: response.status, error: `HTTP_${response.status}` }); continue; }
      const type = String(response.headers.get("content-type") ?? "");
      let outputs: MediaOutput[] = [];
      if (type.includes("application/json")) outputs = adapter.parse(await response.json().catch(() => null), input.kind);
      else if (type.startsWith("image/") || type.startsWith("audio/") || type.startsWith("video/")) {
        const bytes = new Uint8Array(await response.arrayBuffer());
        const extension = type.includes("png") ? "png" : type.includes("wav") ? "wav" : type.includes("mp4") ? "mp4" : type.includes("webp") ? "webp" : "bin";
        outputs = [{ kind: input.kind, bytes, mimeType: type.split(";")[0], extension }];
      }
      const usable = outputs.find(output => output.mimeType !== "application/json");
      if (usable) return { ok: true, provider: String(connection.display_name ?? connection.provider_name), adapter: adapter.id, output: usable };
      attempts.push({ provider: adapter.label, status: response.status, error: "PROVIDER_RETURNED_LINK_ONLY" });
    } catch (error) {
      attempts.push({ provider: adapter.label, status: 0, error: error instanceof Error ? error.message.slice(0, 160) : "MEDIA_REQUEST_FAILED" });
    }
  }
  return { ok: false, attempts };
}
