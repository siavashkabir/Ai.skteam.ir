import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { applyOwnerChoice, readOwnerChoice, saveOwnerChoice, targetFromChosenRow } from "./ownerModel";
import type { Target } from "./providers";

const target = (model: string, providerId = "p1"): Target => ({
  providerId,
  provider: "Test",
  endpoint: "https://example.test/v1",
  model,
});

describe("owner chat model choice", () => {
  const chain = [target("default-a"), target("default-b"), target("default-c")];

  it("keeps the normal chain when there is no choice or the choice is auto", () => {
    expect(applyOwnerChoice(chain, null).map(item => item.model)).toEqual(["default-a", "default-b", "default-c"]);
    expect(applyOwnerChoice(chain, { selectedModelId: null, fallbackModelId: null }).map(item => item.model)).toEqual(["default-a", "default-b", "default-c"]);
  });

  it("moves the chosen model to the first place and its fallback second", () => {
    const out = applyOwnerChoice(chain, { selectedModelId: "m-c", fallbackModelId: "m-b" }, {
      selected: target("default-c"),
      fallback: target("default-b"),
    });
    expect(out.map(item => item.model)).toEqual(["default-c", "default-b", "default-a"]);
  });

  it("adds a chosen model that is not in the normal chat chain at the head", () => {
    const out = applyOwnerChoice(chain, { selectedModelId: "m-x", fallbackModelId: null }, {
      selected: target("coding-only", "p2"),
      fallback: null,
    });
    expect(out[0]).toMatchObject({ model: "coding-only", providerId: "p2" });
    expect(out.map(item => item.model)).toEqual(["coding-only", "default-a", "default-b", "default-c"]);
    // No duplicate when the same provider and model already exist in the chain.
    expect(out.filter(item => item.model === "default-a")).toHaveLength(1);
  });

  it("accepts a chosen model even when its catalog row is not enabled, but rejects a missing or disabled provider", () => {
    const row = {
      catalog_key: "free-model",
      enabled: true,
      availability_status: "available",
      provider_connections: { id: "p9", provider_name: "OpenRouter", endpoint: "https://openrouter.ai/api/v1/", enabled: true },
    };
    expect(targetFromChosenRow(row)).toEqual({
      providerId: "p9", provider: "OpenRouter", endpoint: "https://openrouter.ai/api/v1", model: "free-model",
    });
    // An unrestricted model in the owner list can be catalog-disabled; the probe proved it answers.
    expect(targetFromChosenRow({ ...row, enabled: false })).toEqual({
      providerId: "p9", provider: "OpenRouter", endpoint: "https://openrouter.ai/api/v1", model: "free-model",
    });
    expect(targetFromChosenRow({ ...row, provider_connections: { ...row.provider_connections, enabled: false } })).toBeNull();
    expect(targetFromChosenRow(null)).toBeNull();
    expect(applyOwnerChoice(chain, { selectedModelId: "m-x", fallbackModelId: null }, { selected: null })).toEqual(chain);
  });
});

/** Fake Supabase client with scripted results for insert/upsert/select chains. */
function fakeSvc(options: {
  auditError?: { message: string } | null;
  policyError?: { message: string } | null;
  logRow?: { action: string; metadata: unknown } | null;
  policyRow?: { selection_mode: string; selected_model_id: string | null; fallback_model_id: string | null } | null;
} = {}) {
  const inserted: Array<{ table: string; row: Record<string, unknown> }> = [];
  const client = {
    from(table: string) {
      return {
        insert(row: Record<string, unknown>) {
          inserted.push({ table, row });
          return Promise.resolve({ error: table === "audit_logs" ? options.auditError ?? null : null });
        },
        upsert(row: Record<string, unknown>) {
          inserted.push({ table, row });
          return Promise.resolve({ error: table === "ai_routing_policies" ? options.policyError ?? null : null });
        },
        select() {
          const chain = {
            in: () => chain,
            eq: () => chain,
            order: () => chain,
            limit: () => chain,
            maybeSingle: () => Promise.resolve({ data: table === "audit_logs" ? options.logRow ?? null : options.policyRow ?? null, error: null }),
            then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(resolve),
          };
          return chain;
        },
      };
    },
  };
  return { client: client as unknown as SupabaseClient, inserted };
}

describe("owner chat model choice storage", () => {
  it("saves the choice in the audit log even when the policy row is rejected by a check constraint", async () => {
    const { client, inserted } = fakeSvc({ policyError: { message: "violates check constraint ai_routing_policies_category_check" } });
    expect(await saveOwnerChoice(client, { modelId: "m1", userId: "u1", model: "@cf/meta/llama-3.3-70b-instruct-fp8-fast" })).toEqual({ ok: true });
    const audit = inserted.find(item => item.table === "audit_logs");
    expect(audit?.row).toMatchObject({ actor_id: "u1", action: "owner.chat_model.select", metadata: { model_id: "m1" } });
  });

  it("saves a clear choice as an auto log row", async () => {
    const { client, inserted } = fakeSvc({ policyError: { message: "check constraint" } });
    expect(await saveOwnerChoice(client, { modelId: null, userId: "u1" })).toEqual({ ok: true });
    expect(inserted.find(item => item.table === "audit_logs")?.row).toMatchObject({ action: "owner.chat_model.clear" });
  });

  it("reports failure only when both the audit log and the policy row fail to save", async () => {
    const { client } = fakeSvc({ auditError: { message: "audit down" }, policyError: { message: "check constraint" } });
    expect(await saveOwnerChoice(client, { modelId: "m1", userId: "u1" })).toEqual({ ok: false, detail: "audit down | check constraint" });
  });

  it("does not hang when both database writes never answer, and reports failure after the timeout", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const hanging = {
      from: () => ({
        insert: () => new Promise(() => undefined),
        upsert: () => new Promise(() => undefined),
      }),
    } as unknown as SupabaseClient;
    const started = Date.now();
    const result = await saveOwnerChoice(hanging, { modelId: "m1", userId: "u1" }, { timeoutMs: 25 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.detail).toContain("timed out");
    expect(Date.now() - started).toBeLessThan(1000);
    errorSpy.mockRestore();
  });

  it("still succeeds when the audit log saved but the policy write hangs", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const client = {
      from: (table: string) => ({
        insert: () => Promise.resolve({ error: null }),
        upsert: () => (table === "ai_routing_policies" ? new Promise(() => undefined) : Promise.resolve({ error: null })),
      }),
    } as unknown as SupabaseClient;
    expect(await saveOwnerChoice(client, { modelId: "m1", userId: "u1" }, { timeoutMs: 25 })).toEqual({ ok: true });
    warnSpy.mockRestore();
  });

  it("reads the latest choice from the audit log and falls back to the policy row", async () => {
    const manual = fakeSvc({ logRow: { action: "owner.chat_model.select", metadata: { model_id: "m9" } } });
    expect(await readOwnerChoice(manual.client)).toEqual({ selectionMode: "manual", selectedModelId: "m9", fallbackModelId: null });
    const cleared = fakeSvc({ logRow: { action: "owner.chat_model.clear", metadata: { mode: "auto" } } });
    expect(await readOwnerChoice(cleared.client)).toEqual({ selectionMode: "auto", selectedModelId: null, fallbackModelId: null });
    const fallback = fakeSvc({ logRow: null, policyRow: { selection_mode: "manual", selected_model_id: "m7", fallback_model_id: null } });
    expect(await readOwnerChoice(fallback.client)).toEqual({ selectionMode: "manual", selectedModelId: "m7", fallbackModelId: null });
  });
});
