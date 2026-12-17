import { describe, expect, it } from "vitest";
import { selectChatModel } from "./modelSelect";

type Call = { table: string; op: string; args: unknown[] };

/** A tiny fake of the Supabase fluent query builder that records calls and returns scripted errors. */
function fakeClient(options: {
  model?: { catalog_key: string; category?: string | null } | null;
  errors?: Partial<Record<string, { message: string }>>;
}) {
  const calls: Call[] = [];
  const result = (op: string): { data: unknown; error: { message: string } | null } => ({
    data: op === "select:ai_models" ? options.model ?? null : op === "select:ai_model_categories" ? null : null,
    error: options.errors?.[op] ?? null,
  });
  const client = {
    from(table: string) {
      const make = (op: string, args: unknown[]) => {
        calls.push({ table, op: `${op}:${table}`, args });
        return {
          eq() { return this; },
          select(...next: unknown[]) { return make("select", next); },
          update(...next: unknown[]) { const chain = make("update", next); return chain; },
          upsert(...next: unknown[]) { const chain = make("upsert", next); return chain; },
          maybeSingle: async () => result(`${op}:${table}`),
          then: (resolve: (value: unknown) => unknown) => Promise.resolve(result(`${op}:${table}`)).then(resolve),
        };
      };
      return {
        select: (...args: unknown[]) => {
          const chain = make("select", args);
          // `await client.from(...).select(...).eq(...).maybeSingle()` and awaited update/upsert.
          return chain;
        },
        update: (...args: unknown[]) => make("update", args),
        upsert: (...args: unknown[]) => make("upsert", args),
      };
    },
  };
  return { client, calls };
}

describe("select chat model for the panel", () => {
  it("clears the old default before saving the new default, then points the chat policy at it", async () => {
    const { client, calls } = fakeClient({ model: { catalog_key: "fireworks/ember-1", category: "chat" } });
    const result = await selectChatModel(client, { modelId: "m1", category: "chat", userId: "u1" });
    expect(result).toEqual({ ok: true });
    const writes = calls.filter(call => call.op.startsWith("update:") || call.op.startsWith("upsert:")).map(call => call.op);
    expect(writes).toEqual(["update:ai_model_categories", "upsert:ai_model_categories", "upsert:ai_routing_policies"]);
    const update = calls.find(call => call.op === "update:ai_model_categories");
    expect(update?.args[0]).toEqual({ is_default: false });
    const upsert = calls.find(call => call.op === "upsert:ai_model_categories");
    expect(upsert?.args[0]).toMatchObject({ category: "chat", model_id: "m1", enabled: true, is_default: true });
    const policy = calls.find(call => call.op === "upsert:ai_routing_policies");
    expect(policy?.args[0]).toMatchObject({ category: "chat", selection_mode: "manual", selected_model_id: "m1", enabled: true, updated_by: "u1" });
  });

  it("refuses a guard, moderation, audio or batch model before touching the catalog", async () => {
    for (const [catalog_key, code] of [
      ["meta-llama/llama-prompt-guard-2-86m", "NOT_CHAT_MODEL"],
      ["nvidia/llama-3.1-nemoguard-8b-content-safety", "NOT_CHAT_MODEL"],
      ["canopylabs/orpheus-v1-english", "NOT_CHAT_MODEL"],
      ["deepseek/deepseek-v4.1-flash-1214:batch", "BATCH_ENDPOINT"],
    ] as const) {
      const { client, calls } = fakeClient({ model: { catalog_key, category: "chat" } });
      const result = await selectChatModel(client, { modelId: "m1", category: "chat", userId: "u1" });
      expect(result, catalog_key).toEqual({ ok: false, code });
      expect(calls.some(call => call.op.startsWith("update:") || call.op.startsWith("upsert:")), catalog_key).toBe(false);
    }
  });

  it("reports a missing model and never writes", async () => {
    const { client, calls } = fakeClient({ model: null });
    expect(await selectChatModel(client, { modelId: "m1", category: "chat", userId: "u1" })).toEqual({ ok: false, code: "MODEL_NOT_FOUND" });
    expect(calls.filter(call => call.op.startsWith("update:") || call.op.startsWith("upsert:"))).toHaveLength(0);
  });

  it("returns the database error message when the save fails, so the panel can say the truth", async () => {
    const { client } = fakeClient({
      model: { catalog_key: "gpt-4o", category: "chat" },
      errors: { "upsert:ai_model_categories": { message: "duplicate key value violates unique constraint" } },
    });
    expect(await selectChatModel(client, { modelId: "m1", category: "chat", userId: "u1" })).toEqual({
      ok: false, code: "SELECT_FAILED", detail: "duplicate key value violates unique constraint",
    });
  });
});
