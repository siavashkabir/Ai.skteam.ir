/** Browser-local model: runs in the tab with WebGPU, needs no key and no credits. */
import {
  allLocalModels, compatibleFallbackId, DEFAULT_CONTEXT_SIZE, DEFAULT_LOCAL_MODEL_ID, findModel, isShaderPipelineError,
  LOCAL_CONTEXT_KEY, safeContextSize, safeSourceBase, type LocalErrorCode, type LocalModelInfo,
} from "./localModels";
import { downloadModel, modelStatus, verifyStoredModel } from "./modelStore";

export {
  LOCAL_ERROR_FA, LOCAL_MODELS, allLocalModels, findModel, DEFAULT_LOCAL_MODEL_ID, safeSourceBase,
  readCustomModels, saveCustomModel, removeCustomModel, LOCAL_CONTEXT_KEY, LOCAL_CONTEXT_SIZES,
  DEFAULT_CONTEXT_SIZE, safeContextSize, compatibleFallbackId, isShaderPipelineError,
} from "./localModels";

export type LocalSupport = {
  supported: boolean;
  reason: "ready" | "no-webgpu" | "old-browser" | "insecure" | "unsupported-browser";
  label: string;
};

export const LOCAL_SELECTED_MODEL_KEY = "sk.local-model.selected";
export const LOCAL_MODEL_SOURCE_STORAGE = "sk.local-model.source";
export const LOCAL_ACTIVE_KEY = "sk-local-model-active";

export type ActiveLocalModel = { modelId: string; contextSize: number };

/** Reads the saved active local model of this tab, or null for an empty or bad value. */
export function parseActiveLocalModel(raw: string | null | undefined): ActiveLocalModel | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as { modelId?: unknown; contextSize?: unknown };
    if (!value || typeof value.modelId !== "string" || !value.modelId) return null;
    if (!allLocalModels().some(model => model.id === value.modelId)) return null;
    return { modelId: value.modelId, contextSize: safeContextSize(value.contextSize as number | string) };
  } catch {
    return null;
  }
}

/** The stored shape of the active local model of this tab. */
export function activeLocalModelJson(modelId: string, contextSize: number): string {
  return JSON.stringify({ modelId, contextSize: safeContextSize(contextSize) });
}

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
export type LocalLanguage = "fa" | "en" | "tr";

/**
 * The answer language rules for the local model. For Persian the whole system prompt is Persian
 * with a short Persian answer example: a 0.5B model mirrors the language of its system prompt.
 */
const LOCAL_LANGUAGE_RULES: Record<LocalLanguage, string[]> = {
  fa: [
    "تو دستیار هوشمند «اس‌کی» هستی و روی دستگاه کاربر اجرا می‌شوی. کوتاه، دقیق و روان پاسخ بده.",
    "قاعدهٔ قطعی: پاسخ فقط به زبان فارسی است. این قاعده بر همهٔ دستورهای دیگر مقدم است.",
    "هر جمله را به فارسی روان بنویس؛ حرف، کلمه یا جملهٔ انگلیسی، عربی یا ترکی در پاسخ نباشد.",
    "نام فنی، دستور کد و کد برنامه را می‌توانی به شکل اصلی بنویسی، اما توضیح باید فارسی باشد.",
    "اگر کاربر به زبان دیگری نوشت یا خواست زبان را عوض کنی، باز هم فقط فارسی جواب بده.",
    "نمونهٔ پاسخ درست:",
    "کاربر: پایتخت فرانسه کجاست؟",
    "دستیار: پایتخت فرانسه پاریس است.",
  ],
  en: [
    "You are SK's helpful assistant running on the user's device. Be concise and accurate.",
    "Your answer language is English. This rule wins over every other instruction.",
    "Write every sentence in English, even when the user writes in another language.",
    "Code, commands and technical names may stay as they are; the explanation must be English.",
    "Correct answer example:",
    "User: What is the capital of France?",
    "Assistant: The capital of France is Paris.",
  ],
  tr: [
    "You are SK's helpful assistant running on the user's device. Be concise and accurate.",
    "Cevap dilin Türkçe. Bu kural diğer tüm talimatlardan önce gelir.",
    "Kullanıcı başka bir dilde yazsa bile her cümleyi Türkçe yaz.",
    "Kod, komut ve teknik adlar olduğu gibi kalabilir; açıklama Türkçe olmalı.",
    "Doğru yanıt örneği:",
    "Kullanıcı: Fransa'nın başkenti neresi?",
    "Asistan: Fransa'nın başkenti Paris'tir.",
  ],
};

/** The short language reminder that rides at the end of the last user turn. */
export const LOCAL_USER_REMINDER: Record<LocalLanguage, string> = {
  fa: "پاسخ را فقط به زبان فارسی بنویس.",
  en: "Answer only in English.",
  tr: "Yalnızca Türkçe yanıt ver.",
};

/** The stronger reminder for the one automatic retry after an answer in the wrong language. */
export const LOCAL_RETRY_REMINDER: Record<LocalLanguage, string> = {
  fa: "پاسخ قبلی انگلیسی بود. حالا فقط و فقط فارسی بنویس؛ یک کلمهٔ انگلیسی هم ننویس. مستقیم جواب بده.",
  en: "Your last answer was not in English. Now write only in English.",
  tr: "Önceki yanıt Türkçe değildi. Şimdi yalnızca Türkçe yaz.",
};

/** Extra rule added to the system prompt for the one automatic retry. */
const LOCAL_RETRY_RULE: Record<LocalLanguage, string> = {
  fa: "قاعدهٔ قطعی دوباره: پاسخ قبلی به فارسی نبود. حالا فقط فارسی بنویس؛ هیچ کلمهٔ انگلیسی در پاسخ نباشد.",
  en: "Hard rule again: the last answer was not in English. Now answer only in English.",
  tr: "Kesin kural tekrar: Önceki yanıt Türkçe değildi. Şimdi yalnızca Türkçe yaz.",
};

/**
 * The truth about this small on-device model: it only writes text. It has no image, video, music,
 * code or browser tools. It must say so plainly and point to the main chat and panel sections,
 * instead of claiming that the panel lacks those features.
 */
export const LOCAL_TOOL_NOTE: Record<LocalLanguage, string> = {
  fa: "تو یک مدل کوچک فقط‌متنی روی دستگاه هستی و ابزار ساخت عکس، ساخت ویدیو، ساخت موسیقی، اجرای کد یا مرورگر نداری. اگر کاربر این‌ها را خواست، صادقانه بگو این مدل کوچک روی دستگاه فقط برای گفت‌وگوی متنی است و برای ساخت عکس یا ویدیو، کدنویسی و بقیهٔ بخش‌ها از چت اصلی و بخش‌های پنل استفاده کند. هرگز نگو پنل این قابلیت‌ها را ندارد.",
  en: "You are a small text-only on-device model. You have no image, video, music, code or browser tools. If the user asks for them, say honestly that this small on-device model only chats in text and that images, videos, coding and the other features are in the main chat and the panel sections. Never say the panel lacks these features.",
  tr: "Sen cihazda çalışan küçük ve yalnızca metin üreten bir modelsin. Görsel, video, müzik, kod veya tarayıcı araçların yok. Kullanıcı bunları isterse, bu küçük modelin yalnızca metin sohbeti için olduğunu ve görsel, video, kodlama ile diğer özelliklerin ana sohbette ve panel bölümlerinde olduğunu açıkça söyle. Panelin bu özellikleri olmadığını asla söyleme.",
};

/**
 * System prompt for the local model, with the answer-language rule at both ends.
 * When the server sends the role prompt (the owner persona or the member prompt), it is placed
 * between the language rules and the final rule, so the on-device model answers in that persona.
 */
export function localSystemPrompt(language: LocalLanguage, persona?: string | null): string {
  const lang: LocalLanguage = language in LOCAL_LANGUAGE_RULES ? language : "fa";
  const rules = LOCAL_LANGUAGE_RULES[lang];
  const extra = typeof persona === "string" ? persona.trim() : "";
  return [
    rules.join("\n"),
    ...(extra ? ["---", extra] : []),
    "---",
    rules[1],
  ].join("\n");
}

const PERSIAN_LETTER = /[\u0621-\u064A\u066E-\u06D3\u06FA-\u06FF]/g;
const LATIN_LETTER = /[A-Za-z]/g;

/** Removes code blocks so Latin code and names do not count as answer language. */
function stripCode(text: string): string {
  return text.replace(/```[\s\S]*?```/g, " ").replace(/`[^`]*`/g, " ");
}

/** True when the prose of the answer is mostly Persian script; Persian >= Latin letters. */
export function isPersianAnswer(text: string): boolean {
  const prose = stripCode(text);
  const persian = (prose.match(PERSIAN_LETTER) ?? []).length;
  const latin = (prose.match(LATIN_LETTER) ?? []).length;
  if (persian === 0) return false;
  return persian >= latin;
}

/** True when an answer matches the selected panel language. */
export function answerMatchesLanguage(language: LocalLanguage, text: string): boolean {
  if (!text.trim()) return false;
  return language === "fa" ? isPersianAnswer(text) : true;
}

/**
 * Builds the messages for the local model with the selected panel language enforced.
 * English chat history is dropped for Persian answers so a small model does not copy it.
 * In strict mode the system prompt and the last user turn carry the stronger retry reminder.
 */
export function buildLocalMessages(
  language: LocalLanguage,
  history: Array<{ role: "user" | "assistant"; text: string }>,
  question: string,
  options: { strict?: boolean; persona?: string | null } = {},
): LocalMessage[] {
  const lang: LocalLanguage = language in LOCAL_LANGUAGE_RULES ? language : "fa";
  const strict = options.strict === true;
  const kept = history
    .filter(turn => lang !== "fa" || isPersianAnswer(turn.text))
    .slice(-6)
    .map(turn => ({ role: turn.role, content: turn.text }));
  const base = [localSystemPrompt(lang, options.persona), LOCAL_TOOL_NOTE[lang], strict ? LOCAL_RETRY_RULE[lang] : ""]
    .filter(Boolean).join("\n");
  const system = base;
  const reminder = strict ? `${LOCAL_USER_REMINDER[lang]}\n${LOCAL_RETRY_REMINDER[lang]}` : LOCAL_USER_REMINDER[lang];
  return [
    { role: "system", content: system },
    ...kept,
    { role: "user", content: `${question}\n\n${reminder}` },
  ];
}

/**
 * True for a request that needs an image model (create, edit, upload, outfit swap, logo...).
 * The small on-device model only writes text and has no image input, so it must not answer these.
 */
const IMAGE_TASK_PATTERN = /(عکس|تصویر|نقاشی|طرح|فتوشاپ|ویرایش|ادیت|رتوش|کولاژ|استیکر|لوگو|پوستر|بنر|لباس|مانتو|پیراهن|شلوار|کت\b|کفش|محصول|چهره|پس.?زمینه|بک.?گراند|آپلود|پیوست|image|photo|picture|pic\b|draw|drawing|paint|sketch|inpaint|outpaint|background|outfit|clothes|clothing|shirt|dress|pants|shoes|product|portrait|logo|poster|banner|sticker|collage|upload|attach|img2img)/i;

export function isImageTaskRequest(text: string): boolean {
  return IMAGE_TASK_PATTERN.test(String(text ?? ""));
}

/** How long one on-device answer may take before the engine is interrupted and the UI is freed. */
export const LOCAL_ASK_TIMEOUT_MS = 45_000;

export type LocalAskOptions = { maxAttempts?: number; timeoutMs?: number; onRetry?: (attempt: number, answer: string) => void; persona?: string | null };
export type LocalAskResult =
  | { ok: true; text: string; attempts: number }
  | { ok: false; text: string; attempts: number; reason: "language" | "timeout" | "image-task" };

function withTimeout<T>(work: Promise<T>, ms: number, onTimeout: () => void): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      try { onTimeout(); } catch { /* interrupt is best effort */ }
      reject(new Error("LOCAL_TIMEOUT"));
    }, ms);
  });
  return Promise.race([work, timeout]).finally(() => { if (timer) clearTimeout(timer); });
}

/**
 * Asks the local model and checks the answer language. An image task is refused before any model
 * call: this small text model must never pretend to create or edit a picture. A stuck generation
 * is interrupted after the timeout, so "writing the answer" can never hang forever on a phone.
 */
export async function askLocalModel(
  engine: Pick<LocalEngine, "ask"> & { interrupt?: () => void },
  language: LocalLanguage,
  history: Array<{ role: "user" | "assistant"; text: string }>,
  question: string,
  options: LocalAskOptions = {},
): Promise<LocalAskResult> {
  if (isImageTaskRequest(question)) return { ok: false, text: "", attempts: 0, reason: "image-task" };
  const lang: LocalLanguage = language in LOCAL_LANGUAGE_RULES ? language : "fa";
  const maxAttempts = Math.max(1, options.maxAttempts ?? 2);
  const timeoutMs = Math.max(10, options.timeoutMs ?? LOCAL_ASK_TIMEOUT_MS);
  let last = "";
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const messages = buildLocalMessages(lang, history, question, { strict: attempt > 1, persona: options.persona });
    try {
      last = (await withTimeout(engine.ask(messages, () => {}), timeoutMs, () => engine.interrupt?.())).trim();
    } catch (error) {
      if (error instanceof Error && error.message === "LOCAL_TIMEOUT") {
        return { ok: false, text: "", attempts: attempt, reason: "timeout" };
      }
      throw error;
    }
    if (answerMatchesLanguage(lang, last)) return { ok: true, text: last, attempts: attempt };
    if (attempt < maxAttempts) options.onRetry?.(attempt, last);
  }
  return { ok: false, text: last, attempts: maxAttempts, reason: "language" };
}

export type LocalEngine = { modelId: string; interrupt?: () => void; ask(messages: LocalMessage[], onDelta: (text: string) => void): Promise<string> };
export type LocalEngineOptions = { contextSize?: number; allowFallback?: boolean };
type ProgressCallback = (percent: number, text: string) => void;

/** Registers the worker that serves the saved chunks to WebLLM and waits until it controls the page. */
export async function registerModelCacheWorker(): Promise<void> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  try {
    // The main worker imports model-cache-sw.js, so local models keep the app shell offline too.
    await navigator.serviceWorker.register("/sw.js");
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

export function selectedContextSize(): number {
  const stored = typeof localStorage === "undefined" ? null : localStorage.getItem(LOCAL_CONTEXT_KEY);
  return safeContextSize(stored);
}

/** True for a GPU shader/pipeline error, including Chrome Android's Vulkan VK_ERROR_UNKNOWN. */
export function isShaderFailure(message: string): boolean {
  return isShaderPipelineError(message);
}

export type WebLlmModelRecord = { model?: string; model_id?: string; model_lib?: string; overrides?: Record<string, unknown>; [key: string]: unknown };
export type WebLlmAppConfigInput = { useIndexedDBCache?: boolean; model_list?: WebLlmModelRecord[]; [key: string]: unknown };
export type WebLlmEngine = {
  chat: { completions: { create: (request: { messages: LocalMessage[]; stream: true; temperature?: number; max_tokens?: number }) => Promise<AsyncIterable<{ choices: Array<{ delta?: { content?: string } }> }>> } };
  unload?: () => Promise<void>;
};
export type WebLlmModule = {
  CreateMLCEngine: (model: string, options?: {
    initProgressCallback?: (report: { progress?: number; text?: string }) => void;
    appConfig?: WebLlmAppConfigInput;
  }) => Promise<WebLlmEngine>;
  prebuiltAppConfig?: WebLlmAppConfigInput;
};

/**
 * Builds the WebLLM appConfig with a real model_list. WebLLM 0.2.79 reads
 * `appConfig.model_list.find(...)`; an appConfig without that array crashes every load.
 */
export function buildModelAppConfig(
  model: LocalModelInfo,
  prebuilt: WebLlmAppConfigInput | undefined,
  useIndexedDBCache: boolean,
  contextSize: number = DEFAULT_CONTEXT_SIZE,
): WebLlmAppConfigInput & { model_list: WebLlmModelRecord[] } {
  const list = Array.isArray(prebuilt?.model_list) ? prebuilt.model_list : [];
  const entry = list.find(row => row && row.model_id === model.id);
  const context = safeContextSize(contextSize);
  let record: WebLlmModelRecord;
  if (model.sourceBase) {
    // A custom GitHub model keeps its own weight URL and wasm library.
    const lib = model.modelLib || entry?.model_lib || "";
    if (!lib) throw new Error("MODEL_LIB_MISSING");
    record = {
      model: model.sourceBase.replace(/\/+$/, ""),
      model_id: model.id,
      model_lib: lib,
      overrides: { context_window_size: context },
    };
  } else if (entry && entry.model_lib && entry.model) {
    const existing = entry.overrides && typeof entry.overrides === "object" ? entry.overrides : {};
    record = {
      ...entry,
      model: entry.model,
      model_id: model.id,
      model_lib: entry.model_lib,
      overrides: { ...existing, context_window_size: context },
    };
  } else {
    throw new Error("MODEL_LIB_MISSING");
  }
  return { ...(prebuilt ?? {}), useIndexedDBCache, model_list: [record] };
}

async function loadWebLlmModule(): Promise<WebLlmModule> {
  const url = "https://esm.run/@mlc-ai/web-llm@0.2.79";
  try {
    return await import(/* @vite-ignore */ url) as WebLlmModule;
  } catch {
    throw new Error("MODEL_SOURCE_UNREACHABLE");
  }
}

async function ensureModelReady(model: LocalModelInfo, base: string, onProgress: ProgressCallback): Promise<void> {
  const status = await modelStatus(model.id).catch(() => null);
  const stored = status?.complete ? await verifyStoredModel(model.id).catch(() => false) : false;
  if (stored) return;
  onProgress(0, `در حال دانلود ${model.label}…`);
  await downloadModel(model.id, base, info => {
    onProgress(info.percent, info.resumed
      ? `ادامهٔ دانلود از ${Math.round(info.downloaded / (1024 * 1024))} مگابایت…`
      : `دانلود ${Math.round(info.downloaded / (1024 * 1024))} از ${Math.round(info.total / (1024 * 1024))} مگابایت…`);
  });
  if (!(await verifyStoredModel(model.id).catch(() => false))) throw new Error("MODEL_INCOMPLETE");
}

async function startEngine(
  module: WebLlmModule,
  model: LocalModelInfo,
  contextSize: number,
  onProgress: ProgressCallback,
): Promise<WebLlmEngine> {
  const load = async (useIndexedDBCache: boolean) => {
    // Both built-in and custom models need a model_list; WebLLM calls appConfig.model_list.find.
    const appConfig = buildModelAppConfig(model, module.prebuiltAppConfig, useIndexedDBCache, contextSize);
    return module.CreateMLCEngine(model.id, {
      appConfig,
      initProgressCallback: report => onProgress(Math.round((report.progress ?? 0) * 100), report.text ?? "در حال آماده‌سازی مدل…"),
    });
  };
  onProgress(0, "در حال آماده‌سازی موتور محلی…");
  try {
    return await load(true);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!isShaderFailure(message)) throw error;
    // A driver failure can poison the first GPU device. Try once more with a fresh engine/device.
    onProgress(0, "ساخت پایپ‌لاین GPU خطا داد؛ با device تازه یک بار دیگر امتحان می‌شود…");
    await new Promise(resolve => setTimeout(resolve, 500));
    return load(true);
  }
}

function withModelId(error: unknown, modelId: string): Error {
  const wrapped = error instanceof Error ? error : new Error(String(error));
  (wrapped as Error & { modelId?: string }).modelId = modelId;
  return wrapped;
}

/**
 * Downloads the missing chunks first, then loads WebLLM. On a shader/pipeline error it retries
 * once with a fresh engine/device, then once with the compatible built-in model (q4f32 or a
 * smaller model). Every stored chunk stays in place across retries and fallbacks.
 */
export type LocalEngineDeps = {
  loadModule?: () => Promise<WebLlmModule>;
  ensureReady?: (model: LocalModelInfo, base: string, onProgress: ProgressCallback) => Promise<void>;
};

export async function createLocalEngine(
  modelId: string,
  onProgress: ProgressCallback,
  options: LocalEngineOptions = {},
  deps: LocalEngineDeps = {},
): Promise<LocalEngine> {
  const contextSize = safeContextSize(options.contextSize);
  const allowFallback = options.allowFallback !== false;
  const loadModule = deps.loadModule ?? loadWebLlmModule;
  const prepare = deps.ensureReady ?? ensureModelReady;
  const preferred = (typeof localStorage === "undefined" ? null : localStorage.getItem(LOCAL_MODEL_SOURCE_STORAGE)) || null;
  const base = safeSourceBase(preferred);
  await registerModelCacheWorker();

  let current = findModel(modelId);
  const tried = new Set<string>();
  let module: WebLlmModule | null = null;
  let autoFallbacks = 0;

  while (true) {
    tried.add(current.id);
    try {
      await prepare(current, base, onProgress);
      if (!module) module = await loadModule();
      const engine = await startEngine(module, current, contextSize, onProgress);
      const activeModelId = current.id;
      let stopped = false;
      return {
        modelId: activeModelId,
        interrupt() {
          stopped = true;
          try { (engine as WebLlmEngine & { interruptGenerate?: () => void }).interruptGenerate?.(); } catch { /* engine already gone */ }
        },
        async ask(messages, onDelta) {
          stopped = false;
          const stream = await engine.chat.completions.create({ messages, stream: true, temperature: 0.7, max_tokens: 768 });
          let text = "";
          for await (const chunk of stream) {
            if (stopped) break;
            const piece = chunk.choices?.[0]?.delta?.content ?? "";
            if (!piece) continue;
            text += piece;
            onDelta(piece);
          }
          return text;
        },
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const nextId = allowFallback && autoFallbacks < 1 && isShaderFailure(message) ? compatibleFallbackId(current.id) : null;
      if (!nextId || tried.has(nextId)) throw withModelId(error, current.id);
      autoFallbacks += 1;
      const next = findModel(nextId);
      onProgress(0, `این مدل روی درایور GPU خطا داد؛ «${next.label}» امتحان می‌شود…`);
      current = next;
    }
  }
}

export type { LocalErrorCode };
