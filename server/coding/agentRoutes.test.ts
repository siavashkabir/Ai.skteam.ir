import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Agent routes end to end with the real Hono handlers, the real agent loop and the real
 * workspace store over an in-memory database. Only the auth session and the panel's coding
 * model call are replaced, so the steps, workspace writes, versions, stop and preview report
 * all run for real.
 */
const USER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const WS1 = "aaaaaaaa-1111-4111-8111-111111111111";
const WS2 = "bbbbbbbb-2222-4222-8222-222222222222";

type Row = Record<string, unknown>;
type Answer = { text?: string; error?: string; model?: string };

const fake = vi.hoisted(() => ({
  userId: "11111111-1111-4111-8111-111111111111",
  tables: {} as Record<string, Row[]>,
  answers: [] as Answer[],
  prompts: [] as string[],
}));

vi.mock("../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/api")>();
  return {
    ...actual,
    requireMember: async () => ({ user: { id: fake.userId }, client: makeClient() }),
  };
});

vi.mock("../chat", () => ({
  runPromptForJob: async (input: { prompt: string; category: string }) => {
    fake.prompts.push(`${input.category}:${input.prompt}`);
    const next = fake.answers.shift() ?? { text: '{"tool":"done","summary":"تمام شد"}' };
    if (next.error) throw Object.assign(new Error(next.error), { code: next.error });
    return { text: next.text ?? "", model: next.model ?? "coding-model", latencyMs: 5 };
  },
}));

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
import { registerCodingAgentRoutes } from "./agentRoutes";

const testApp = new Hono<AppEnv>();
testApp.onError((error, c) => {
  const known = error as { status?: unknown; code?: unknown };
  if (typeof known.status === "number" && typeof known.code === "string") {
    return c.json({ error: known.code }, known.status as 400);
  }
  return c.json({ error: "INTERNAL_ERROR" }, 500);
});
registerCodingAgentRoutes(testApp);

const request = (path: string, init?: RequestInit) => testApp.request(`http://test${path}`, {
  ...init,
  headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
});

const json = (value: unknown) => JSON.stringify(value);

beforeEach(() => {
  fake.userId = USER;
  fake.answers = [];
  fake.prompts = [];
  fake.tables = {
    workspaces: [
      { id: WS1, owner_id: USER, name: "Work", slug: "work", description: null, updated_at: "2027-01-01T00:00:00.000Z" },
      { id: WS2, owner_id: OTHER, name: "Other", slug: "other", description: null, updated_at: "2027-01-01T00:00:00.000Z" },
    ],
    workspace_integrations: [],
    coding_files: [],
    coding_file_versions: [],
    coding_agent_runs: [],
  };
});

describe("agent run routes", () => {
  it("works on the member's own workspace: writes files, makes versions and saves every step", async () => {
    fake.answers = [
      { text: json({ tool: "list_files" }) },
      { text: json({ tool: "write_file", path: "index.html", content: "<h1>سلام</h1>" }) },
      { text: json({ tool: "read_file", path: "index.html" }) },
      { text: json({ tool: "done", summary: "صفحه ساخته شد" }) },
    ];
    const started = await request("/api/coding/agent", {
      method: "POST", body: JSON.stringify({ workspaceId: WS1, request: "یک صفحه بساز", branch: "skteam/agent" }),
    });
    expect(started.status).toBe(202);
    const startedBody = await started.json() as { run: { id: string; status: string } };
    expect(startedBody.run.status).toBe("running");

    // The coding category of the panel was asked, never a hard-coded model.
    expect(fake.prompts.length).toBeGreaterThan(0);
    expect(fake.prompts[0]).toMatch(/^coding:/);
    expect(fake.prompts[0]).toContain("یک صفحه بساز");

    const detail = await request(`/api/coding/agent/${startedBody.run.id}`);
    expect(detail.status).toBe(200);
    const run = (await detail.json() as { run: { status: string; summary: string; model: string; detailFa: string; steps: Array<{ key: string; status: string; command?: string }> } }).run;
    expect(run.status).toBe("green");
    expect(run.summary).toBe("صفحه ساخته شد");
    expect(run.detailFa).toBe("صفحه ساخته شد");
    expect(run.model).toBe("coding-model");
    expect(run.steps.map(step => step.key)).toEqual(["read", "edit", "read", "done"]);

    // The file is in the stored workspace and a version was kept.
    expect(fake.tables.coding_files).toHaveLength(1);
    expect(fake.tables.coding_files[0]).toMatchObject({ owner_id: USER, workspace_id: WS1, path: "index.html", content: "<h1>سلام</h1>" });
    expect(fake.tables.coding_file_versions.length).toBe(1);
    expect(fake.tables.coding_file_versions[0]).toMatchObject({ owner_id: USER, workspace_id: WS1, reason: "agent" });
  });

  it("records a failed command step with its real output", async () => {
    // No GitHub integration in this test: the terminal tool must say so instead of faking success.
    fake.answers = [
      { text: json({ tool: "run_command", command: "npm test" }) },
      { text: json({ tool: "done", summary: "تست اجرا نشد چون گیت‌هاب وصل نیست" }) },
    ];
    const started = await request("/api/coding/agent", {
      method: "POST", body: JSON.stringify({ workspaceId: WS1, request: "تست را اجرا کن" }),
    });
    const { run } = await started.json() as { run: { id: string } };
    const detail = await (await request(`/api/coding/agent/${run.id}`)).json() as { run: { status: string; steps: Array<{ key: string; status: string; command?: string; detail: string }> } };
    const commandStep = detail.run.steps.find(step => step.key === "command");
    expect(commandStep?.command).toBe("npm test");
    expect(commandStep?.status).toBe("failed");
    expect(commandStep?.detail).toContain("گیت‌هاب");
    expect(fake.prompts[1]).toContain("گیت‌هاب");
  });

  it("gives a clear Persian error when the coding model is not configured", async () => {
    fake.answers = [{ error: "AI_NOT_CONFIGURED" }];
    const started = await request("/api/coding/agent", {
      method: "POST", body: JSON.stringify({ workspaceId: WS1, request: "کار" }),
    });
    const { run } = await started.json() as { run: { id: string } };
    const detail = await (await request(`/api/coding/agent/${run.id}`)).json() as { run: { status: string; reason: string; detailFa: string; steps: Array<{ status: string }> } };
    expect(detail.run.status).toBe("failed");
    expect(detail.run.reason).toBe("AI_NOT_CONFIGURED");
    expect(detail.run.detailFa).toContain("هیچ مدل کدنویسی");
    expect(detail.run.steps.some(step => step.status === "failed")).toBe(true);
    expect(fake.tables.coding_files).toHaveLength(0);
  });

  it("refuses another member's workspace and another member's run", async () => {
    fake.userId = OTHER;
    const foreignStart = await request("/api/coding/agent", {
      method: "POST", body: JSON.stringify({ workspaceId: WS1, request: "کار" }),
    });
    expect(foreignStart.status).toBe(404);
    expect((await foreignStart.json() as { error: string }).error).toBe("WORKSPACE_NOT_FOUND");

    const seeded = { id: "dddddddd-4444-4444-8444-444444444444", owner_id: USER, workspace_id: WS1, repo: "workspace", branch: "skteam/agent", request: "x", status: "running", steps: [], edits: [], preview: {} };
    fake.tables.coding_agent_runs.push(seeded);
    expect((await request(`/api/coding/agent/${seeded.id}`)).status).toBe(404);
    expect((await request(`/api/coding/agent/${seeded.id}/stop`, { method: "POST" })).status).toBe(404);
    expect((await request(`/api/coding/agent/${seeded.id}/preview-report`, {
      method: "POST", body: JSON.stringify({ reportId: "x", opened: true, consoleErrors: [] }),
    })).status).toBe(404);
  });

  it("stops a run for its owner", async () => {
    const seeded = { id: "eeeeeeee-5555-4555-8555-555555555555", owner_id: USER, workspace_id: WS1, repo: "workspace", branch: "skteam/agent", request: "x", status: "running", steps: [], edits: [], preview: {} };
    fake.tables.coding_agent_runs.push(seeded);
    const stopped = await request(`/api/coding/agent/${seeded.id}/stop`, { method: "POST" });
    expect(stopped.status).toBe(200);
    expect((await stopped.json() as { run: { status: string } }).run.status).toBe("cancelled");
    const detail = await (await request(`/api/coding/agent/${seeded.id}`)).json() as { run: { status: string; detailFa: string } };
    expect(detail.run.status).toBe("cancelled");
    expect(detail.run.detailFa).toContain("متوقف");
  });

  it("saves what the live preview reported only for the requested report id", async () => {
    const seeded = {
      id: "ffffffff-6666-4666-8666-666666666666", owner_id: USER, workspace_id: WS1, repo: "workspace", branch: "skteam/agent",
      request: "x", status: "running", steps: [], edits: [], preview: { id: "report-1", entry: "index.html" },
    };
    fake.tables.coding_agent_runs.push(seeded);
    const wrong = await request(`/api/coding/agent/${seeded.id}/preview-report`, {
      method: "POST", body: JSON.stringify({ reportId: "other", opened: true, consoleErrors: [] }),
    });
    expect(wrong.status).toBe(409);
    const saved = await request(`/api/coding/agent/${seeded.id}/preview-report`, {
      method: "POST", body: JSON.stringify({ reportId: "report-1", opened: true, consoleErrors: ["boom", 5], title: "Demo", text: "Hello" }),
    });
    expect(saved.status).toBe(200);
    const row = fake.tables.coding_agent_runs.find(item => item.id === seeded.id) as { preview: { report: { opened: boolean; consoleErrors: string[]; title: string; text: string } } };
    expect(row.preview.report).toMatchObject({ opened: true, consoleErrors: ["boom"], title: "Demo", text: "Hello" });
  });

  it("probes the coding category model and reports a failure with the reason", async () => {
    fake.answers = [{ text: '{"tool":"list_files"}', model: "coder-1" }];
    const ok = await request("/api/coding/agent/model", { method: "POST" });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ ok: true, via: "coding", model: "coder-1", configured: true });

    fake.answers = [{ error: "AI_NOT_CONFIGURED" }];
    const failed = await request("/api/coding/agent/model", { method: "POST" });
    expect(failed.status).toBe(503);
    const body = await failed.json() as { ok: boolean; reason: string; detailFa: string; configured: boolean };
    expect(body.ok).toBe(false);
    expect(body.reason).toBe("AI_NOT_CONFIGURED");
    expect(body.detailFa).toContain("هیچ مدل کدنویسی");
    expect(body.configured).toBe(false);
  });
});
