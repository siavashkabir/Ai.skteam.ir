import type { Hono } from "hono";
import type { AppEnv } from "../env";
import { isUuid, readBody, requireMember } from "../lib/api";
import { buildPreviewDocument, normalizeWorkspacePath } from "./workspace";
import {
  deleteWorkspaceFile, findWorkspace, listFiles, listVersions, readAllFiles, readWorkspaceFile, restoreWorkspaceVersion,
  writeWorkspaceFile, type WorkspaceFailure,
} from "./workspaceStore";

const text = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");

function failResponse(c: { json: (body: unknown, status: number) => Response }, failure: WorkspaceFailure): Response {
  return c.json({ error: failure.code, detailFa: failure.detailFa }, failure.status as 400);
}

/** Files, versions, restore and the live preview of the member's own coding workspace. */
export function registerCodingWorkspaceRoutes(app: Hono<AppEnv>): void {
  // The workspace plus the list of its files. Another member's workspace is a plain 404.
  app.get("/api/coding/workspace", async c => {
    const session = await requireMember(c);
    const workspaceId = c.req.query("workspaceId") ?? "";
    if (!isUuid(workspaceId)) return c.json({ error: "INVALID_WORKSPACE" }, 400);
    const workspace = await findWorkspace(session.client, session.user.id, workspaceId);
    if (!workspace) return c.json({ error: "WORKSPACE_NOT_FOUND", detailFa: "این ورک‌اسپیس مال تو نیست یا پیدا نشد." }, 404);
    const [files, versions] = await Promise.all([
      listFiles(session.client, session.user.id, workspaceId),
      listVersions(session.client, session.user.id, workspaceId),
    ]);
    return c.json({ workspace, files, versions: versions.slice(0, 10) });
  });

  app.get("/api/coding/workspace/file", async c => {
    const session = await requireMember(c);
    const workspaceId = c.req.query("workspaceId") ?? "";
    const path = normalizeWorkspacePath(c.req.query("path") ?? "");
    if (!isUuid(workspaceId) || !path) return c.json({ error: "INVALID_INPUT" }, 400);
    const workspace = await findWorkspace(session.client, session.user.id, workspaceId);
    if (!workspace) return c.json({ error: "WORKSPACE_NOT_FOUND" }, 404);
    const file = await readWorkspaceFile(session.client, session.user.id, workspaceId, path);
    if (!file) return c.json({ error: "FILE_NOT_FOUND", detailFa: `فایل ${path} در ورک‌اسپیس تو نیست.` }, 404);
    return c.json({ file: { path: file.path, content: file.content, updatedAt: file.updated_at ?? null } });
  });

  // Saving a file always makes a new version snapshot, so a previous state can be restored.
  app.put("/api/coding/workspace/file", async c => {
    const session = await requireMember(c);
    const body = await readBody(c);
    const workspaceId = text(body.workspaceId, 60);
    const path = typeof body.path === "string" ? body.path : "";
    const content = body.content;
    const label = text(body.label, 120) || undefined;
    if (!isUuid(workspaceId)) return c.json({ error: "INVALID_WORKSPACE" }, 400);
    const workspace = await findWorkspace(session.client, session.user.id, workspaceId);
    if (!workspace) return c.json({ error: "WORKSPACE_NOT_FOUND", detailFa: "این ورک‌اسپیس مال تو نیست یا پیدا نشد." }, 404);
    const saved = await writeWorkspaceFile(session.client, session.user.id, workspaceId, {
      path, content, label, reason: "manual",
    });
    if (!saved.ok) return failResponse(c, saved);
    return c.json({
      file: { path: saved.file.path, size: saved.file.content.length, updatedAt: saved.file.updated_at ?? null },
      version: saved.version,
    });
  });

  // Deleting a workspace file also makes a version, so it can be restored like any other change.
  app.delete("/api/coding/workspace/file", async c => {
    const session = await requireMember(c);
    const body = await readBody(c);
    const workspaceId = text(body.workspaceId, 60);
    const path = text(body.path, 400);
    if (!isUuid(workspaceId) || !path) return c.json({ error: "INVALID_INPUT" }, 400);
    const workspace = await findWorkspace(session.client, session.user.id, workspaceId);
    if (!workspace) return c.json({ error: "WORKSPACE_NOT_FOUND", detailFa: "این ورک‌اسپیس مال تو نیست یا پیدا نشد." }, 404);
    const removed = await deleteWorkspaceFile(session.client, session.user.id, workspaceId, path);
    if (!removed.ok) return failResponse(c, removed);
    return c.json({ deleted: true, path, version: removed.version });
  });

  app.get("/api/coding/workspace/versions", async c => {
    const session = await requireMember(c);
    const workspaceId = c.req.query("workspaceId") ?? "";
    if (!isUuid(workspaceId)) return c.json({ error: "INVALID_WORKSPACE" }, 400);
    const workspace = await findWorkspace(session.client, session.user.id, workspaceId);
    if (!workspace) return c.json({ error: "WORKSPACE_NOT_FOUND" }, 404);
    return c.json({ versions: await listVersions(session.client, session.user.id, workspaceId) });
  });

  // Restore one saved snapshot. The state before the restore is saved as its own version.
  app.post("/api/coding/workspace/restore", async c => {
    const session = await requireMember(c);
    const body = await readBody(c);
    const workspaceId = text(body.workspaceId, 60);
    const versionId = text(body.versionId, 60);
    if (!isUuid(workspaceId) || !isUuid(versionId)) return c.json({ error: "INVALID_INPUT" }, 400);
    const workspace = await findWorkspace(session.client, session.user.id, workspaceId);
    if (!workspace) return c.json({ error: "WORKSPACE_NOT_FOUND", detailFa: "این ورک‌اسپیس مال تو نیست یا پیدا نشد." }, 404);
    const restored = await restoreWorkspaceVersion(session.client, session.user.id, workspaceId, versionId);
    if (!restored.ok) return failResponse(c, restored);
    return c.json({ restored: true, files: restored.files, version: restored.version });
  });

  // Live preview: one self-contained HTML document built from the member's own workspace files.
  app.get("/api/coding/workspace/preview", async c => {
    const session = await requireMember(c);
    const workspaceId = c.req.query("workspaceId") ?? "";
    const entry = c.req.query("path") ?? "";
    const reportId = text(c.req.query("reportId"), 80);
    if (!isUuid(workspaceId)) return c.json({ error: "INVALID_WORKSPACE" }, 400);
    const workspace = await findWorkspace(session.client, session.user.id, workspaceId);
    if (!workspace) return c.json({ error: "WORKSPACE_NOT_FOUND", detailFa: "این ورک‌اسپیس مال تو نیست یا پیدا نشد." }, 404);
    const files = await readAllFiles(session.client, session.user.id, workspaceId);
    const preview = buildPreviewDocument(files, { entry: entry || undefined, reportId: reportId || undefined });
    if (!preview.ok) return c.json({ error: preview.code, detailFa: preview.detailFa }, 404);
    return c.json({ entry: preview.entry, html: preview.html, missing: preview.missing });
  });
}
