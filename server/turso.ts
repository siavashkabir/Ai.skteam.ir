import { env } from "./env";

/** The slice of the libSQL client we use (lets tests pass a fake). */
export interface SqlRunner {
  execute(statement: string | { sql: string; args?: Array<string | number | null> }): Promise<{ rows: Array<Record<string, unknown>> }>;
  batch(statements: Array<string | { sql: string; args?: Array<string | number | null> }>, mode?: "write" | "read" | "deferred"): Promise<unknown>;
}

export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS usage_logs (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     ts INTEGER NOT NULL,
     user_id TEXT NOT NULL,
     conversation_id TEXT,
     message_id TEXT,
     category TEXT NOT NULL,
     provider_id TEXT,
     provider_name TEXT,
     key_id TEXT,
     model TEXT,
     prompt_tokens INTEGER NOT NULL DEFAULT 0,
     completion_tokens INTEGER NOT NULL DEFAULT 0,
     total_tokens INTEGER NOT NULL DEFAULT 0,
     credits INTEGER NOT NULL DEFAULT 0,
     latency_ms INTEGER,
     attempts INTEGER,
     status TEXT NOT NULL,
     error_code TEXT
   )`,
  "CREATE INDEX IF NOT EXISTS usage_logs_ts ON usage_logs(ts)",
  "CREATE INDEX IF NOT EXISTS usage_logs_user_ts ON usage_logs(user_id, ts)",
  `CREATE TABLE IF NOT EXISTS kv_cache (
     key TEXT PRIMARY KEY,
     value TEXT NOT NULL,
     expires_at INTEGER NOT NULL
   )`,
];

let shared: SqlRunner | null | undefined;
let schemaReady: Promise<void> | null = null;
let factory: ((url: string, authToken: string) => SqlRunner) | null = null;

/** The Worker entry registers `createClient` from `@libsql/client/web` here (keeps this file testable without the package). */
export function setTursoFactory(create: (url: string, authToken: string) => SqlRunner): void {
  factory = create;
  shared = undefined;
}

/** libSQL over HTTP (works in Workers). Null when Turso is not configured or no client was registered. */
export function getTurso(): SqlRunner | null {
  if (shared !== undefined) return shared;
  const url = env.TURSO_DATABASE_URL?.trim();
  const authToken = env.TURSO_AUTH_TOKEN?.trim();
  shared = url && authToken && factory ? factory(url, authToken) : null;
  return shared;
}

/** Creates the tables once per Worker instance (one request). Failures are swallowed: Turso is optional. */
export async function ensureSchema(db: SqlRunner): Promise<void> {
  schemaReady ??= db.batch(SCHEMA, "write").then(() => undefined).catch(() => { schemaReady = null; });
  await schemaReady;
}

export function resetTursoForTests(): void {
  shared = undefined;
  schemaReady = null;
}

// ---- Cache (model catalogue, routing chain, prompts; never secrets) ---------------------------------
export async function cacheGet<T>(key: string, db: SqlRunner | null = getTurso(), now = Date.now()): Promise<T | null> {
  if (!db) return null;
  try {
    await ensureSchema(db);
    const result = await db.execute({ sql: "SELECT value FROM kv_cache WHERE key = ? AND expires_at > ?", args: [key, now] });
    const raw = result.rows[0]?.value;
    return typeof raw === "string" ? (JSON.parse(raw) as T) : null;
  } catch { return null; }
}

export async function cacheSet(key: string, value: unknown, ttlSeconds: number, db: SqlRunner | null = getTurso(), now = Date.now()): Promise<void> {
  if (!db) return;
  try {
    await ensureSchema(db);
    await db.execute({ sql: "INSERT INTO kv_cache (key, value, expires_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, expires_at = excluded.expires_at", args: [key, JSON.stringify(value), now + ttlSeconds * 1000] });
  } catch { /* cache is best effort */ }
}

/** Drops cached entries whose key starts with `prefix` (call after the admin changes models, keys or prompts). */
export async function cacheInvalidate(prefix: string, db: SqlRunner | null = getTurso()): Promise<void> {
  if (!db) return;
  try {
    await ensureSchema(db);
    await db.execute({ sql: "DELETE FROM kv_cache WHERE key LIKE ?", args: [`${prefix.replace(/[%_]/g, "")}%`] });
  } catch { /* best effort */ }
}

// ---- Usage logs --------------------------------------------------------------------------------------
export type UsageLog = {
  userId: string; conversationId?: string | null; messageId?: string | null; category: string;
  providerId?: string | null; providerName?: string | null; keyId?: string | null; model?: string | null;
  promptTokens?: number; completionTokens?: number; totalTokens?: number; credits?: number;
  latencyMs?: number | null; attempts?: number | null; status: "ok" | "partial" | "error"; errorCode?: string | null;
};

/** Fire-and-forget friendly: never throws. Use with `ctx.waitUntil`. */
export async function logUsage(entry: UsageLog, db: SqlRunner | null = getTurso(), now = Date.now()): Promise<void> {
  if (!db) return;
  try {
    await ensureSchema(db);
    await db.execute({
      sql: `INSERT INTO usage_logs (ts, user_id, conversation_id, message_id, category, provider_id, provider_name, key_id, model, prompt_tokens, completion_tokens, total_tokens, credits, latency_ms, attempts, status, error_code)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [now, entry.userId, entry.conversationId ?? null, entry.messageId ?? null, entry.category, entry.providerId ?? null, entry.providerName ?? null, entry.keyId ?? null, entry.model ?? null,
        entry.promptTokens ?? 0, entry.completionTokens ?? 0, entry.totalTokens ?? 0, entry.credits ?? 0, entry.latencyMs ?? null, entry.attempts ?? null, entry.status, entry.errorCode ?? null],
    });
  } catch { /* logging must never affect a request */ }
}

export type UsageSummaryRow = { day: string; model: string | null; requests: number; tokens: number; credits: number; failures: number };

export async function usageSummary(days: number, db: SqlRunner | null = getTurso(), now = Date.now()): Promise<UsageSummaryRow[] | null> {
  if (!db) return null;
  try {
    await ensureSchema(db);
    const since = now - Math.min(Math.max(Math.floor(days), 1), 90) * 86_400_000;
    const result = await db.execute({
      sql: `SELECT date(ts / 1000, 'unixepoch') AS day, model, COUNT(*) AS requests, COALESCE(SUM(total_tokens), 0) AS tokens, COALESCE(SUM(credits), 0) AS credits,
                   SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END) AS failures
            FROM usage_logs WHERE ts >= ? GROUP BY day, model ORDER BY day DESC, tokens DESC LIMIT 500`,
      args: [since],
    });
    return result.rows.map(row => ({ day: String(row.day), model: row.model === null || row.model === undefined ? null : String(row.model), requests: Number(row.requests), tokens: Number(row.tokens), credits: Number(row.credits), failures: Number(row.failures) }));
  } catch { return null; }
}

export type UsageBreakdownRow = { day: string; model: string | null; category: string; requests: number; tokens: number; credits: number; failures: number };

/**
 * Usage grouped by day, model and category. The admin sees the model name; a member page shows
 * only the category totals.
 */
export async function usageBreakdown(days: number, db: SqlRunner | null = getTurso(), now = Date.now()): Promise<UsageBreakdownRow[] | null> {
  if (!db) return null;
  try {
    await ensureSchema(db);
    const since = now - Math.min(Math.max(Math.floor(days), 1), 90) * 86_400_000;
    const result = await db.execute({
      sql: `SELECT date(ts / 1000, 'unixepoch') AS day, model, category, COUNT(*) AS requests,
                   COALESCE(SUM(total_tokens), 0) AS tokens, COALESCE(SUM(credits), 0) AS credits,
                   SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END) AS failures
            FROM usage_logs WHERE ts >= ? GROUP BY day, model, category ORDER BY day DESC LIMIT 500`,
      args: [since],
    });
    return result.rows.map(row => ({
      day: String(row.day),
      model: row.model === null || row.model === undefined ? null : String(row.model),
      category: String(row.category ?? "chat"),
      requests: Number(row.requests),
      tokens: Number(row.tokens),
      credits: Number(row.credits),
      failures: Number(row.failures),
    }));
  } catch { return null; }
}

export async function usageBreakdownForUser(userId: string, days: number, db: SqlRunner | null = getTurso(), now = Date.now()): Promise<UsageBreakdownRow[] | null> {
  if (!db) return null;
  try {
    await ensureSchema(db);
    const since = now - Math.min(Math.max(Math.floor(days), 1), 90) * 86_400_000;
    const result = await db.execute({
      sql: `SELECT date(ts / 1000, 'unixepoch') AS day, model, category, COUNT(*) AS requests,
                   COALESCE(SUM(total_tokens), 0) AS tokens, COALESCE(SUM(credits), 0) AS credits,
                   SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END) AS failures
            FROM usage_logs WHERE ts >= ? AND user_id = ? GROUP BY day, model, category ORDER BY day DESC LIMIT 500`,
      args: [since, userId],
    });
    return result.rows.map(row => ({
      day: String(row.day),
      model: row.model === null || row.model === undefined ? null : String(row.model),
      category: String(row.category ?? "chat"),
      requests: Number(row.requests),
      tokens: Number(row.tokens),
      credits: Number(row.credits),
      failures: Number(row.failures),
    }));
  } catch { return null; }
}

