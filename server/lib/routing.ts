/**
 * One routing policy from the panel can arrive in two shapes: the database names
 * (`selection_mode`, `selected_model_id`) or the client names (`selectionMode`, `selectedModelId`).
 * Both must mean the same thing, otherwise a manual model choice is saved as "auto".
 */
export type RoutingPolicyInput = Record<string, unknown>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function pick(policy: RoutingPolicyInput, snake: string, camel: string): unknown {
  return policy[snake] !== undefined ? policy[snake] : policy[camel];
}

function uuidOrNull(value: unknown): string | null {
  return typeof value === "string" && UUID.test(value) ? value : null;
}

export function normalizeRoutingPolicy(policy: RoutingPolicyInput) {
  return {
    category: typeof policy.category === "string" ? policy.category.trim().slice(0, 40) : "",
    selection_mode: String(pick(policy, "selection_mode", "selectionMode")) === "manual" ? ("manual" as const) : ("auto" as const),
    selected_model_id: uuidOrNull(pick(policy, "selected_model_id", "selectedModelId")),
    fallback_model_id: uuidOrNull(pick(policy, "fallback_model_id", "fallbackModelId")),
    enabled: pick(policy, "enabled", "enabled") !== false,
  };
}

/** A clear Persian sentence when the saved manual model is gone or not ready. */
export function routingWarning(policy: { category: string; selection_mode: string; selected_model_id?: string | null; selected_model_key?: string | null; selected_ready?: boolean }): string | null {
  if (policy.selection_mode !== "manual" || !policy.selected_model_id) return null;
  if (policy.selected_ready === true) return null;
  const key = policy.selected_model_key ? ` (${policy.selected_model_key})` : "";
  return `مدل انتخابی این گروه${key} حذف، غیرفعال یا بدون کلید سالم شده است. تا انتخاب دوباره، مدل سالم بعدی جواب می‌دهد.`;
}

/** A manual policy without a model would silently fall back to auto, so it becomes auto. */
export function routingPolicyForSave(policy: RoutingPolicyInput) {
  const normalized = normalizeRoutingPolicy(policy);
  if (normalized.selection_mode === "manual" && !normalized.selected_model_id) {
    return { ...normalized, selection_mode: "auto" as const };
  }
  return normalized;
}
