/** Browser-local model: runs in the tab with WebGPU, needs no key and no credits. */

export type LocalSupport = {
  supported: boolean;
  reason: "ready" | "no-webgpu" | "old-browser" | "insecure" | "unsupported-browser";
  modelId: string;
  downloadMb: number;
  label: string;
};

/** A small 1.5B model keeps the first download near 1 GB, which is shown before it starts. */
export const LOCAL_MODEL_ID = "Llama-3.2-1B-Instruct-q4f16_1-MLC";
export const LOCAL_MODEL_DOWNLOAD_MB = 880;

/**
 * Chrome on a recent desktop or Android is the safe set for WebGPU.
 * Firefox, Safari and old Chrome builds hide the option instead of failing later.
 */
export function detectLocalSupport(): LocalSupport {
  const base = { modelId: LOCAL_MODEL_ID, downloadMb: LOCAL_MODEL_DOWNLOAD_MB, label: "Llama 3.2 1B روی دستگاه" };
  if (typeof navigator === "undefined") return { ...base, supported: false, reason: "unsupported-browser" };
  const ua = navigator.userAgent;
  const isChrome = /Chrome\/|CriOS\//.test(ua) && !/Edg\/|OPR\/|Firefox\//.test(ua);
  if (!isChrome) return { ...base, supported: false, reason: "unsupported-browser" };
  const version = Number(/Chrome\/(\d+)/.exec(ua)?.[1] ?? /CriOS\/(\d+)/.exec(ua)?.[1] ?? 0);
  if (version > 0 && version < 113) return { ...base, supported: false, reason: "old-browser" };
  if (!window.isSecureContext) return { ...base, supported: false, reason: "insecure" };
  if (!("gpu" in navigator)) return { ...base, supported: false, reason: "no-webgpu" };
  return { ...base, supported: true, reason: "ready" };
}

export type LocalMessage = { role: "system" | "user" | "assistant"; content: string };
export type LocalEngine = { ask(messages: LocalMessage[], onDelta: (text: string) => void): Promise<string> };

type ProgressCallback = (percent: number, text: string) => void;

/**
 * Loads WebLLM only when the member turns the local model on. The import stays out of the app
 * bundle: a member on an old device never downloads it.
 */
export async function createLocalEngine(onProgress: ProgressCallback): Promise<LocalEngine> {
  const url = "https://esm.run/@mlc-ai/web-llm@0.2.79";
  const module = await import(/* @vite-ignore */ url) as {
    CreateMLCEngine: (model: string, options?: { initProgressCallback?: (report: { progress?: number; text?: string }) => void }) => Promise<{
      chat: { completions: { create: (request: { messages: LocalMessage[]; stream: true; temperature?: number; max_tokens?: number }) => Promise<AsyncIterable<{ choices: Array<{ delta?: { content?: string } }> }>> } };
      unload?: () => Promise<void>;
    }>;
  };
  onProgress(0, "در حال آماده‌سازی موتور محلی…");
  const engine = await module.CreateMLCEngine(LOCAL_MODEL_ID, {
    initProgressCallback: report => onProgress(Math.round((report.progress ?? 0) * 100), report.text ?? "در حال دانلود مدل…"),
  });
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
