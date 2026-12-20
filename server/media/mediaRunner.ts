import type { SupabaseClient } from "@supabase/supabase-js";
import { generateMedia, mediaErrorFa, MEDIA_KINDS, type MediaConnection, type MediaKind } from "./mediaProviders";
import { pickMediaModels, type MediaModelRow } from "./mediaModels";
import { loadReferenceImages, logImageEditUnavailable, type ReferenceImage } from "./imageEdit";

export type MediaJobRow = {
  id: string;
  owner_id: string;
  kind: string;
  status: string;
  prompt: string | null;
  params: Record<string, unknown> | null;
  reservation_id: string | null;
};

export type MediaRunOutcome =
  | { status: "succeeded"; provider: string; adapter: string; outputId: string | null; storagePath: string; mimeType: string }
  | { status: "failed"; reason: string; detail: string; attempts: Array<{ provider: string; status: number; error: string }> };

const BUCKET = "sk-private-files";

/**
 * Runs one reserved media job: pick a model from the catalog, try each provider, store the first
 * real file in the private bucket, and settle the credit reservation (capture on success, release
 * on failure). Shared by the member route and the admin run route so both follow one policy.
 */
export async function runMediaJob(svc: SupabaseClient, job: MediaJobRow, opts: { allowAllProviders?: boolean } = {}): Promise<MediaRunOutcome> {
  const kind = String(job.kind).split(".")[0] as MediaKind;
  const params = (job.params ?? {}) as Record<string, unknown>;
  const isEdit = String(job.kind) === "image.edit" || params.mode === "edit";
  const fail = async (reason: string, detail: string, attempts: Array<{ provider: string; status: number; error: string }> = []): Promise<MediaRunOutcome> => {
    await svc.from("media_jobs").update({ status: "failed", error: `${reason}${detail ? ` · ${detail}` : ""}`.slice(0, 2_000), completed_at: new Date().toISOString() }).eq("id", job.id);
    if (job.reservation_id) await svc.rpc("release_credit_reservation", { p_reservation_id: job.reservation_id, p_reason: `media ${reason}` });
    return { status: "failed", reason, detail, attempts };
  };

  if (!(MEDIA_KINDS as string[]).includes(kind) || kind === "voice") {
    return fail("MEDIA_KIND_NOT_SUPPORTED", "این دستهٔ رسانه اجرا ندارد.");
  }

  // An image edit needs the member's uploaded reference photos; load them from the private bucket.
  let referenceImages: ReferenceImage[] = [];
  if (isEdit) {
    const refs = await loadReferenceImages(svc, job.owner_id, params.referenceFileIds ?? params.attachmentIds);
    if (!refs.ok) return fail(refs.error, refs.detail);
    referenceImages = refs.images;
  }

  const { data: connections } = await svc
    .from("provider_connections")
    .select("id,provider_name,display_name,endpoint,default_model,enabled,member_visible,metadata")
    .eq("enabled", true)
    .limit(100);
  const rows = ((connections ?? []) as Array<MediaConnection & { member_visible?: boolean }>)
    // A member may only use a gateway the owner switched to "برای عضوها".
    .filter(row => opts.allowAllProviders === true || row.member_visible === true);
  if (rows.length === 0) return fail("NO_MEDIA_PROVIDER", "هیچ ارائه‌دهندهٔ رسانه‌ای برای این حساب وصل نیست.");

  const ids = rows.map(row => row.id);
  const { data: models } = await svc
    .from("ai_models")
    .select("provider_connection_id,catalog_key,category,enabled,availability_status,capabilities")
    .in("provider_connection_id", ids)
    .eq("enabled", true)
    .limit(2_000);
  const chosen = pickMediaModels(kind, (models ?? []) as MediaModelRow[], { edit: isEdit });

  await svc.from("media_jobs").update({ status: "running", started_at: new Date().toISOString(), progress: 10 }).eq("id", job.id);
  const result = await generateMedia(svc, {
    kind,
    prompt: String(job.prompt ?? ""),
    spec: params,
    connections: rows,
    models: chosen,
    edit: isEdit,
    referenceImages,
  });

  if (!result.ok) {
    const summary = result.attempts.map(attempt => `${attempt.provider}: ${attempt.error}`).join(" · ").slice(0, 400);
    const reason = mediaErrorFa(result.attempts);
    if (isEdit && result.attempts.some(attempt => attempt.error === "IMAGE_EDIT_NOT_CONFIGURED")) {
      await logImageEditUnavailable(svc, { actorId: job.owner_id, reason: "NO_IMAGE_EDIT_PROVIDER", hint: reason, referenceCount: referenceImages.length });
    }
    return fail("MEDIA_PROVIDER_NOT_READY", reason || summary, result.attempts);
  }

  const path = `${job.owner_id}/media/${job.id}.${result.output.extension}`;
  const upload = await svc.storage.from(BUCKET).upload(path, result.output.bytes, { contentType: result.output.mimeType, upsert: true });
  if (upload.error) return fail("MEDIA_UPLOAD_FAILED", "فایل ساخته شد ولی در فضای ذخیره‌سازی ذخیره نشد.");

  const { data: output, error: outputError } = await svc.from("media_job_outputs").insert({
    job_id: job.id,
    owner_id: job.owner_id,
    kind: result.output.kind,
    storage_path: path,
    mime_type: result.output.mimeType,
    size_bytes: result.output.bytes.byteLength,
    metadata: { provider: result.provider, adapter: result.adapter },
  }).select("id").maybeSingle();
  if (outputError) return fail("MEDIA_OUTPUT_SAVE_FAILED", "فایل ذخیره شد ولی رکورد خروجی ثبت نشد.");

  // An edited photo belongs in the member's own file list right away (like a saved output).
  if (isEdit) {
    const file = await svc.from("files").insert({
      owner_id: job.owner_id,
      object_key: path,
      original_name: `skteam-image-edit-${String(job.id).slice(0, 8)}.${result.output.extension}`,
      mime_type: result.output.mimeType,
      size_bytes: result.output.bytes.byteLength,
    }).select("id").maybeSingle();
    if (file.error) return fail("MEDIA_FILE_SAVE_FAILED", "عکس ویرایش شد ولی در فایل‌های عضو ثبت نشد.");
  }

  await svc.from("media_jobs").update({
    status: "succeeded", progress: 100, completed_at: new Date().toISOString(), error: null, output_paths: [path],
  }).eq("id", job.id);
  if (job.reservation_id) await svc.rpc("commit_credit_reservation", { p_reservation_id: job.reservation_id });
  await svc.rpc("append_media_job_event", {
    p_job_id: job.id,
    p_event_type: "job.succeeded",
    p_payload: { provider: result.provider, adapter: result.adapter, path },
  }).then(() => undefined, () => undefined);

  return { status: "succeeded", provider: result.provider, adapter: result.adapter, outputId: output?.id ?? null, storagePath: path, mimeType: result.output.mimeType };
}
