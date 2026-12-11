import type { Hono } from "hono";
import type { AppEnv } from "./env";
import { allow, isUuid, readBody, requireMember } from "./lib/api";
import { checkUpload, displayName, objectPath, parseObjectPath } from "./lib/files";
import { createServiceRoleClient } from "./supabase";
import { logUsage } from "./turso";

const BUCKET = "sk-private-files";

/**
 * Uploads go straight from the browser to Supabase Storage with a one-time signed URL, so file bytes
 * never pass through the Worker. The Worker only issues the URL and records the file afterwards.
 */
/**
 * Upload failures are logged with the full code so the admin can see what broke.
 * The member only sees a translated sentence.
 */
async function logUploadFailure(userId: string, stage: "url" | "record", code: string, detail?: unknown): Promise<void> {
  await logUsage({
    userId,
    category: "upload",
    status: "error",
    errorCode: `${stage}:${code}${detail ? `:${String(detail).slice(0, 180)}` : ""}`,
  }).catch(() => undefined);
}

export function registerFileRoutes(app: Hono<AppEnv>) {
  app.post("/api/v1/files/upload-url", async c => {
    const session = await requireMember(c);
    allow(c, `upload:${session.user.id}`, { limit: 30, windowMs: 60 * 60_000 });
    const body = await readBody(c);
    const { data: rows } = await session.client.from("files").select("size_bytes").eq("owner_id", session.user.id).limit(5000);
    const usedBytes = (rows ?? []).reduce((sum, row) => sum + Number(row.size_bytes), 0);
    const check = checkUpload({ size: body.size, type: body.type, usedBytes });
    if (!check.ok) {
      await logUploadFailure(session.user.id, "url", check.code, `${String(body.type ?? "")} ${String(body.size ?? "")}`);
      return c.json({ error: check.code }, check.status as 400);
    }
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const fileId = crypto.randomUUID();
    const path = objectPath(session.user.id, fileId, typeof body.name === "string" ? body.name : "file");
    const { data, error } = await svc.storage.from(BUCKET).createSignedUploadUrl(path);
    if (error || !data) {
      await logUploadFailure(session.user.id, "url", "SIGNED_URL_FAILED", error?.message ?? "no data");
      return c.json({ error: "UPLOAD_URL_FAILED" }, 502);
    }
    return c.json({ id: fileId, path: data.path, token: data.token, signedUrl: data.signedUrl, expiresInSec: 7200 });
  });

  // Called after the browser finished the upload: checks the stored object and records its metadata.
  app.post("/api/v1/files", async c => {
    const session = await requireMember(c);
    const body = await readBody(c);
    const parsed = parseObjectPath(session.user.id, body.path);
    if (!parsed) return c.json({ error: "INVALID_FILE_PATH" }, 400);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const { data: listed } = await svc.storage.from(BUCKET).list(session.user.id, { search: parsed.fileName, limit: 5 });
    const object = (listed ?? []).find(item => item.name === parsed.fileName);
    if (!object) {
      await logUploadFailure(session.user.id, "record", "UPLOAD_NOT_FOUND", body.path);
      return c.json({ error: "UPLOAD_NOT_FOUND" }, 404);
    }
    const meta = (object.metadata ?? {}) as { size?: number; mimetype?: string };
    const size = Number(meta.size ?? body.size);
    const mime = typeof meta.mimetype === "string" ? meta.mimetype : String(body.type ?? "");
    const { data: rows } = await session.client.from("files").select("size_bytes").eq("owner_id", session.user.id).limit(5000);
    const check = checkUpload({ size, type: mime, usedBytes: (rows ?? []).reduce((sum, row) => sum + Number(row.size_bytes), 0) });
    if (!check.ok) {
      await svc.storage.from(BUCKET).remove([body.path]); // reject and clean up
      return c.json({ error: check.code }, check.status as 400);
    }
    const workspaceId = isUuid(body.workspaceId) ? body.workspaceId : null;
    const conversationId = isUuid(body.conversationId) ? body.conversationId : null;
    const { data, error } = await svc.from("files").insert({ id: parsed.fileId, owner_id: session.user.id, object_key: body.path, original_name: displayName(String(body.name ?? parsed.fileName)), mime_type: mime, size_bytes: size, workspace_id: workspaceId, conversation_id: conversationId })
      .select("id,original_name,mime_type,size_bytes,scan_status,created_at").single();
    if (error || !data) return c.json({ error: "FILE_RECORD_FAILED" }, 409);
    return c.json({ file: data }, 201);
  });

  app.get("/api/v1/files", async c => {
    const session = await requireMember(c);
    const { data, error } = await session.client.from("files").select("id,original_name,mime_type,size_bytes,scan_status,workspace_id,conversation_id,created_at").eq("owner_id", session.user.id).order("created_at", { ascending: false }).limit(200);
    if (error) return c.json({ error: "FILES_READ_FAILED" }, 502);
    return c.json({ files: data ?? [] });
  });

  app.get("/api/v1/files/:id/download-url", async c => {
    const session = await requireMember(c);
    const id = c.req.param("id");
    if (!isUuid(id)) return c.json({ error: "INVALID_FILE" }, 400);
    const { data: file } = await session.client.from("files").select("object_key,original_name").eq("id", id).eq("owner_id", session.user.id).maybeSingle();
    if (!file) return c.json({ error: "FILE_NOT_FOUND" }, 404);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const { data, error } = await svc.storage.from(BUCKET).createSignedUrl(file.object_key as string, 60, { download: file.original_name as string });
    if (error || !data) return c.json({ error: "DOWNLOAD_URL_FAILED" }, 502);
    return c.json({ url: data.signedUrl, expiresInSec: 60 });
  });

  app.delete("/api/v1/files/:id", async c => {
    const session = await requireMember(c);
    const id = c.req.param("id");
    if (!isUuid(id)) return c.json({ error: "INVALID_FILE" }, 400);
    const { data: file } = await session.client.from("files").select("object_key").eq("id", id).eq("owner_id", session.user.id).maybeSingle();
    if (!file) return c.json({ error: "FILE_NOT_FOUND" }, 404);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    await svc.storage.from(BUCKET).remove([file.object_key as string]);
    const { error } = await svc.from("files").delete().eq("id", id).eq("owner_id", session.user.id);
    if (error) return c.json({ error: "FILE_DELETE_FAILED" }, 502);
    return c.body(null, 204);
  });
}
