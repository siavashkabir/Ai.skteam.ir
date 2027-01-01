import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { usageSummaryFromSupabase } from "./usageFallback";

function fakeService() {
  const rows: Record<string, unknown[]> = {
    conversations: [{ id: "c1" }],
    messages: [
      { actor: "assistant", conversation_id: "c1", metadata: { tokens: 100 }, created_at: "2027-01-01T10:00:00Z" },
      { actor: "assistant", conversation_id: "c1", metadata: { tokens: 50 }, created_at: "2027-01-01T11:00:00Z" },
    ],
    credits_ledger: [{ kind: "usage", amount: -4, created_at: "2027-01-01T11:00:00Z" }],
  };
  const from = (table: string) => {
    const state = { filters: [] as Array<(row: Record<string, unknown>) => boolean> };
    const query: any = {
      select: () => query,
      eq: (column: string, value: unknown) => { state.filters.push(row => row[column] === value); return query; },
      gte: () => query,
      order: () => query,
      limit: () => query,
      in: (column: string, values: unknown[]) => { state.filters.push(row => values.includes(row[column])); return query; },
      then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) => {
        const data = (rows[table] ?? []).filter(row => state.filters.every(filter => filter(row as Record<string, unknown>)));
        return Promise.resolve({ data, error: null }).then(resolve, reject);
      },
    };
    return query;
  };
  return { from } as unknown as SupabaseClient;
}

describe("Supabase usage fallback", () => {
  it("returns real daily request, token and credit totals in the admin-summary shape", async () => {
    await expect(usageSummaryFromSupabase(fakeService(), 7, Date.parse("2027-01-02T00:00:00Z"))).resolves.toEqual([
      { day: "2027-01-01", model: null, requests: 2, tokens: 150, credits: 4, failures: 0 },
    ]);
  });

  it("returns null when the service client is unavailable", async () => {
    await expect(usageSummaryFromSupabase(null, 7)).resolves.toBeNull();
  });
});
