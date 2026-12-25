import { describe, expect, it } from "vitest";
import { supabaseStore } from "./chat";
import type { Session } from "./lib/api";

type Call = { rpc: string[]; ledger: Array<Record<string, unknown>> };

function fakeSvc() {
  const calls: Call = { rpc: [], ledger: [] };
  const svc = {
    rpc: async (name: string) => {
      calls.rpc.push(name);
      return { data: name === "consume_user_quota" ? [{ allowed: true }] : null, error: null };
    },
    from: (table: string) => ({
      upsert: async (row: Record<string, unknown>) => {
        if (table === "credits_ledger") calls.ledger.push(row);
        return { error: null };
      },
    }),
  };
  return { svc, calls };
}

const session = { user: { id: "11111111-1111-4111-8111-111111111111" } } as unknown as Session;

describe("admin usage settlement", () => {
  it("records provider token usage for an admin but never deducts quota or credits", async () => {
    const { svc, calls } = fakeSvc();
    const store = supabaseStore(session, svc as never, true, true);
    await store.settleUsage({ messageId: "m1", providerId: "p1", tokens: 750, credits: 8 });
    expect(calls.rpc).toEqual(["add_provider_usage"]);
    expect(calls.rpc).not.toContain("consume_user_quota");
    expect(calls.ledger).toHaveLength(0);
  });

  it("still deducts quota and writes the ledger for a normal member", async () => {
    const { svc, calls } = fakeSvc();
    const store = supabaseStore(session, svc as never, false, false);
    await store.settleUsage({ messageId: "m2", providerId: "p1", tokens: 750, credits: 8 });
    expect(calls.rpc).toEqual(["add_provider_usage", "consume_user_quota"]);
    expect(calls.ledger).toHaveLength(1);
    expect(calls.ledger[0]).toMatchObject({ owner_id: session.user.id, kind: "usage", amount: -8, idempotency_key: "usage:m2" });
  });
});
