import { describe, expect, it } from "vitest";
import { findModel } from "./localModels";
import { activeLocalModelJson, askLocalModel, buildLocalMessages, buildModelAppConfig, createLocalEngine, isImageTaskRequest, isPersianAnswer, isShaderFailure, localSystemPrompt, LOCAL_RETRY_REMINDER, LOCAL_USER_REMINDER, parseActiveLocalModel, type LocalMessage, type WebLlmModule } from "./localModel";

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
  it("writes the whole Persian system prompt in Persian with a Persian example and no Latin letters", () => {
    const prompt = localSystemPrompt("fa");
    const lines = prompt.split("\n").filter(Boolean);
    expect(prompt).toContain("قاعدهٔ قطعی: پاسخ فقط به زبان فارسی است");
    // The rule appears at the start and again at the end of the prompt.
    expect(prompt.match(/قاعدهٔ قطعی: پاسخ فقط به زبان فارسی است/g)?.length).toBe(2);
    expect(lines[lines.length - 1]).toContain("پاسخ فقط به زبان فارسی است");
    // A short Persian answer example teaches a small model the answer language.
    expect(prompt).toContain("نمونهٔ پاسخ درست:");
    expect(prompt).toContain("دستیار: پایتخت فرانسه پاریس است.");
    // No English word in the Persian system prompt, because the model copies the prompt language.
    expect(prompt).not.toMatch(/[A-Za-z]/);
  });

  it("builds messages with a system prompt, last six Persian turns and a Persian reminder on the question", () => {
    const history = Array.from({ length: 8 }, (_, index) => ({
      role: index % 2 === 0 ? "user" as const : "assistant" as const,
      text: `پرسش و پاسخ شمارهٔ ${index}`,
    }));
    const messages = buildLocalMessages("fa", history, "لهجهٔ لوانتین چیست؟");
    expect(messages[0].role).toBe("system");
    expect(messages[0].content).toContain("پاسخ فقط به زبان فارسی است");
    expect(messages).toHaveLength(8);
    expect(messages[1].content).toBe("پرسش و پاسخ شمارهٔ 2");
    expect(messages[messages.length - 1]).toEqual({
      role: "user",
      content: `لهجهٔ لوانتین چیست؟\n\n${LOCAL_USER_REMINDER.fa}`,
    });
  });

  it("drops English chat history from a Persian request so it cannot pull the answer to English", () => {
    const history = [
      { role: "user" as const, text: "What is the capital of France?" },
      { role: "assistant" as const, text: "The capital of France is Paris." },
      { role: "user" as const, text: "پایتخت آلمان کجاست؟" },
      { role: "assistant" as const, text: "پایتخت آلمان برلین است." },
    ];
    const messages = buildLocalMessages("fa", history, "ژاپن چطور؟");
    const contents = messages.map(message => message.content);
    expect(contents).not.toContain("What is the capital of France?");
    expect(contents).not.toContain("The capital of France is Paris.");
    expect(contents).toContain("پایتخت آلمان کجاست؟");
    expect(contents).toContain("پایتخت آلمان برلین است.");
  });

  it("adds the stronger retry rule in strict mode", () => {
    const messages = buildLocalMessages("fa", [], "سلام", { strict: true });
    expect(messages[0].content).toContain("پاسخ قبلی به فارسی نبود");
    expect(messages[messages.length - 1].content).toContain(LOCAL_RETRY_REMINDER.fa);
  });

  it("uses English and Turkish rules for the other panel languages", () => {
    expect(localSystemPrompt("en")).toContain("Your answer language is English");
    expect(localSystemPrompt("tr")).toContain("Cevap dilin Türkçe");
    expect(buildLocalMessages("en", [], "hi").at(-1)?.content).toBe("hi\n\nAnswer only in English.");
    expect(buildLocalMessages("tr", [], "merhaba").at(-1)?.content).toBe("merhaba\n\nYalnızca Türkçe yanıt ver.");
  });
});

describe("local answer language check and automatic retry", () => {
  it("detects Persian answers and ignores Latin code inside Persian prose", () => {
    expect(isPersianAnswer("پایتخت فرانسه پاریس است.")).toBe(true);
    expect(isPersianAnswer("The capital of France is Paris.")).toBe(false);
    expect(isPersianAnswer("پایتخت فرانسه پاریس است.\n```\nconst capital = 'Paris';\n```")).toBe(true);
    expect(isPersianAnswer("```\nonly code here\n```")).toBe(false);
    expect(isPersianAnswer("")).toBe(false);
  });

  it("accepts a Persian answer on the first try without a retry", async () => {
    const calls: LocalMessage[][] = [];
    const engine = {
      async ask(messages: LocalMessage[]) {
        calls.push(messages);
        return "پاریس پایتخت فرانسه است.";
      },
    };
    let retries = 0;
    const result = await askLocalModel(engine, "fa", [], "پایتخت فرانسه کجاست؟", { onRetry: () => { retries += 1; } });
    expect(result).toEqual({ ok: true, text: "پاریس پایتخت فرانسه است.", attempts: 1 });
    expect(calls).toHaveLength(1);
    expect(retries).toBe(0);
  });

  it("asks once more with the stronger Persian rule when the first answer is English", async () => {
    const calls: LocalMessage[][] = [];
    const answers = ["The capital of France is Paris.", "پایتخت فرانسه پاریس است."];
    const engine = {
      async ask(messages: LocalMessage[]) {
        calls.push(messages);
        return answers[calls.length - 1];
      },
    };
    const retried: number[] = [];
    const result = await askLocalModel(engine, "fa", [{ role: "assistant", text: "The capital is Paris." }], "پایتخت فرانسه کجاست؟", {
      onRetry: attempt => retried.push(attempt),
    });
    expect(result).toEqual({ ok: true, text: "پایتخت فرانسه پاریس است.", attempts: 2 });
    expect(calls).toHaveLength(2);
    expect(retried).toEqual([1]);
    // The retry carries the stronger rule in the system prompt and in the last user turn.
    expect(calls[1][0].content).toContain("پاسخ قبلی به فارسی نبود");
    expect(calls[1][calls[1].length - 1].content).toContain(LOCAL_RETRY_REMINDER.fa);
    // The English history turn is not sent at all.
    expect(calls[0].some(message => message.content === "The capital is Paris.")).toBe(false);
  });

  it("stops after one retry and reports a failed language check when both answers are English", async () => {
    const calls: LocalMessage[][] = [];
    const engine = {
      async ask(messages: LocalMessage[]) {
        calls.push(messages);
        return "Sorry, I can only answer in English.";
      },
    };
    const result = await askLocalModel(engine, "fa", [], "سلام", {});
    expect(result.ok).toBe(false);
    expect(result.attempts).toBe(2);
    expect(result.reason).toBe("language");
    expect(calls).toHaveLength(2);
  });
});

describe("local model never answers image tasks and cannot hang forever", () => {
  it("recognizes image create/edit requests in Persian and English", () => {
    expect(isImageTaskRequest("این لباس را تن آدم داخل عکس کن")).toBe(true);
    expect(isImageTaskRequest("عکس من را ویرایش کن")).toBe(true);
    expect(isImageTaskRequest("edit this photo and put the shirt on the model")).toBe(true);
    expect(isImageTaskRequest("پایتخت فرانسه کجاست؟")).toBe(false);
    expect(isImageTaskRequest("یک شعر کوتاه بنویس")).toBe(false);
  });

  it("refuses an image request before calling the text model", async () => {
    let calls = 0;
    const engine = { ask: async () => { calls += 1; return "نمی‌توانم عکس را ویرایش کنم."; } };
    const result = await askLocalModel(engine, "fa", [], "این لباس را تن مدل داخل عکس کن");
    expect(result).toEqual({ ok: false, text: "", attempts: 0, reason: "image-task" });
    expect(calls).toBe(0);
  });

  it("stops a stuck generation after the timeout, calls interrupt and reports timeout", async () => {
    let interrupted = 0;
    const engine = {
      interrupt: () => { interrupted += 1; },
      ask: () => new Promise<string>(() => { /* never resolves, like a stuck WebGPU stream */ }),
    };
    const result = await askLocalModel(engine, "fa", [], "پایتخت فرانسه کجاست؟", { timeoutMs: 25, maxAttempts: 1 });
    expect(result).toEqual({ ok: false, text: "", attempts: 1, reason: "timeout" });
    expect(interrupted).toBe(1);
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
