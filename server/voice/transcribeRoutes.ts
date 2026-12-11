import type { Hono } from "hono";
import type { AppEnv } from "../env";
import { isUuid, readBody, requireMember } from "../lib/api";
import { createServiceRoleClient } from "../supabase";
import { decryptSecret, providerKeyAad } from "../providerSecrets";

const BUCKET = "sk-private-files";
/** Speech-to-text services usually accept 25 MB per request. */
const MAX_AUDIO_BYTES = 25 * 1024 * 1024;
const TRANSCRIBE_PATTERN = /(whisper|transcri|speech[\s-]?to[\s-]?text|stt|audio[\s-]?text|nova-2|scribe)/i;

type VoiceModel = { modelId: string; catalogKey: string; providerId: string; endpoint: string };

/**
 * Picks the first enabled model in the "voice" category that can turn audio into text,
 * following the admin order of that category.
 */
async function pickTranscriptionModel(svc: NonNullable<ReturnType<typeof createServiceRoleClient>>, userId: string): Promise<VoiceModel | null> {
  const { data } = await svc
    .from("ai_model_categories")
    .select("sort_order,enabled,ai_models(id,catalog_key,enabled,availability_status,provider_connection_id,provider_connections(id,endpoint,enabled))")
    .eq("category", "voice")
    .eq("enabled", true)
    .order("sort_order", { ascending: true })
    .limit(50);
  void userId;
  for (const row of data ?? []) {
    type Row = { ai_models?: { id: string; catalog_key: string; enabled: boolean; availability_status: string; provider_connection_id: string; provider_connections?: Array<{ id: string; endpoint: string | null; enabled: boolean }> } };
    const model = ((row as unknown as Row).ai_models) as undefined | { id: string; catalog_key: string; enabled: boolean; availability_status: string; provider_connection_id: string; provider_connections?: Array<{ id: string; endpoint: string | null; enabled: boolean }> };
    if (!model || model.enabled !== true || model.availability_status !== "available") continue;
    if (!TRANSCRIBE_PATTERN.test(model.catalog_key)) continue;
    const provider = model.provider_connections?.[0];
    if (!provider?.enabled || !provider.endpoint) continue;
    return { modelId: model.id, catalogKey: model.catalog_key, providerId: provider.id, endpoint: provider.endpoint };
  }
  return null;
}

/** Turns a recorded voice message into text, so the chat model can read it. */
export function registerTranscribeRoutes(app: Hono<AppEnv>): void {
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

    const model = await pickTranscriptionModel(svc, session.user.id);
    // No transcription model in the voice category: the audio file is still sent, only without text.
    if (!model) return c.json({ supported: false, text: null });

    const { data: claimed } = await svc.rpc("claim_provider_key", { p_provider_id: model.providerId, p_exclude: [] });
    const claim = Array.isArray(claimed) ? claimed[0] : null;
    if (!claim) return c.json({ supported: false, text: null });

    const apiKey = await decryptSecret(
      claim.r_ciphertext as string,
      providerKeyAad(claim.r_id as string, model.providerId),
    );
    if (!apiKey) return c.json({ supported: false, text: null });

    const { data: blob, error: downloadError } = await svc.storage.from(BUCKET).download(String(file.object_key));
    if (downloadError || !blob) return c.json({ error: "AUDIO_READ_FAILED" }, 502);

    const form = new FormData();
    form.append("file", blob, `voice.${String(file.mime_type).includes("ogg") ? "ogg" : String(file.mime_type).includes("mp4") ? "mp4" : "webm"}`);
    form.append("model", model.catalogKey);
    form.append("response_format", "json");

    let status = 0;
    let transcript: string | null = null;
    try {
      const response = await fetch(`${model.endpoint.replace(/\/+$/, "")}/audio/transcriptions`, {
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
    } catch {
      status = 0;
    }
    await svc.rpc("report_provider_key_result", {
      p_key_id: claim.r_id,
      p_status: status,
      p_tokens: 0,
      p_retry_after_seconds: null,
      p_error: status ? null : "no response",
    });

    // A failed transcription is not a failed file: the audio is still attached to the message.
    if (!transcript) return c.json({ supported: true, text: null });
    return c.json({ supported: true, text: transcript });
  });
}
