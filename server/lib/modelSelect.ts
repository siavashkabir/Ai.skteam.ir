import { chatTestability } from "./categories";

/**
 * Picks one chat model for the panel.
 *
 * `ai_model_categories` has a partial unique index: at most ONE default model per category. The
 * old default must be cleared BEFORE the chosen row is saved as default; writing it first made
 * Postgres reject the save and the panel showed "selection failed".
 */
export type SelectErrorCode = "MODEL_NOT_FOUND" | "NOT_CHAT_MODEL" | "BATCH_ENDPOINT" | "SELECT_FAILED";

type QueryResult = { data?: unknown; error?: { message?: string } | null };
// Supabase's query builder is a fluent chain; the test fake mirrors the few methods used here.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ModelSelectClient = { from(table: string): any };

export async function selectChatModel(
  client: ModelSelectClient,
  input: { modelId: string; category: string; userId: string },
): Promise<{ ok: true } | { ok: false; code: SelectErrorCode; detail?: string }> {
  const { modelId, category, userId } = input;
  const read = await client.from("ai_models").select("catalog_key,category").eq("id", modelId).maybeSingle() as QueryResult;
  const model = read?.data as { catalog_key?: unknown; category?: unknown } | null;
  if (!model) return { ok: false, code: "MODEL_NOT_FOUND" };
  const testability = chatTestability({ name: String(model.catalog_key ?? ""), category: model.category });
  if (!testability.testable) return { ok: false, code: testability.reason === "BATCH_ENDPOINT" ? "BATCH_ENDPOINT" : "NOT_CHAT_MODEL" };

  const now = new Date().toISOString();
  // 1) Clear the old default of this category, so the partial unique index is free.
  const clear = await client.from("ai_model_categories").update({ is_default: false }).eq("category", category).eq("is_default", true) as QueryResult;
  if (clear?.error) return { ok: false, code: "SELECT_FAILED", detail: clear.error.message };

  // 2) Save the chosen model as the one default. A new row goes first (sort_order 0).
  const existing = await client.from("ai_model_categories").select("sort_order").eq("category", category).eq("model_id", modelId).maybeSingle() as QueryResult;
  const sortOrder = Number((existing?.data as { sort_order?: unknown } | null)?.sort_order ?? 0);
  const save = await client.from("ai_model_categories").upsert({
    category, model_id: modelId, enabled: true, is_default: true,
    sort_order: Number.isFinite(sortOrder) ? sortOrder : 0,
  }, { onConflict: "category,model_id" }) as QueryResult;
  if (save?.error) return { ok: false, code: "SELECT_FAILED", detail: save.error.message };

  // 3) The chat routing policy points at the chosen model, so the next chat really uses it.
  const policy = await client.from("ai_routing_policies").upsert({
    category, selection_mode: "manual", selected_model_id: modelId, enabled: true,
    updated_by: userId, updated_at: now,
  }, { onConflict: "category" }) as QueryResult;
  if (policy?.error) return { ok: false, code: "SELECT_FAILED", detail: policy.error.message };

  return { ok: true };
}
