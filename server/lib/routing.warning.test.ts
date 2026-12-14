import { describe, expect, it } from "vitest";
import { routingWarning } from "./routing";

describe("routing warning", () => {
  const base = { category: "chat", selection_mode: "manual", selected_model_id: "m1", selected_model_key: "openai/gpt-4.1-mini" };

  it("says nothing when the chosen model is ready", () => {
    expect(routingWarning({ ...base, selected_ready: true })).toBeNull();
  });

  it("says the chosen model is gone or not ready", () => {
    const text = routingWarning({ ...base, selected_ready: false });
    expect(text).toContain("مدل انتخابی");
    expect(text).toContain("openai/gpt-4.1-mini");
    expect(text).toContain("مدل سالم بعدی");
  });

  it("says nothing for an automatic policy", () => {
    expect(routingWarning({ ...base, selection_mode: "auto", selected_ready: false })).toBeNull();
  });
});
