/** Each member brings a Turso database. The token only ever opens that member's own URL. */
import type { Fetcher } from "../integrations/github";
import { tokenEnd } from "../integrations/github";

export function normalizeTursoUrl(input: string): string {
  const raw = input.trim().replace(/\/+$/, "");
  if (!raw) return "";
  const withScheme = raw.startsWith("libsql://") ? raw.replace("libsql://", "https://") : raw;
  if (!/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(withScheme)) return "";
  return withScheme;
}

type PipelineResult = { results?: Array<{ type?: string; response?: { type?: string; result?: { rows?: unknown[][] } }; error?: { message?: string } }> };

async function pipeline(fetcher: Fetcher, url: string, token: string, statements: string[]) {
  const response = await fetcher(`${url}/v2/pipeline`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ requests: statements.map(sql => ({ type: "execute", stmt: { sql } })) }),
  });
  const data = (await response.json().catch(() => ({}))) as PipelineResult;
  const first = data.results?.[0];
  const message = first?.error?.message ?? (response.ok ? "" : `TURSO_${response.status}`);
  return { ok: response.ok && !first?.error, status: response.status, rows: first?.response?.result?.rows ?? [], message };
}

export async function tursoTest(fetcher: Fetcher, input: { url: string; token: string }) {
  const url = normalizeTursoUrl(input.url);
  if (!url || !input.token) return { ok: false, message: "INVALID_TURSO_URL" };
  const result = await pipeline(fetcher, url, input.token, ["select 1 as ok"]);
  return { ok: result.ok, message: result.ok ? "TURSO_CONNECTED" : result.message };
}

/** Makes the sample table `_sk_probe` and one row, so the member can see it in their own database. */
export async function tursoCreateProbe(fetcher: Fetcher, input: { url: string; token: string }) {
  const url = normalizeTursoUrl(input.url);
  if (!url || !input.token) return { ok: false, message: "INVALID_TURSO_URL" };
  const created = await pipeline(fetcher, url, input.token, [
    "create table if not exists _sk_probe (id integer primary key, note text, created_at text)",
    `insert into _sk_probe (note, created_at) values ('hello from Ai.Skteam', '${new Date().toISOString()}')`,
    "select count(*) from _sk_probe",
  ]);
  if (!created.ok) return { ok: false, message: created.message };
  return { ok: true, message: "TURSO_PROBE_READY", rows: created.rows };
}

/**
 * A row is only usable by its owner. This is what keeps one member's database away
 * from another member, and keeps the SK Team database out of every such call.
 */
export function ownedTursoRow<T extends { owner_id: string }>(row: T | null, requesterId: string): T | null {
  if (!row) return null;
  return row.owner_id === requesterId ? row : null;
}

export function tursoPublicState(
  row: { url: string; token_end: string; last_tested_at: string | null; status: string; last_error?: string | null } | null,
  options: { readError?: string | null } = {},
) {
  if (!row) {
    return {
      connected: false, url: null, tokenEnd: null, status: "inactive", lastTestedAt: null,
      reason: options.readError ? "READ_FAILED" : "NOT_CONNECTED",
      detail: options.readError
        ? `Turso وصل نیست: خواندن وضعیت اتصال انجام نشد (${options.readError.slice(0, 160)}).`
        : "Turso وصل نیست: هنوز پایگاه و توکنی برای این حساب ذخیره نشده است. نشانی libsql و توکن پایگاه خودت را وارد کن.",
    };
  }
  if (row.status !== "active") {
    return {
      connected: false, url: row.url, tokenEnd: row.token_end, status: row.status, lastTestedAt: row.last_tested_at,
      reason: "LAST_TEST_FAILED",
      detail: `Turso وصل نیست: ${row.last_error?.trim() || "آخرین تست اتصال موفق نبود. توکن و نشانی پایگاه را بررسی کن."}`,
    };
  }
  return { connected: true, url: row.url, tokenEnd: row.token_end, status: row.status, lastTestedAt: row.last_tested_at, reason: null, detail: null };
}

export { tokenEnd };
