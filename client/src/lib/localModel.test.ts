import { describe, expect, it } from "vitest";
import { findModel } from "./localModels";
import { activeLocalModelJson, buildLocalMessages, buildModelAppConfig, createLocalEngine, isShaderFailure, localSystemPrompt, LOCAL_USER_REMINDER, parseActiveLocalModel, type WebLlmModule } from "./localModel";

const prebuilt = {
  useIndexedDBCache: false,
  model_list: [
    {
      model: "https://huggingface.co/mlc-ai/Qwen2.5-0.5B-Instruct-q4f16_1-MLC",
      model_id: "Qwen2.5-0.5B-Instruct-q4f16_1-MLC",
      model_lib: "https://raw.githubusercontent.com/mlc-ai/binary-mlc-llm-libs/main/web-llm-models/v0_2_48/Qwen2-0.5B-Instruct-q4f16_1-ctx4k_cs1k-webgpu.wasm",
      overrides: { context_window_size: 4096 },
    },
    {
      model: "https://huggingface.co/mlc-ai/Qwen2.5-0.5B-Instruct-q4f32_1-MLC",
      model_id: "Qwen2.5-0.5B-Instruct-q4f32_1-MLC",
      model_lib: "https://raw.githubusercontent.com/mlc-ai/binary-mlc-llm-libs/main/web-llm-models/v0_2_48/Qwen2-0.5B-Instruct-q4f32_1-ctx4k_cs1k-webgpu.wasm",
      overrides: { context_window_size: 4096 },
    },
  ],
};

const VULKAN_ERROR = "CreateComputePipelines failed with VK_ERROR_UNKNOWN - While initializing [ComputePipeline (unlabeled)] at InitializeSpecialization";

describe("WebLLM appConfig", () => {
  it("always passes a model_list for a built-in model", () => {
    const config = buildModelAppConfig(findModel("Qwen2.5-0.5B-Instruct-q4f16_1-MLC"), prebuilt, true);
    expect(config.useIndexedDBCache).toBe(true);
    expect(Array.isArray(config.model_list)).toBe(true);
    expect(config.model_list).toHaveLength(1);
    expect(config.model_list[0].model_id).toBe("Qwen2.5-0.5B-Instruct-q4f16_1-MLC");
    expect(config.model_list[0].model_lib).toContain("Qwen2-0.5B-Instruct-q4f16_1");
  });

  it("uses the q4f32 wasm library and applies the chosen context size", () => {
    const config = buildModelAppConfig(findModel("Qwen2.5-0.5B-Instruct-q4f32_1-MLC"), prebuilt, true, 1024);
    expect(config.model_list[0].model_id).toBe("Qwen2.5-0.5B-Instruct-q4f32_1-MLC");
    expect(config.model_list[0].model_lib).toContain("Qwen2-0.5B-Instruct-q4f32_1");
    expect(config.model_list[0].overrides).toMatchObject({ context_window_size: 1024 });
    const defaultContext = buildModelAppConfig(findModel("Qwen2.5-0.5B-Instruct-q4f16_1-MLC"), prebuilt, true, 99999);
    expect(defaultContext.model_list[0].overrides).toMatchObject({ context_window_size: 4096 });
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
      overrides: { context_window_size: 4096 },
    });
  });

  it("fails with a clear code when no wasm library matches", () => {
    expect(() => buildModelAppConfig(findModel("Qwen2.5-0.5B-Instruct-q4f16_1-MLC"), { model_list: [] }, true))
      .toThrow("MODEL_LIB_MISSING");
    expect(() => buildModelAppConfig(findModel("Qwen2.5-0.5B-Instruct-q4f16_1-MLC"), undefined, true))
      .toThrow("MODEL_LIB_MISSING");
  });
});

describe("local model answer language", () => {
  it("puts the Persian language rule at the start and end of the system prompt", () => {
    const prompt = localSystemPrompt("fa");
    const lines = prompt.split("\n").filter(Boolean);
    expect(lines[0]).toBe("You are SK's helpful assistant running on the user's device. Be concise and accurate.");
    expect(prompt).toContain("زبان پاسخ فارسی است");
    expect(prompt).toContain("فارسی جواب بده");
    // The rule appears twice: once in the rule block and once as the final line.
    expect(prompt.match(/زبان پاسخ فارسی است/g)?.length).toBe(2);
    expect(lines[lines.length - 1]).toContain("زبان پاسخ فارسی است");
  });

  it("builds messages with a system prompt, last six turns and a Persian reminder on the question", () => {
    const history = Array.from({ length: 8 }, (_, index) => ({
      role: index % 2 === 0 ? "user" as const : "assistant" as const,
      text: `turn ${index}`,
    }));
    const messages = buildLocalMessages("fa", history, "لهجهٔ لوانتین چیست؟");
    expect(messages[0].role).toBe("system");
    expect(messages[0].content).toContain("فارسی");
    expect(messages).toHaveLength(8);
    expect(messages[1].content).toBe("turn 2");
    expect(messages[messages.length - 1]).toEqual({
      role: "user",
      content: `لهجهٔ لوانتین چیست؟\n\n${LOCAL_USER_REMINDER.fa}`,
    });
  });

  it("uses English and Turkish rules for the other panel languages", () => {
    expect(localSystemPrompt("en")).toContain("Your answer language is English");
    expect(localSystemPrompt("tr")).toContain("Cevap dilin Türkçe");
    expect(buildLocalMessages("en", [], "hi").at(-1)?.content).toBe("hi\n\nAnswer only in English.");
    expect(buildLocalMessages("tr", [], "merhaba").at(-1)?.content).toBe("merhaba\n\nYalnızca Türkçe yanıt ver.");
  });
});

describe("local model tab state", () => {
  it("round-trips the active model and context size after a tab return", () => {
    const raw = activeLocalModelJson("Qwen2.5-0.5B-Instruct-q4f32_1-MLC", 2048);
    expect(parseActiveLocalModel(raw)).toEqual({ modelId: "Qwen2.5-0.5B-Instruct-q4f32_1-MLC", contextSize: 2048 });
    expect(parseActiveLocalModel(activeLocalModelJson("Qwen2.5-0.5B-Instruct-q4f32_1-MLC", 99999))?.contextSize).toBe(4096);
  });

  it("rejects an empty, broken or unknown active model", () => {
    expect(parseActiveLocalModel(null)).toBeNull();
    expect(parseActiveLocalModel("")).toBeNull();
    expect(parseActiveLocalModel("not json")).toBeNull();
    expect(parseActiveLocalModel(JSON.stringify({ modelId: "missing-model", contextSize: 4096 }))).toBeNull();
    expect(parseActiveLocalModel(JSON.stringify({ modelId: 12, contextSize: 4096 }))).toBeNull();
  });
});

describe("GPU pipeline failure detection", () => {
  it("recognizes the Chrome Android Vulkan compute pipeline error", () => {
    expect(isShaderFailure(VULKAN_ERROR)).toBe(true);
    expect(isShaderFailure("Loading GPU shader modules[69/73]: 94% completed")).toBe(true);
    expect(isShaderFailure("GPUDevice lost")).toBe(true);
    expect(isShaderFailure("MODEL_FILE_NOT_FOUND")).toBe(false);
    expect(isShaderFailure("MODEL_DOWNLOAD_ABORTED")).toBe(false);
  });
});

const fakePrebuilt = {
  model_list: [
    { model: "https://huggingface.co/mlc-ai/Qwen2.5-0.5B-Instruct-q4f16_1-MLC", model_id: "Qwen2.5-0.5B-Instruct-q4f16_1-MLC", model_lib: "qwen16.wasm" },
    { model: "https://huggingface.co/mlc-ai/Qwen2.5-0.5B-Instruct-q4f32_1-MLC", model_id: "Qwen2.5-0.5B-Instruct-q4f32_1-MLC", model_lib: "qwen32.wasm" },
  ],
};
const fakeEngine = { chat: { completions: { create: async () => (async function* () { /* empty */ })() } } };

function fakeModule(behaviour: (modelId: string) => "ok" | "shader" | "network"): { module: WebLlmModule; calls: string[]; configs: Array<Record<string, unknown>> } {
  const calls: string[] = [];
  const configs: Array<Record<string, unknown>> = [];
  const module: WebLlmModule = {
    prebuiltAppConfig: fakePrebuilt,
    CreateMLCEngine: async (modelId, options) => {
      calls.push(modelId);
      configs.push((options?.appConfig?.model_list?.[0] ?? {}) as Record<string, unknown>);
      const mode = behaviour(modelId);
      if (mode === "shader") throw new Error(VULKAN_ERROR);
      if (mode === "network") throw new Error("MODEL_SOURCE_UNREACHABLE");
      return fakeEngine;
    },
  };
  return { module, calls, configs };
}

describe("createLocalEngine recovery", () => {
  it("retries once with a fresh engine, then falls back to q4f32 and applies context", async () => {
    const { module, calls, configs } = fakeModule(id => (id.includes("q4f16") ? "shader" : "ok"));
    const ready: string[] = [];
    const progress: string[] = [];
    const engine = await createLocalEngine(
      "Qwen2.5-0.5B-Instruct-q4f16_1-MLC",
      (_percent, text) => progress.push(text),
      { contextSize: 1024, allowFallback: true },
      { loadModule: async () => module, ensureReady: async model => { ready.push(model.id); } },
    );
    expect(engine.modelId).toBe("Qwen2.5-0.5B-Instruct-q4f32_1-MLC");
    // Two attempts on q4f16 (fresh device retry), then one on the compatible q4f32 model.
    expect(calls).toEqual([
      "Qwen2.5-0.5B-Instruct-q4f16_1-MLC",
      "Qwen2.5-0.5B-Instruct-q4f16_1-MLC",
      "Qwen2.5-0.5B-Instruct-q4f32_1-MLC",
    ]);
    expect(ready).toEqual(["Qwen2.5-0.5B-Instruct-q4f16_1-MLC", "Qwen2.5-0.5B-Instruct-q4f32_1-MLC"]);
    expect(configs[2]).toMatchObject({ model_id: "Qwen2.5-0.5B-Instruct-q4f32_1-MLC", model_lib: "qwen32.wasm", overrides: { context_window_size: 1024 } });
    expect(progress.some(text => text.includes("device تازه"))).toBe(true);
    expect(progress.some(text => text.includes("سازگار"))).toBe(true);
  });

  it("does not retry or switch models on a network error", async () => {
    const { module, calls } = fakeModule(() => "network");
    const ready: string[] = [];
    await expect(createLocalEngine(
      "Qwen2.5-0.5B-Instruct-q4f16_1-MLC",
      () => {},
      { allowFallback: true },
      { loadModule: async () => module, ensureReady: async model => { ready.push(model.id); } },
    )).rejects.toThrow("MODEL_SOURCE_UNREACHABLE");
    expect(calls).toEqual(["Qwen2.5-0.5B-Instruct-q4f16_1-MLC"]);
    expect(ready).toEqual(["Qwen2.5-0.5B-Instruct-q4f16_1-MLC"]);
  });
});
