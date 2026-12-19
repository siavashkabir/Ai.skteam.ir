import type { SupabaseClient } from "@supabase/supabase-js";
import type { Target } from "./providers";
import { isIneffectiveModelName } from "./ineffectiveModels";

/**
 * The model the owner chose for the owner chat. It is stored in `ai_routing_policies` under its own
 * category, so it never changes the model a member or an admin gets.
 */
export const OWNER_CHAT_CATEGORY = "owner_chat";

export type OwnerChoiceRow = {
  selection_mode?: string | null;
  selected_model_id?: string | null;
  fallback_model_id?: string | null;
};

export type OwnerModelChoice = { selectedModelId: string | null; fallbackModelId: string | null };

const targetKey = (target: Target) => `${target.providerId}|${target.model}`;

function place(list: Target[], target: Target, index: number): Target[] {
  const rest = list.filter(item => targetKey(item) !== targetKey(target));
  rest.splice(Math.min(Math.max(index, 0), rest.length), 0, target);
  return rest;
}

/**
 * Puts the owner's chosen model first and its fallback second. A chosen model that is not in the
 * normal chat chain is added at the head, so a coding or coding-marked chat model can still answer
 * the owner. Without a manual choice the chain stays untouched.
 */
export function applyOwnerChoice(
  chain: Target[],
  choice: OwnerModelChoice | null | undefined,
  targets: { selected?: Target | null; fallback?: Target | null } = {},
): Target[] {
  if (!choice || (!choice.selectedModelId && !choice.fallbackModelId)) return [...chain];
  let out = [...chain];
  let placedSelected = false;
  if (choice.selectedModelId && targets.selected) {
    out = place(out, targets.selected, 0);
    placedSelected = true;
  }
  if (choice.fallbackModelId && targets.fallback) {
    out = place(out, targets.fallback, placedSelected ? 1 : 0);
  }
  return out;
}

/** Reads the saved owner chat choice. Missing row or auto mode means the normal chain is used. */
const CHOICE_SELECT_ACTION = "owner.chat_model.select";
const CHOICE_CLEAR_ACTION = "owner.chat_model.clear";

type ChoiceLogRow = { action?: unknown; metadata?: unknown };

function choiceFromLog(row: ChoiceLogRow | null | undefined): { selectionMode: "auto" | "manual"; selectedModelId: string | null; fallbackModelId: null } | null {
  if (!row) return null;
  if (row.action === CHOICE_CLEAR_ACTION) return { selectionMode: "auto", selectedModelId: null, fallbackModelId: null };
  let metadata = row.metadata;
  if (typeof metadata === "string") {
    try { metadata = JSON.parse(metadata); } catch { metadata = null; }
  }
  const modelId = (metadata as { model_id?: unknown } | null)?.model_id;
  if (typeof modelId !== "string" || !modelId) return { selectionMode: "auto", selectedModelId: null, fallbackModelId: null };
  return { selectionMode: "manual", selectedModelId: modelId, fallbackModelId: null };
}

export async function readOwnerChoice(svc: SupabaseClient): Promise<OwnerModelChoice & { selectionMode: "auto" | "manual" }> {
  // The latest owner choice log is the durable store: it works even when the database check
  // constraint on ai_routing_policies does not accept the owner_chat category yet.
  try {
    const { data } = await svc
      .from("audit_logs")
      .select("action,metadata,created_at")
      .in("action", [CHOICE_SELECT_ACTION, CHOICE_CLEAR_ACTION])
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const fromLog = choiceFromLog((data ?? null) as ChoiceLogRow | null);
    if (fromLog) return fromLog;
  } catch { /* fall back to the policy row */ }
  try {
    const { data } = await svc
      .from("ai_routing_policies")
      .select("selection_mode,selected_model_id,fallback_model_id")
      .eq("category", OWNER_CHAT_CATEGORY)
      .maybeSingle();
    const row = (data ?? null) as OwnerChoiceRow | null;
    const manual = row?.selection_mode === "manual";
    return {
      selectionMode: manual ? "manual" : "auto",
      selectedModelId: manual && typeof row?.selected_model_id === "string" ? row.selected_model_id : null,
      fallbackModelId: manual && typeof row?.fallback_model_id === "string" ? row.fallback_model_id : null,
    };
  } catch {
    return { selectionMode: "auto", selectedModelId: null, fallbackModelId: null };
  }
}

/** Upper limit for one owner-choice database write. A stuck write must not block the request. */
export const OWNER_SAVE_TIMEOUT_MS = 8_000;

type WriteOutcome = { error: { message?: string } | null };
type TimedWrite = { value: WriteOutcome | null; error: string | null };

/** Runs one database write with a time limit; a timeout becomes a clear error, not a hang. */
async function timedWrite(work: PromiseLike<WriteOutcome>, timeoutMs: number, label: string): Promise<TimedWrite> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const outcome = await Promise.race([
      Promise.resolve(work),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out`)), timeoutMs);
      }),
    ]);
    return { value: outcome, error: outcome?.error?.message ? String(outcome.error.message) : null };
  } catch (error) {
    const message = error instanceof Error ? error.message : `${label} failed`;
    return { value: null, error: message };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Saves the owner chat choice. The audit row carries the choice and always works; the routing
 * policy row is written too (best effort) for databases whose category check accepts owner_chat.
 * Both writes run in parallel with a short timeout, so a slow or stuck database cannot block the
 * select route and lock the owner panel.
 */
export async function saveOwnerChoice(
  svc: SupabaseClient,
  input: { modelId: string | null; userId: string; model?: string | null },
  options: { timeoutMs?: number } = {},
): Promise<{ ok: true } | { ok: false; detail?: string }> {
  const now = new Date().toISOString();
  const manual = Boolean(input.modelId);
  const timeoutMs = options.timeoutMs ?? OWNER_SAVE_TIMEOUT_MS;
  const [log, policy] = await Promise.all([
    timedWrite(svc.from("audit_logs").insert({
      actor_id: input.userId,
      action: manual ? CHOICE_SELECT_ACTION : CHOICE_CLEAR_ACTION,
      metadata: manual ? { model_id: input.modelId, model: input.model ?? null } : { mode: "auto" },
    }) as PromiseLike<WriteOutcome>, timeoutMs, "audit log save"),
    timedWrite(svc.from("ai_routing_policies").upsert({
      category: OWNER_CHAT_CATEGORY,
      selection_mode: manual ? "manual" : "auto",
      selected_model_id: input.modelId,
      fallback_model_id: null,
      enabled: true,
      updated_by: input.userId,
      updated_at: now,
    }, { onConflict: "category" }) as PromiseLike<WriteOutcome>, timeoutMs, "routing policy save"),
  ]);
  if (log.error) {
    const detail = [log.error, policy.error].filter(Boolean).join(" | ");
    console.error("owner model choice save failed", detail || "unknown");
    // If the policy row saved, the choice is still durable through the fallback reader.
    if (policy.error) return { ok: false, detail };
  }
  if (policy.error) console.warn("owner_chat routing policy not saved (check constraint?); audit log stores the choice", policy.error);
  return { ok: true };
}

type ChosenRow = {
  catalog_key?: unknown;
  enabled?: unknown;
  availability_status?: unknown;
  provider_connections?: unknown;
};

/** Turns one `ai_models` row with its provider into a chat target, or null when it is not usable. */
export function targetFromChosenRow(row: ChosenRow | null | undefined): Target | null {
  // The owner may pick an unrestricted model whose catalog row is not enabled yet; the probe
  // already proved it answers with an active key, so only the provider connection must exist.
  if (!row) return null;
  const model = typeof row.catalog_key === "string" ? row.catalog_key.trim() : "";
  const rawProvider = row.provider_connections;
  const provider = (Array.isArray(rawProvider) ? rawProvider[0] : rawProvider) as
    | { id?: unknown; provider_name?: unknown; endpoint?: unknown; enabled?: unknown }
    | null
    | undefined;
  const providerId = typeof provider?.id === "string" ? provider.id : "";
  const endpoint = typeof provider?.endpoint === "string" ? provider.endpoint.trim().replace(/\/+$/, "") : "";
  if (!model || !providerId || !endpoint || provider?.enabled === false) return null;
  return {
    providerId,
    provider: typeof provider?.provider_name === "string" ? provider.provider_name : "",
    endpoint,
    model,
  };
}

export async function loadOwnerChoiceTarget(svc: SupabaseClient, modelId: string | null): Promise<Target | null> {
  if (!modelId) return null;
  const { data, error } = await svc
    .from("ai_models")
    .select("catalog_key,enabled,availability_status,provider_connections(id,provider_name,endpoint,enabled)")
    .eq("id", modelId)
    .maybeSingle();
  if (error || !data) return null;
  return targetFromChosenRow(data as ChosenRow);
}

/** The owner chat chain: the normal chat chain with the owner's chosen model placed first. */
export async function ownerChatChain(svc: SupabaseClient, chain: Target[]): Promise<Target[]> {
  // Models the owner marked as ineffective (mixes languages/censors, refuses) must not be used as
  // a silent fallback in the owner chain either. They stay visible in the owner list with the mark.
  const usable = chain.filter(target => !isIneffectiveModelName(target.model));
  const base = usable.length > 0 ? usable : chain;
  const choice = await readOwnerChoice(svc);
  if (choice.selectionMode !== "manual" || !choice.selectedModelId) return base;
  const [selected, fallback] = await Promise.all([
    loadOwnerChoiceTarget(svc, choice.selectedModelId),
    loadOwnerChoiceTarget(svc, choice.fallbackModelId),
  ]);
  const picked = applyOwnerChoice(base, choice, { selected, fallback });
  // If the saved choice itself is now ineffective, do not use it; clear it via the owner panel.
  const filtered = picked.filter(target => !isIneffectiveModelName(target.model));
  return filtered.length > 0 ? filtered : base;
}
