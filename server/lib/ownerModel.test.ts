import { describe, expect, it } from "vitest";
import { applyOwnerChoice, targetFromChosenRow } from "./ownerModel";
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

  it("ignores a chosen model that is missing, disabled or on a disabled provider", () => {
    const row = {
      catalog_key: "free-model",
      enabled: true,
      availability_status: "available",
      provider_connections: { id: "p9", provider_name: "OpenRouter", endpoint: "https://openrouter.ai/api/v1/", enabled: true },
    };
    expect(targetFromChosenRow(row)).toEqual({
      providerId: "p9", provider: "OpenRouter", endpoint: "https://openrouter.ai/api/v1", model: "free-model",
    });
    expect(targetFromChosenRow({ ...row, enabled: false })).toBeNull();
    expect(targetFromChosenRow({ ...row, availability_status: "disabled" })).toBeNull();
    expect(targetFromChosenRow({ ...row, provider_connections: { ...row.provider_connections, enabled: false } })).toBeNull();
    expect(applyOwnerChoice(chain, { selectedModelId: "m-x", fallbackModelId: null }, { selected: null })).toEqual(chain);
  });
});
