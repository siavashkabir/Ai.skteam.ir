import { beforeEach, describe, expect, it } from "vitest";
import { SCHEMA, cacheGet, cacheInvalidate, cacheSet, logUsage, resetTursoForTests, usageSummary, type SqlRunner } from "./turso";

function fakeDb(options: { failExecute?: boolean } = {}) {
  const executed: Array<{ sql: string; args: unknown[] }> = [];
  let batches = 0;
  const kv = new Map<string, { value: string; expires_at: number }>();
  const db: SqlRunner = {
    async batch(statements) { batches++; expect(statements.length).toBe(SCHEMA.length); },
    async execute(statement) {
      const stmt = typeof statement === "string" ? { sql: statement, args: [] as unknown[] } : { sql: statement.sql, args: statement.args ?? [] };
      executed.push(stmt);
      if (options.failExecute) throw new Error("turso down");
      if (stmt.sql.startsWith("SELECT value")) { const hit = kv.get(String(stmt.args[0])); return { rows: hit && hit.expires_at > Number(stmt.args[1]) ? [{ value: hit.value }] : [] }; }
      if (stmt.sql.startsWith("INSERT INTO kv_cache")) kv.set(String(stmt.args[0]), { value: String(stmt.args[1]), expires_at: Number(stmt.args[2]) });
      if (stmt.sql.startsWith("DELETE FROM kv_cache")) { const prefix = String(stmt.args[0]).slice(0, -1); for (const key of [...kv.keys()]) if (key.startsWith(prefix)) kv.delete(key); }
      if (stmt.sql.includes("GROUP BY day")) return { rows: [{ day: "2026-12-07", model: "m1", requests: 3, tokens: 900, credits: 2, failures: 1 }] };
      return { rows: [] };
    },
  };
  return { db, executed, batches: () => batches };
}

describe("Turso helpers", () => {
  beforeEach(() => resetTursoForTests());

  it("caches values until they expire, and invalidates by prefix", async () => {
    const { db } = fakeDb();
    await cacheSet("runtime:chat", { chain: [1, 2] }, 60, db, 1_000);
    await cacheSet("runtime:coding", { chain: [3] }, 60, db, 1_000);
    await cacheSet("other:x", 1, 60, db, 1_000);
    expect(await cacheGet("runtime:chat", db, 30_000)).toEqual({ chain: [1, 2] });
    expect(await cacheGet("runtime:chat", db, 62_000)).toBeNull();
    await cacheInvalidate("runtime:", db);
    expect(await cacheGet("runtime:coding", db, 2_000)).toBeNull();
    expect(await cacheGet("other:x", db, 2_000)).toBe(1);
  });

  it("creates the schema only once per instance", async () => {
    const { db, batches } = fakeDb();
    await cacheSet("a", 1, 10, db);
    await cacheGet("a", db);
    await logUsage({ userId: "u", category: "chat", status: "ok" }, db);
    expect(batches()).toBe(1);
  });

  it("writes one usage row with sensible defaults", async () => {
    const { db, executed } = fakeDb();
    await logUsage({ userId: "u1", category: "chat", status: "ok", providerName: "Groq", model: "m", totalTokens: 120, credits: 1, attempts: 2, latencyMs: 800 }, db, 5_000);
    const insert = executed.find(e => e.sql.includes("INSERT INTO usage_logs"))!;
    expect(insert.args.length).toBe(17);
    expect(insert.args[0]).toBe(5_000);
    expect(insert.args[1]).toBe("u1");
    expect(insert.args[11]).toBe(120);
  });

  it("never throws and returns safe fallbacks when Turso is missing or failing", async () => {
    await logUsage({ userId: "u", category: "chat", status: "error" }, null);
    expect(await cacheGet("k", null)).toBeNull();
    expect(await usageSummary(7, null)).toBeNull();
    const { db } = fakeDb({ failExecute: true });
    await logUsage({ userId: "u", category: "chat", status: "ok" }, db);
    await cacheSet("k", 1, 10, db);
    expect(await cacheGet("k", db)).toBeNull();
    expect(await usageSummary(7, db)).toBeNull();
  });

  it("summarises usage per day and model", async () => {
    const { db } = fakeDb();
    expect(await usageSummary(7, db, 10 * 86_400_000)).toEqual([{ day: "2026-12-07", model: "m1", requests: 3, tokens: 900, credits: 2, failures: 1 }]);
  });
});
