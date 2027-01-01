import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Workspace routes with the real Hono handlers and an in-memory database.
 * Only the auth session is replaced, so validation, owner scoping, versions and
 * restore run for real. Another member's workspace and version must look missing.
 */
const USER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const WS1 = "aaaaaaaa-1111-4111-8111-111111111111";
const WS2 = "bbbbbbbb-2222-4222-8222-222222222222";
const WS_EMPTY = "cccccccc-3333-4333-8333-333333333333";

type Row = Record<string, unknown>;

const fake = vi.hoisted(() => ({
  userId: "11111111-1111-4111-8111-111111111111",
  unauthorized: false,
  tables: {} as Record<string, Row[]>,
}));

vi.mock("../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/api")>();
  return {
    ...actual,
    requireMember: async () => {
      if (fake.unauthorized) throw new actual.ApiError(401, "UNAUTHORIZED");
      return { user: { id: fake.userId }, client: makeClient() };
    },
  };
});

const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

class Query {
  private op: "select" | "insert" | "upsert" | "update" | "delete" = "select";
  private patch: Row | null = null;
  private payload: Row[] = [];
  private conflict: string[] = [];
  private filters: Array<(row: Row) => boolean> = [];
  private orderBy: { column: string; ascending: boolean } | null = null;
  private limitCount: number | null = null;

  constructor(private readonly table: string) {}

  select(_columns?: string) { return this; }
  insert(value: Row | Row[]) { this.op = "insert"; this.payload = Array.isArray(value) ? value : [value]; return this; }
  upsert(value: Row | Row[], options?: { onConflict?: string }) {
    this.op = "upsert";
    this.payload = Array.isArray(value) ? value : [value];
    this.conflict = (options?.onConflict ?? "").split(",").filter(Boolean);
    return this;
  }
  update(patch: Row) { this.op = "update"; this.patch = patch; return this; }
  delete() { this.op = "delete"; return this; }
  eq(column: string, value: unknown) { this.filters.push(row => row[column] === value); return this; }
  order(column: string, options?: { ascending?: boolean }) { this.orderBy = { column, ascending: options?.ascending !== false }; return this; }
  limit(count: number) { this.limitCount = count; return this; }

  private rows(): Row[] { return (fake.tables[this.table] ??= []); }
  private filtered(): Row[] { return this.rows().filter(row => this.filters.every(filter => filter(row))); }

  private run(): Row[] {
    if (this.op === "insert") {
      const out: Row[] = [];
      for (const item of this.payload) {
        const row: Row = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...clone(item) };
        this.rows().push(row);
        out.push(clone(row));
      }
      return out;
    }
    if (this.op === "upsert") {
      const out: Row[] = [];
      for (const item of this.payload) {
        const match = this.rows().find(row => this.conflict.length > 0 && this.conflict.every(key => row[key] === item[key]));
        if (match) { Object.assign(match, clone(item)); out.push(clone(match)); }
        else {
          const row: Row = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...clone(item) };
          this.rows().push(row);
          out.push(clone(row));
        }
      }
      return out;
    }
    if (this.op === "update") {
      const matched = this.filtered();
      for (const row of matched) Object.assign(row, clone(this.patch ?? {}));
      return matched.map(clone);
    }
    if (this.op === "delete") {
      const matched = new Set(this.filtered());
      fake.tables[this.table] = this.rows().filter(row => !matched.has(row));
      return [...matched].map(clone);
    }
    let result = this.filtered();
    if (this.orderBy) {
      const { column, ascending } = this.orderBy;
      result = [...result].sort((a, b) => {
        const left = a[column] as number | string;
        const right = b[column] as number | string;
        return (left < right ? -1 : left > right ? 1 : 0) * (ascending ? 1 : -1);
      });
    }
    if (this.limitCount !== null) result = result.slice(0, this.limitCount);
    return result.map(clone);
  }

  async maybeSingle() { return { data: this.run()[0] ?? null, error: null }; }
  async single() {
    const rows = this.run();
    return rows[0] ? { data: rows[0], error: null } : { data: null, error: { message: "not found" } };
  }
  then(onFulfilled: (value: { data: Row[]; error: null }) => unknown, onRejected?: (reason: unknown) => unknown) {
    return Promise.resolve({ data: this.run(), error: null }).then(onFulfilled, onRejected);
  }
}

function makeClient() {
  return { from: (table: string) => new Query(table) };
}

import { Hono } from "hono";
import type { AppEnv } from "../env";
import { registerCodingWorkspaceRoutes } from "./workspaceRoutes";

const testApp = new Hono<AppEnv>();
testApp.onError((error, c) => {
  const known = error as { status?: unknown; code?: unknown };
  if (typeof known.status === "number" && typeof known.code === "string") {
    return c.json({ error: known.code }, known.status as 400);
  }
  return c.json({ error: "INTERNAL_ERROR" }, 500);
});
registerCodingWorkspaceRoutes(testApp);

const request = (path: string, init?: RequestInit) => testApp.request(`http://test${path}`, {
  ...init,
  headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
});

function seed() {
  fake.tables = {
    workspaces: [
      { id: WS1, owner_id: USER, name: "Work", slug: "work", description: null, updated_at: "2027-01-01T00:00:00.000Z" },
      { id: WS2, owner_id: OTHER, name: "Other", slug: "other", description: null, updated_at: "2027-01-01T00:00:00.000Z" },
      { id: WS_EMPTY, owner_id: USER, name: "Empty", slug: "empty", description: null, updated_at: "2027-01-01T00:00:00.000Z" },
    ],
    coding_files: [],
    coding_file_versions: [],
  };
}

const save = (workspaceId: string, path: string, content: string) =>
  request("/api/coding/workspace/file", { method: "PUT", body: JSON.stringify({ workspaceId, path, content }) });

beforeEach(() => {
  fake.userId = USER;
  fake.unauthorized = false;
  seed();
});
afterEach(() => { vi.restoreAllMocks(); });

describe("workspace isolation", () => {
  it("refuses an anonymous call", async () => {
    fake.unauthorized = true;
    const response = await request(`/api/coding/workspace?workspaceId=${WS1}`);
    expect(response.status).toBe(401);
  });

  it("hides another member's workspace on every route as a plain 404", async () => {
    fake.userId = OTHER;
    expect((await request(`/api/coding/workspace?workspaceId=${WS1}`)).status).toBe(404);
    expect((await request(`/api/coding/workspace/file?workspaceId=${WS1}&path=index.html`)).status).toBe(404);
    expect((await request(`/api/coding/workspace/versions?workspaceId=${WS1}`)).status).toBe(404);
    expect((await request(`/api/coding/workspace/preview?workspaceId=${WS1}`)).status).toBe(404);
    expect((await save(WS1, "index.html", "hacked")).status).toBe(404);
  });

  it("keeps one member's files out of another member's workspace list", async () => {
    await save(WS1, "mine.txt", "my secret");
    fake.userId = OTHER;
    const own = await request(`/api/coding/workspace?workspaceId=${WS2}`);
    expect(own.status).toBe(200);
    const body = await own.json() as { files: Array<{ path: string }>; versions: unknown[] };
    expect(body.files).toEqual([]);
    expect(body.versions).toEqual([]);
    const read = await request(`/api/coding/workspace/file?workspaceId=${WS2}&path=mine.txt`);
    expect(read.status).toBe(404);
  });

  it("does not restore another member's version into my workspace", async () => {
    await save(WS1, "index.html", "mine");
    const versions = await request(`/api/coding/workspace/versions?workspaceId=${WS1}`);
    const list = (await versions.json() as { versions: Array<{ id: string }> }).versions;
    fake.userId = OTHER;
    const response = await request("/api/coding/workspace/restore", {
      method: "POST", body: JSON.stringify({ workspaceId: WS2, versionId: list[0].id }),
    });
    expect(response.status).toBe(404);
    expect((await response.json() as { error: string }).error).toBe("VERSION_NOT_FOUND");
  });
});

describe("files, versions and restore", () => {
  it("saves a file, lists it, reads it and stores a version each time", async () => {
    const first = await save(WS1, "src/app.ts", "const a = 1;");
    expect(first.status).toBe(200);
    const firstBody = await first.json() as { file: { path: string }; version: { version: number; reason: string } };
    expect(firstBody.file.path).toBe("src/app.ts");
    expect(firstBody.version).toMatchObject({ version: 1, reason: "manual" });

    const second = await save(WS1, "index.html", "<h1>one</h1>");
    expect((await second.json() as { version: { version: number } }).version.version).toBe(2);

    const list = await request(`/api/coding/workspace?workspaceId=${WS1}`);
    const body = await list.json() as { files: Array<{ path: string; size: number }>; versions: Array<{ version: number; reason: string }> };
    expect(body.files.map(file => file.path)).toEqual(["index.html", "src/app.ts"]);
    expect(body.versions.map(item => item.version)).toEqual([2, 1]);

    const read = await request(`/api/coding/workspace/file?workspaceId=${WS1}&path=src/app.ts`);
    expect(read.status).toBe(200);
    expect((await read.json() as { file: { content: string } }).file.content).toBe("const a = 1;");
  });

  it("rejects unsafe paths and an empty workspace has no preview", async () => {
    const bad = await save(WS1, "../outside.txt", "x");
    expect(bad.status).toBe(400);
    expect((await bad.json() as { error: string }).error).toBe("INVALID_PATH");
    const preview = await request(`/api/coding/workspace/preview?workspaceId=${WS_EMPTY}`);
    expect(preview.status).toBe(404);
    expect((await preview.json() as { error: string }).error).toBe("NO_PREVIEW");
  });

  it("restores an earlier version and keeps the state before the restore", async () => {
    await save(WS1, "index.html", "<h1>v1</h1>");
    const v1Response = await save(WS1, "style.css", "h1{color:red}");
    expect(v1Response.status).toBe(200);
    // At this point the workspace is version 2: index v1 + style.css.
    const v2 = (await (await request(`/api/coding/workspace/versions?workspaceId=${WS1}`)).json() as { versions: Array<{ id: string; version: number }> }).versions[0];
    expect(v2.version).toBe(2);
    await save(WS1, "index.html", "<h1>v2</h1>");
    await save(WS1, "app.js", "console.log('x')");

    const restored = await request("/api/coding/workspace/restore", {
      method: "POST", body: JSON.stringify({ workspaceId: WS1, versionId: v2.id }),
    });
    expect(restored.status).toBe(200);
    const restoredBody = await restored.json() as { restored: boolean; files: Array<{ path: string }>; version: { reason: string; version: number } };
    expect(restoredBody.restored).toBe(true);
    expect(restoredBody.files.map(file => file.path)).toEqual(["index.html", "style.css"]);
    expect(restoredBody.version.reason).toBe("restore");

    const index = await request(`/api/coding/workspace/file?workspaceId=${WS1}&path=index.html`);
    expect((await index.json() as { file: { content: string } }).file.content).toBe("<h1>v1</h1>");
    const app = await request(`/api/coding/workspace/file?workspaceId=${WS1}&path=app.js`);
    expect(app.status).toBe(404);

    const versions = (await (await request(`/api/coding/workspace/versions?workspaceId=${WS1}`)).json() as { versions: Array<{ version: number; reason: string; fileCount: number }> }).versions;
    // v3 = <h1>v2</h1>, v4 = + app.js, v5 = before-restore (3 files), v6 = restore (2 files).
    expect(versions.map(item => item.version)).toEqual([6, 5, 4, 3, 2, 1]);
    expect(versions.find(item => item.version === 5)).toMatchObject({ reason: "before-restore", fileCount: 3 });
    expect(versions[0]).toMatchObject({ reason: "restore", fileCount: 2 });

    // Restoring the oldest version also removes files that did not exist then.
    const v1 = versions.find(item => item.version === 1)!;
    const restoreV1 = await request("/api/coding/workspace/restore", {
      method: "POST", body: JSON.stringify({ workspaceId: WS1, versionId: v1.id }),
    });
    expect(restoreV1.status).toBe(200);
    const afterV1 = await request(`/api/coding/workspace?workspaceId=${WS1}`);
    expect((await afterV1.json() as { files: Array<{ path: string }> }).files.map(file => file.path)).toEqual(["index.html"]);
    const oldIndex = await request(`/api/coding/workspace/file?workspaceId=${WS1}&path=index.html`);
    expect((await oldIndex.json() as { file: { content: string } }).file.content).toBe("<h1>v1</h1>");
  });

  it("deletes a workspace file and keeps the removed state as a version", async () => {
    await save(WS1, "index.html", "<h1>one</h1>");
    await save(WS1, "old.txt", "remove me");
    const removed = await request("/api/coding/workspace/file", {
      method: "DELETE", body: JSON.stringify({ workspaceId: WS1, path: "old.txt" }),
    });
    expect(removed.status).toBe(200);
    const removedBody = await removed.json() as { deleted: boolean; version: { reason: string; fileCount: number } };
    expect(removedBody.deleted).toBe(true);
    expect(removedBody.version).toMatchObject({ reason: "delete", fileCount: 1 });
    expect((await request(`/api/coding/workspace/file?workspaceId=${WS1}&path=old.txt`)).status).toBe(404);
    const list = await request(`/api/coding/workspace?workspaceId=${WS1}`);
    expect((await list.json() as { files: Array<{ path: string }> }).files.map(file => file.path)).toEqual(["index.html"]);
    // Another member cannot delete a file in this workspace.
    fake.userId = OTHER;
    const foreign = await request("/api/coding/workspace/file", {
      method: "DELETE", body: JSON.stringify({ workspaceId: WS1, path: "index.html" }),
    });
    expect(foreign.status).toBe(404);
  });

  it("says 404 for an unknown version id", async () => {
    const response = await request("/api/coding/workspace/restore", {
      method: "POST", body: JSON.stringify({ workspaceId: WS1, versionId: "dddddddd-4444-4444-8444-444444444444" }),
    });
    expect(response.status).toBe(404);
  });
});

describe("live preview route", () => {
  it("returns one self-contained html with local css/js inlined and the report id", async () => {
    await save(WS1, "index.html", '<html><head><link rel="stylesheet" href="style.css"></head><body><h1>Hi</h1><script src="app.js"></script></body></html>');
    await save(WS1, "style.css", "h1{color:blue}");
    await save(WS1, "app.js", "window.ok = true;");
    const response = await request(`/api/coding/workspace/preview?workspaceId=${WS1}&reportId=run-42`);
    expect(response.status).toBe(200);
    const body = await response.json() as { entry: string; html: string; missing: string[] };
    expect(body.entry).toBe("index.html");
    expect(body.html).toContain("h1{color:blue}");
    expect(body.html).toContain("window.ok = true;");
    expect(body.html).toContain("sk-preview-report");
    expect(body.html).toContain('"run-42"');
    expect(body.missing).toEqual([]);
  });
});
