import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  GUEST_CREDIT_ACTION, GUEST_EXHAUSTED_MESSAGE, GUEST_FREE_CREDITS, consumeGuestCredit,
  guestCreditAllowed, remainingGuestCredits,
} from "./guest";

type Row = Record<string, unknown>;

function fakeClient(tables: Record<string, Row[]>): SupabaseClient {
  const from = (table: string) => {
    const rows = () => (tables[table] ??= []);
    const state: { op: string; payload?: Row; filters: Array<(row: Row) => boolean>; limitN?: number } = { op: "select", filters: [] };
    const query = {
      select() { return query; },
      insert(payload: Row | Row[]) {
        state.op = "insert";
        const list = Array.isArray(payload) ? payload : [payload];
        for (const row of list) rows().push({ id: crypto.randomUUID(), created_at: new Date().toISOString(), ...row });
        return query;
      },
      update(payload: Row) {
        state.op = "update";
        for (const row of rows().filter(item => state.filters.every(filter => filter(item)))) Object.assign(row, payload);
        return query;
      },
      eq(column: string, value: unknown) { state.filters.push(row => row[column] === value); return query; },
      order() { return query; },
      limit(count: number) { state.limitN = count; return query; },
      maybeSingle() { return query; },
      single() { return query; },
      then(resolve: (value: { data: unknown; error: null }) => unknown) {
        const list = state.op === "select" ? rows().filter(item => state.filters.every(filter => filter(item))).slice(0, state.limitN ?? 1000) : [];
        return Promise.resolve({ data: list, error: null }).then(resolve);
      },
    };
    return query;
  };
  return { from } as unknown as SupabaseClient;
}

describe("guest free credit", () => {
  it("gives a small limited number of free real answers", () => {
    expect(GUEST_FREE_CREDITS).toBeGreaterThan(0);
    expect(GUEST_FREE_CREDITS).toBeLessThanOrEqual(5);
    expect(remainingGuestCredits(0)).toBe(GUEST_FREE_CREDITS);
    expect(remainingGuestCredits(GUEST_FREE_CREDITS)).toBe(0);
    expect(guestCreditAllowed({ deviceUsed: 0, ipUsed: 0 })).toBe(true);
    expect(guestCreditAllowed({ deviceUsed: GUEST_FREE_CREDITS, ipUsed: 0 })).toBe(false);
    expect(guestCreditAllowed({ deviceUsed: 0, ipUsed: 9, ipLimit: 9 })).toBe(false);
  });

  it("counts a guest answer and returns a clear sign-up message when the credit ends", async () => {
    const tables: Record<string, Row[]> = { audit_logs: [] };
    const svc = fakeClient(tables);
    const deviceId = "device-12345678";
    const ip = "1.2.3.4";

    for (let i = 0; i < GUEST_FREE_CREDITS; i += 1) {
      const result = await consumeGuestCredit(svc, { deviceId, ip, kind: "chat" });
      expect(result.allowed).toBe(true);
    }
    expect(tables.audit_logs).toHaveLength(GUEST_FREE_CREDITS);
    expect(tables.audit_logs.every(row => row.action === GUEST_CREDIT_ACTION)).toBe(true);

    const fourth = await consumeGuestCredit(svc, { deviceId, ip, kind: "chat" });
    expect(fourth.allowed).toBe(false);
    if (!fourth.allowed) {
      expect(fourth.error).toBe("GUEST_CREDIT_EXHAUSTED");
      expect(fourth.detailFa).toBe(GUEST_EXHAUSTED_MESSAGE);
      expect(fourth.detailFa).toContain("حساب رایگان");
    }
    // The exhausted attempt is not counted again.
    expect(tables.audit_logs).toHaveLength(GUEST_FREE_CREDITS);
  });

  it("limits one internet connection across many devices", async () => {
    const tables: Record<string, Row[]> = { audit_logs: [] };
    const svc = fakeClient(tables);
    for (let i = 0; i < 9; i += 1) {
      const result = await consumeGuestCredit(svc, { deviceId: `device-${i}-12345678`, ip: "9.9.9.9", kind: "chat" });
      expect(result.allowed).toBe(true);
    }
    const next = await consumeGuestCredit(svc, { deviceId: "device-new-12345678", ip: "9.9.9.9", kind: "chat" });
    expect(next.allowed).toBe(false);
    if (!next.allowed) expect(next.error).toBe("GUEST_IP_LIMIT");
  });
});
