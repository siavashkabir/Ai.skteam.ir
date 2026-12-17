import { describe, expect, it } from "vitest";
import { findModel } from "./localModels";
import { buildModelAppConfig } from "./localModel";

const prebuilt = {
  useIndexedDBCache: false,
  model_list: [
    {
      model: "https://huggingface.co/mlc-ai/Qwen2.5-0.5B-Instruct-q4f16_1-MLC",
      model_id: "Qwen2.5-0.5B-Instruct-q4f16_1-MLC",
      model_lib: "https://raw.githubusercontent.com/mlc-ai/binary-mlc-llm-libs/main/web-llm-models/v0_2_48/Qwen2-0.5B-Instruct-q4f16_1-ctx4k_cs1k-webgpu.wasm",
    },
  ],
};

describe("WebLLM appConfig", () => {
  it("always passes a model_list for a built-in model", () => {
    const config = buildModelAppConfig(findModel("Qwen2.5-0.5B-Instruct-q4f16_1-MLC"), prebuilt, true);
    expect(config.useIndexedDBCache).toBe(true);
    expect(Array.isArray(config.model_list)).toBe(true);
    expect(config.model_list).toHaveLength(1);
    expect(config.model_list[0].model_id).toBe("Qwen2.5-0.5B-Instruct-q4f16_1-MLC");
    expect(config.model_list[0].model_lib).toContain("Qwen2-0.5B-Instruct-q4f16_1");
  });

  it("uses the custom GitHub source and its wasm library", () => {
    const model = {
      ...findModel("Qwen2.5-0.5B-Instruct-q4f16_1-MLC"),
      id: "My-Custom-MLC",
      label: "Custom",
      sourceBase: "https://ai.skteam.ir/api/local-model/gh/owner/repo/resolve/main/",
      modelLib: "https://ai.skteam.ir/api/local-model/gh/owner/repo/resolve/main/lib.wasm",
    };
    const config = buildModelAppConfig(model, prebuilt, false);
    expect(config.model_list[0]).toMatchObject({
      model: "https://ai.skteam.ir/api/local-model/gh/owner/repo/resolve/main",
      model_id: "My-Custom-MLC",
      model_lib: "https://ai.skteam.ir/api/local-model/gh/owner/repo/resolve/main/lib.wasm",
    });
  });

  it("fails with a clear code when no wasm library matches", () => {
    expect(() => buildModelAppConfig(findModel("Qwen2.5-0.5B-Instruct-q4f16_1-MLC"), { model_list: [] }, true))
      .toThrow("MODEL_LIB_MISSING");
    expect(() => buildModelAppConfig(findModel("Qwen2.5-0.5B-Instruct-q4f16_1-MLC"), undefined, true))
      .toThrow("MODEL_LIB_MISSING");
  });
});
