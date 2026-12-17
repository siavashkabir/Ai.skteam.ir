/** Browser-local model: runs in the tab with WebGPU, needs no key and no credits. */
import { DEFAULT_LOCAL_MODEL_ID, findModel, safeSourceBase, type LocalErrorCode, type LocalModelInfo } from "./localModels";
import { downloadModel, modelStatus, verifyStoredModel } from "./modelStore";

export { LOCAL_ERROR_FA, LOCAL_MODELS, allLocalModels, findModel, DEFAULT_LOCAL_MODEL_ID, safeSourceBase, readCustomModels, saveCustomModel, removeCustomModel } from "./localModels";

export type LocalSupport = {
  supported: boolean;
  reason: "ready" | "no-webgpu" | "old-browser" | "insecure" | "unsupported-browser";
  label: string;
};

export const LOCAL_SELECTED_MODEL_KEY = "sk.local-model.selected";
export const LOCAL_MODEL_SOURCE_STORAGE = "sk.local-model.source";

/** Chrome on a recent desktop or Android is the safe set for WebGPU. */
export function detectLocalSupport(): LocalSupport {
  if (typeof navigator === "undefined") return { supported: false, reason: "unsupported-browser", label: "مرورگر ناشناس" };
  const ua = navigator.userAgent;
  const isChrome = /Chrome\/|CriOS\//.test(ua) && !/Edg\/|OPR\/|Firefox\//.test(ua);
  if (!isChrome) return { supported: false, reason: "unsupported-browser", label: "مرورگر پشتیبانی‌نشده" };
  const version = Number(/Chrome\/(\d+)/.exec(ua)?.[1] ?? /CriOS\/(\d+)/.exec(ua)?.[1] ?? 0);
  if (version > 0 && version < 113) return { supported: false, reason: "old-browser", label: "کروم قدیمی" };
  if (!window.isSecureContext) return { supported: false, reason: "insecure", label: "اتصال ناامن" };
  if (!("gpu" in navigator)) return { supported: false, reason: "no-webgpu", label: "بدون WebGPU" };
  return { supported: true, reason: "ready", label: "آماده" };
}

export type LocalMessage = { role: "system" | "user" | "assistant"; content: string };
export type LocalEngine = { ask(messages: LocalMessage[], onDelta: (text: string) => void): Promise<string> };
type ProgressCallback = (percent: number, text: string) => void;

/** Registers the worker that serves the saved chunks to WebLLM and waits until it controls the page. */
export async function registerModelCacheWorker(): Promise<void> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  try {
    await navigator.serviceWorker.register("/model-cache-sw.js");
    await Promise.race([navigator.serviceWorker.ready, new Promise(resolve => setTimeout(resolve, 3000))]);
    // The worker claims the page on activate; wait briefly so WebLLM's first fetch is served locally.
    for (let i = 0; i < 20 && !navigator.serviceWorker.controller; i += 1) {
      await new Promise(resolve => setTimeout(resolve, 100));
    }
  } catch { /* the panel still works without it */ }
}

export function selectedModelId(): string {
  const stored = typeof localStorage === "undefined" ? null : localStorage.getItem(LOCAL_SELECTED_MODEL_KEY);
  return findModel(stored).id;
}

function isShaderFailure(message: string): boolean {
  return /shader/i.test(message);
}

export type WebLlmModelRecord = { model?: string; model_id?: string; model_lib?: string; [key: string]: unknown };
export type WebLlmAppConfigInput = { useIndexedDBCache?: boolean; model_list?: WebLlmModelRecord[]; [key: string]: unknown };

/**
 * Builds the WebLLM appConfig with a real model_list. WebLLM 0.2.79 reads
 * `appConfig.model_list.find(...)`; an appConfig without that array crashes every load.
 */
export function buildModelAppConfig(
  model: LocalModelInfo,
  prebuilt: WebLlmAppConfigInput | undefined,
  useIndexedDBCache: boolean,
): WebLlmAppConfigInput & { model_list: WebLlmModelRecord[] } {
  const list = Array.isArray(prebuilt?.model_list) ? prebuilt.model_list : [];
  const entry = list.find(row => row && row.model_id === model.id);
  let record: WebLlmModelRecord;
  if (model.sourceBase) {
    // A custom GitHub model keeps its own weight URL and wasm library.
    const lib = model.modelLib || entry?.model_lib || "";
    if (!lib) throw new Error("MODEL_LIB_MISSING");
    record = { model: model.sourceBase.replace(/\/+$/, ""), model_id: model.id, model_lib: lib };
  } else if (entry && entry.model_lib && entry.model) {
    record = { ...entry, model: entry.model, model_id: model.id, model_lib: entry.model_lib };
  } else {
    throw new Error("MODEL_LIB_MISSING");
  }
  return { ...(prebuilt ?? {}), useIndexedDBCache, model_list: [record] };
}

/**
 * Downloads the missing chunks first, then loads WebLLM. The chunks live apart from the GPU shader
 * cache, so a shader crash never deletes the downloaded model: the next try resumes from what is on
 * the device, and the second load reuses the compiled shaders.
 */
export async function createLocalEngine(modelId: string, onProgress: ProgressCallback): Promise<LocalEngine> {
  const model = findModel(modelId);
  const preferred = (typeof localStorage === "undefined" ? null : localStorage.getItem(LOCAL_MODEL_SOURCE_STORAGE)) || null;
  const base = safeSourceBase(preferred);
  await registerModelCacheWorker();

  const status = await modelStatus(model.id).catch(() => null);
  const stored = status?.complete ? await verifyStoredModel(model.id).catch(() => false) : false;
  if (!stored) {
    onProgress(0, `در حال دانلود ${model.label}…`);
    await downloadModel(model.id, base, info => {
      onProgress(info.percent, info.resumed
        ? `ادامهٔ دانلود از ${Math.round(info.downloaded / (1024 * 1024))} مگابایت…`
        : `دانلود ${Math.round(info.downloaded / (1024 * 1024))} از ${Math.round(info.total / (1024 * 1024))} مگابایت…`);
    });
    if (!(await verifyStoredModel(model.id).catch(() => false))) throw new Error("MODEL_INCOMPLETE");
  }

  const url = "https://esm.run/@mlc-ai/web-llm@0.2.79";
  let module: {
    CreateMLCEngine: (model: string, options?: {
      initProgressCallback?: (report: { progress?: number; text?: string }) => void;
      appConfig?: WebLlmAppConfigInput;
    }) => Promise<{
      chat: { completions: { create: (request: { messages: LocalMessage[]; stream: true; temperature?: number; max_tokens?: number }) => Promise<AsyncIterable<{ choices: Array<{ delta?: { content?: string } }> }>> } };
      unload?: () => Promise<void>;
    }>;
    prebuiltAppConfig?: WebLlmAppConfigInput;
  };
  try {
    module = await import(/* @vite-ignore */ url) as typeof module;
  } catch {
    throw new Error("MODEL_SOURCE_UNREACHABLE");
  }
  const load = async (useIndexedDBCache: boolean) => {
    // Both built-in and custom models need a model_list; WebLLM calls appConfig.model_list.find.
    const appConfig = buildModelAppConfig(model, module.prebuiltAppConfig, useIndexedDBCache);
    return module.CreateMLCEngine(model.id, {
      appConfig,
      initProgressCallback: report => onProgress(Math.round((report.progress ?? 0) * 100), report.text ?? "در حال آماده‌سازی مدل…"),
    });
  };

  onProgress(0, "در حال آماده‌سازی موتور محلی…");
  let engine;
  try {
    engine = await load(true);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    // A shader failure is not a download failure: retry once, keep every stored chunk.
    if (!isShaderFailure(message)) throw error;
    onProgress(0, "شیدر GPU یک بار دیگر کامپایل می‌شود…");
    engine = await load(false);
  }

  return {
    async ask(messages, onDelta) {
      const stream = await engine.chat.completions.create({ messages, stream: true, temperature: 0.7, max_tokens: 1024 });
      let text = "";
      for await (const chunk of stream) {
        const piece = chunk.choices?.[0]?.delta?.content ?? "";
        if (!piece) continue;
        text += piece;
        onDelta(piece);
      }
      return text;
    },
  };
}

export type { LocalErrorCode };
