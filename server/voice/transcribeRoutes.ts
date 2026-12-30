import type { Hono } from "hono";
import type { AppEnv } from "../env";
import { isUuid, readBody, requireMember } from "../lib/api";
import { createServiceRoleClient } from "../supabase";
import { decryptSecret, providerKeyAad } from "../providerSecrets";
import { selectTranscriptionModel, type TranscriptionCandidate } from "../lib/voiceModels";
import { cloudflareAccountBase, isCloudflareAi } from "../providers/modelList";
import { envProviderKey, envTranscribeTarget } from "../lib/envProviders";

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

const BUCKET = "sk-private-files";
/** Speech-to-text services usually accept 25 MB per request. */
const MAX_AUDIO_BYTES = 25 * 1024 * 1024;

/**
 * Picks the first enabled model in the "voice" category that can turn audio into text,
 * following the admin order of that category.
 */
async function pickTranscriptionModel(svc: NonNullable<ReturnType<typeof createServiceRoleClient>>): Promise<TranscriptionCandidate | null> {
  const { data } = await svc
    .from("ai_model_categories")
    .select("sort_order,enabled,ai_models(id,catalog_key,enabled,availability_status,provider_connection_id,provider_connections(id,endpoint,enabled))")
    .eq("category", "voice")
    .eq("enabled", true)
    .order("sort_order", { ascending: true })
    .limit(50);
  type ProviderRow = { id: string; endpoint: string | null; enabled: boolean };
  type Row = {
    sort_order: number;
    enabled: boolean;
    ai_models?: {
      id: string; catalog_key: string; enabled: boolean; availability_status: string; provider_connection_id: string;
      // PostgREST returns an object for a many-to-one join; some clients wrap it in an array.
      provider_connections?: ProviderRow[] | ProviderRow | null;
    } | null;
  };
  const candidates: TranscriptionCandidate[] = [];
  for (const row of (data ?? []) as unknown as Row[]) {
    const model = row.ai_models;
    const relation = model?.provider_connections;
    const provider = Array.isArray(relation) ? relation[0] : relation ?? null;
    if (!model || !provider) continue;
    candidates.push({
      modelId: model.id,
      catalogKey: model.catalog_key,
      enabled: model.enabled === true && row.enabled === true,
      availability: model.availability_status,
      providerId: provider.id,
      providerEnabled: provider.enabled === true,
      endpoint: provider.endpoint,
      sortOrder: Number(row.sort_order) || 0,
    });
  }
  return selectTranscriptionModel(candidates);
}

/** Turns a recorded voice message into text, so the chat model can read it. */
export function registerTranscribeRoutes(app: Hono<AppEnv>): void {
  // "Can a voice note become text right now?" The panel disables the microphone when the answer is no.
  app.get("/api/v1/voice/status", async c => {
    await requireMember(c);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ ready: false, reason: "SERVER_NOT_CONFIGURED" });
    const model = await pickTranscriptionModel(svc).catch(() => null);
    const ready = Boolean(model) || Boolean(envTranscribeTarget());
    return c.json({ ready, reason: ready ? null : "TRANSCRIPTION_NOT_CONFIGURED" });
  });

  app.post("/api/v1/voice/transcribe", async c => {
    const session = await requireMember(c);
    const body = await readBody(c);
    if (!isUuid(body.fileId)) return c.json({ error: "INVALID_FILE" }, 400);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);

    const { data: file } = await svc
      .from("files")
      .select("id,object_key,mime_type,size_bytes,owner_id")
      .eq("id", body.fileId)
      .maybeSingle();
    if (!file || file.owner_id !== session.user.id) return c.json({ error: "FILE_NOT_FOUND" }, 404);
    if (!String(file.mime_type ?? "").startsWith("audio/")) return c.json({ error: "NOT_AUDIO" }, 415);
    if (Number(file.size_bytes ?? 0) > MAX_AUDIO_BYTES) return c.json({ error: "AUDIO_TOO_LARGE" }, 413);

    const model = await pickTranscriptionModel(svc);
    // First the voice category's own model; if it is missing or has no usable key, the Worker's
    // Groq Whisper key is the fallback. With neither, the member types instead of sending audio.
    let providerId = model?.providerId ?? "";
    let catalogKey = model?.catalogKey ?? "";
    let endpoint = model?.endpoint ? String(model.endpoint).replace(/\/+$/, "") : "";
    let apiKey: string | null = null;
    let keyRowId: string | null = null;
    let keyProviderId = model?.providerId ?? "";
    if (model) {
      const { data: claimed } = await svc.rpc("claim_provider_key", { p_provider_id: model.providerId, p_exclude: [] });
      const claim = Array.isArray(claimed) ? claimed[0] : null;
      if (claim) {
        const decrypted = await decryptSecret(
          claim.r_ciphertext as string,
          providerKeyAad(claim.r_id as string, model.providerId),
        );
        if (decrypted) {
          apiKey = decrypted;
          keyRowId = String(claim.r_id);
          keyProviderId = model.providerId;
        }
      }
    }
    const envTarget = envTranscribeTarget();
    if (!apiKey && envTarget) {
      const envKey = envProviderKey(envTarget.providerId);
      if (envKey) {
        apiKey = envKey;
        providerId = envTarget.providerId;
        catalogKey = envTarget.model;
        endpoint = envTarget.endpoint;
      }
    }
    if (!apiKey) {
      return c.json({ supported: false, reason: model || envTarget ? "NO_TRANSCRIPTION_KEY" : "NO_TRANSCRIPTION_MODEL", text: null });
    }

    const { data: blob, error: downloadError } = await svc.storage.from(BUCKET).download(String(file.object_key));
    if (downloadError || !blob) return c.json({ error: "AUDIO_READ_FAILED" }, 502);

    let status = 0;
    let transcript: string | null = null;
    try {
      if (isCloudflareAi({ endpoint })) {
        // Workers AI has no OpenAI /audio/transcriptions route: whisper runs on /ai/run/<model>.
        const accountBase = cloudflareAccountBase(endpoint);
        if (!accountBase) throw new Error("INVALID_CLOUDFLARE_ENDPOINT");
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const audio = /whisper-large-v3-turbo/i.test(catalogKey) ? toBase64(bytes) : Array.from(bytes);
        const response = await fetch(`${accountBase}/ai/run/${catalogKey}`, {
          method: "POST",
          headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({ audio }),
          signal: AbortSignal.timeout(45_000),
        });
        status = response.status;
        if (response.ok) {
          const payload = (await response.json().catch(() => ({}))) as { result?: { text?: string }; text?: string };
          const text = payload.result?.text ?? payload.text;
          transcript = typeof text === "string" ? text.trim().slice(0, 20_000) : null;
        }
      } else {
        const form = new FormData();
        form.append("file", blob, `voice.${String(file.mime_type).includes("ogg") ? "ogg" : String(file.mime_type).includes("mp4") ? "mp4" : "webm"}`);
        form.append("model", catalogKey);
        form.append("response_format", "json");
        const response = await fetch(`${endpoint}/audio/transcriptions`, {
          method: "POST",
          headers: { Authorization: `Bearer ${apiKey}` },
          body: form,
          signal: AbortSignal.timeout(45_000),
        });
        status = response.status;
        if (response.ok) {
          const payload = (await response.json().catch(() => ({}))) as { text?: string };
          transcript = typeof payload.text === "string" ? payload.text.trim().slice(0, 20_000) : null;
        }
      }
    } catch {
      status = 0;
    }
    if (keyRowId) {
      await svc.rpc("report_provider_key_result", {
        p_key_id: keyRowId,
        p_status: status,
        p_tokens: 0,
        p_retry_after_seconds: null,
        p_error: status ? null : "no response",
      });
    }

    // The model is there but the answer was empty: the member is told, so no silent dead end.
    if (!transcript) return c.json({ supported: true, reason: "TRANSCRIPTION_FAILED", text: null });
    return c.json({ supported: true, reason: null, text: transcript });
  });
}
