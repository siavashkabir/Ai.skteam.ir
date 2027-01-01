/**
 * Stored per-member coding workspace. Every query is scoped to the owner id AND the
 * workspace id, and the tables also have owner-only row level security. A row of another
 * member is never returned, so it looks exactly like a missing row (404).
 */
import {
  MAX_WORKSPACE_FILES, fileSize, normalizeWorkspacePath, snapshotFiles, validateContent, versionLabel,
  type FileMeta, type WorkspaceFile,
} from "./workspace";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type DbClient = { from(table: string): any };

export type WorkspaceRow = { id: string; name: string; slug: string | null; description: string | null; updated_at: string | null };
export type VersionMeta = { id: string; version: number; label: string; reason: string; created_at: string; fileCount: number };
export type WorkspaceFailure = { ok: false; code: string; status: number; detailFa: string };

const fail = (code: string, status: number, detailFa: string): WorkspaceFailure => ({ ok: false, code, status, detailFa });
const errorText = (error: unknown) => String((error as { message?: unknown } | null)?.message ?? "DB_ERROR");

export async function findWorkspace(client: DbClient, ownerId: string, workspaceId: string): Promise<WorkspaceRow | null> {
  const { data } = await client.from("workspaces")
    .select("id,name,slug,description,updated_at")
    .eq("id", workspaceId).eq("owner_id", ownerId).maybeSingle();
  return (data as WorkspaceRow | null) ?? null;
}

export async function listFiles(client: DbClient, ownerId: string, workspaceId: string): Promise<FileMeta[]> {
  const { data } = await client.from("coding_files")
    .select("path,content,updated_at")
    .eq("owner_id", ownerId).eq("workspace_id", workspaceId)
    .order("path", { ascending: true }).limit(MAX_WORKSPACE_FILES + 20);
  return ((data ?? []) as WorkspaceFile[]).map(file => ({
    path: file.path, size: fileSize(file.content ?? ""), updated_at: file.updated_at ?? null,
  }));
}

export async function readWorkspaceFile(client: DbClient, ownerId: string, workspaceId: string, path: string): Promise<WorkspaceFile | null> {
  const safe = normalizeWorkspacePath(path);
  if (!safe) return null;
  const { data } = await client.from("coding_files")
    .select("path,content,updated_at")
    .eq("owner_id", ownerId).eq("workspace_id", workspaceId).eq("path", safe).maybeSingle();
  return (data as WorkspaceFile | null) ?? null;
}

export async function readAllFiles(client: DbClient, ownerId: string, workspaceId: string): Promise<WorkspaceFile[]> {
  const { data } = await client.from("coding_files")
    .select("path,content,updated_at")
    .eq("owner_id", ownerId).eq("workspace_id", workspaceId)
    .order("path", { ascending: true }).limit(MAX_WORKSPACE_FILES + 20);
  return (data ?? []) as WorkspaceFile[];
}

export async function listVersions(client: DbClient, ownerId: string, workspaceId: string): Promise<VersionMeta[]> {
  const { data } = await client.from("coding_file_versions")
    .select("id,version,label,reason,files,created_at")
    .eq("owner_id", ownerId).eq("workspace_id", workspaceId)
    .order("version", { ascending: false }).limit(50);
  return ((data ?? []) as Array<{ id: string; version: number; label: string; reason: string; files: unknown; created_at: string }>)
    .map(row => ({
      id: row.id, version: Number(row.version), label: row.label, reason: row.reason,
      created_at: row.created_at, fileCount: Array.isArray(row.files) ? row.files.length : 0,
    }));
}

async function createVersion(
  client: DbClient, ownerId: string, workspaceId: string, files: WorkspaceFile[], reason: string, label?: string,
): Promise<{ ok: true; version: VersionMeta } | WorkspaceFailure> {
  const snapshot = snapshotFiles(files);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const { data: last } = await client.from("coding_file_versions")
      .select("version").eq("owner_id", ownerId).eq("workspace_id", workspaceId)
      .order("version", { ascending: false }).limit(1).maybeSingle();
    const next = Number((last as { version?: unknown } | null)?.version ?? 0) + 1;
    const row = {
      owner_id: ownerId, workspace_id: workspaceId, version: next,
      label: (label ?? versionLabel(reason)).slice(0, 120), reason, files: snapshot,
    };
    const { data, error } = await client.from("coding_file_versions").insert(row)
      .select("id,version,label,reason,created_at").single();
    if (!error && data) {
      const saved = data as { id: string; version: number; label: string; reason: string; created_at: string };
      return { ok: true, version: { ...saved, version: Number(saved.version), fileCount: snapshot.length } };
    }
    // 23505: two saves at the same instant took the same version number; read it again.
    if ((error as { code?: string } | null)?.code !== "23505") break;
  }
  return fail("VERSION_SAVE_FAILED", 502, "ذخیرهٔ نسخه در ورک‌اسپیس انجام نشد؛ کمی بعد دوباره تلاش کن.");
}

/** Saves one file and creates an immutable snapshot version of the whole workspace. */
export async function writeWorkspaceFile(
  client: DbClient, ownerId: string, workspaceId: string,
  input: { path: string; content: string; label?: string; reason?: string },
): Promise<{ ok: true; file: WorkspaceFile; version: VersionMeta } | WorkspaceFailure> {
  const path = normalizeWorkspacePath(input.path);
  if (!path) return fail("INVALID_PATH", 400, "مسیر فایل معتبر نیست. مسیر نسبی مثل src/app.ts بده.");
  const checked = validateContent(input.content);
  if (!checked.ok) return fail(checked.code, checked.code === "FILE_TOO_LARGE" ? 413 : 400, checked.detailFa);

  const current = await readAllFiles(client, ownerId, workspaceId);
  if (!current.some(file => file.path === path) && current.length >= MAX_WORKSPACE_FILES) {
    return fail("WORKSPACE_FULL", 413, `این ورک‌اسپیس به سقف ${MAX_WORKSPACE_FILES} فایل رسیده است.`);
  }
  const now = new Date().toISOString();
  const { error } = await client.from("coding_files").upsert({
    owner_id: ownerId, workspace_id: workspaceId, path, content: checked.content, updated_at: now,
  }, { onConflict: "owner_id,workspace_id,path" });
  if (error) return fail("FILE_SAVE_FAILED", 502, `ذخیرهٔ فایل انجام نشد: ${errorText(error)}`);

  const nextFiles = current.some(file => file.path === path)
    ? current.map(file => (file.path === path ? { ...file, content: checked.content, updated_at: now } : file))
    : [...current, { path, content: checked.content, updated_at: now }];
  const version = await createVersion(client, ownerId, workspaceId, nextFiles, input.reason ?? "save", input.label);
  if (!version.ok) return version;
  return { ok: true, file: { path, content: checked.content, updated_at: now }, version: version.version };
}

/** Restores every file to one saved snapshot. The state before the restore is saved too. */
export async function restoreWorkspaceVersion(
  client: DbClient, ownerId: string, workspaceId: string, versionId: string,
): Promise<{ ok: true; files: FileMeta[]; version: VersionMeta } | WorkspaceFailure> {
  const { data } = await client.from("coding_file_versions")
    .select("id,version,files")
    .eq("id", versionId).eq("owner_id", ownerId).eq("workspace_id", workspaceId).maybeSingle();
  if (!data) return fail("VERSION_NOT_FOUND", 404, "این نسخه در ورک‌اسپیس تو پیدا نشد.");
  const raw = (data as { files?: unknown }).files;
  const target: WorkspaceFile[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      const row = item as { path?: unknown; content?: unknown };
      const path = normalizeWorkspacePath(row.path);
      const content = typeof row.content === "string" ? row.content : null;
      if (path && content !== null && content.length <= 200_000) target.push({ path, content });
    }
  }
  const current = await readAllFiles(client, ownerId, workspaceId);
  if (!filesEqual(current, target)) {
    const before = await createVersion(client, ownerId, workspaceId, current, "before-restore");
    if (!before.ok) return before;
  }
  const targetPaths = new Set(target.map(file => file.path));
  for (const file of current) {
    if (targetPaths.has(file.path)) continue;
    await client.from("coding_files").delete()
      .eq("owner_id", ownerId).eq("workspace_id", workspaceId).eq("path", file.path);
  }
  const now = new Date().toISOString();
  for (const file of target) {
    const { error } = await client.from("coding_files").upsert({
      owner_id: ownerId, workspace_id: workspaceId, path: file.path, content: file.content, updated_at: now,
    }, { onConflict: "owner_id,workspace_id,path" });
    if (error) return fail("RESTORE_FAILED", 502, `برگشت به نسخه انجام نشد: ${errorText(error)}`);
  }
  const after = await readAllFiles(client, ownerId, workspaceId);
  const version = await createVersion(client, ownerId, workspaceId, after, "restore");
  if (!version.ok) return version;
  return {
    ok: true,
    files: after.map(file => ({ path: file.path, size: fileSize(file.content), updated_at: file.updated_at ?? null })),
    version: version.version,
  };
}

/** Removes one file from the workspace and saves a new snapshot of the result. */
export async function deleteWorkspaceFile(
  client: DbClient, ownerId: string, workspaceId: string, pathInput: string,
): Promise<{ ok: true; version: VersionMeta } | WorkspaceFailure> {
  const path = normalizeWorkspacePath(pathInput);
  if (!path) return fail("INVALID_PATH", 400, "مسیر فایل معتبر نیست.");
  const current = await readAllFiles(client, ownerId, workspaceId);
  if (!current.some(file => file.path === path)) return fail("FILE_NOT_FOUND", 404, `فایل ${path} در ورک‌اسپیس نیست.`);
  const { error } = await client.from("coding_files").delete()
    .eq("owner_id", ownerId).eq("workspace_id", workspaceId).eq("path", path);
  if (error) return fail("FILE_DELETE_FAILED", 502, `حذف فایل انجام نشد: ${errorText(error)}`);
  const version = await createVersion(client, ownerId, workspaceId, current.filter(file => file.path !== path), "delete");
  if (!version.ok) return version;
  return { ok: true, version: version.version };
}

/** Files whose content is identical on both sides, used to avoid an empty snapshot. */
export function filesEqual(a: WorkspaceFile[], b: WorkspaceFile[]): boolean {
  const left = snapshotFiles(a);
  const right = snapshotFiles(b);
  return left.length === right.length && left.every((file, index) => file.path === right[index].path && file.content === right[index].content);
}
