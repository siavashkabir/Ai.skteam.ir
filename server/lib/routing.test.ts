import { describe, expect, it } from "vitest";
import { normalizeRoutingPolicy, routingPolicyForSave } from "./routing";

const MODEL = "db628ad1-1434-4c16-b1a4-bc1b1fef4aa9";

describe("normalizeRoutingPolicy", () => {
  it("keeps a manual model that the client sends with database names", () => {
    const saved = normalizeRoutingPolicy({ category: "chat", selection_mode: "manual", selected_model_id: MODEL, fallback_model_id: null, enabled: true });
    expect(saved.selection_mode).toBe("manual");
    expect(saved.selected_model_id).toBe(MODEL);
  });

  it("keeps a manual model that a mobile client sends with camelCase names", () => {
    const saved = normalizeRoutingPolicy({ category: "chat", selectionMode: "manual", selectedModelId: MODEL, fallbackModelId: null });
    expect(saved.selection_mode).toBe("manual");
    expect(saved.selected_model_id).toBe(MODEL);
    expect(saved.enabled).toBe(true);
  });

  it("drops an invalid model id and turns the policy back to auto", () => {
    expect(routingPolicyForSave({ category: "chat", selection_mode: "manual", selected_model_id: "not-a-uuid" }).selection_mode).toBe("auto");
  });

  it("keeps the fallback and a disabled policy", () => {
    const saved = normalizeRoutingPolicy({ category: "image", selection_mode: "auto", fallback_model_id: MODEL, enabled: false });
    expect(saved.fallback_model_id).toBe(MODEL);
    expect(saved.enabled).toBe(false);
  });
});
