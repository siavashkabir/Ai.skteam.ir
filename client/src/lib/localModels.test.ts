import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  bytesComplete, CHUNK_BYTES, chunkCount, chunkRange, classifyLoadError, compatibleFallbackId, DEFAULT_CONTEXT_SIZE,
  DEFAULT_LOCAL_MODEL_ID, findModel, isShaderPipelineError, LOCAL_CONTEXT_SIZES, LOCAL_ERROR_FA, LOCAL_MODELS,
  missingChunks, modelBaseUrl, safeContextSize, safeSourceBase, sourceCandidates,
} from "./localModels";

describe("local model catalog", () => {
  it("starts with a light model that fits a phone", () => {
    const model = findModel(DEFAULT_LOCAL_MODEL_ID);
    expect(model.downloadMb).toBeLessThanOrEqual(400);
    expect(model.ramGb).toBeLessThanOrEqual(4);
    expect(model.recommended).toBe(true);
  });

  it("shows a size and a memory need for every model", () => {
    for (const model of LOCAL_MODELS) {
      expect(model.downloadMb).toBeGreaterThan(0);
      expect(model.ramGb).toBeGreaterThan(0);
    }
  });

  it("offers q4f32 and a smaller model for Android driver compatibility", () => {
    const ids = LOCAL_MODELS.map(model => model.id);
    expect(ids).toContain("Qwen2.5-0.5B-Instruct-q4f32_1-MLC");
    expect(ids).toContain("SmolLM2-360M-Instruct-q4f32_1-MLC");
    expect(ids).toContain("Llama-3.2-1B-Instruct-q4f32_1-MLC");
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("compatibility fallbacks and context", () => {
  it("maps a q4f16 failure to the same model in q4f32, then to a smaller model", () => {
    expect(compatibleFallbackId("Qwen2.5-0.5B-Instruct-q4f16_1-MLC")).toBe("Qwen2.5-0.5B-Instruct-q4f32_1-MLC");
    expect(compatibleFallbackId("Qwen2.5-0.5B-Instruct-q4f32_1-MLC")).toBe("SmolLM2-360M-Instruct-q4f32_1-MLC");
    expect(compatibleFallbackId("Llama-3.2-1B-Instruct-q4f16_1-MLC")).toBe("Llama-3.2-1B-Instruct-q4f32_1-MLC");
    expect(compatibleFallbackId("not-a-model")).toBeNull();
    for (const model of LOCAL_MODELS) {
      const next = compatibleFallbackId(model.id);
      if (next) expect(LOCAL_MODELS.some(item => item.id === next)).toBe(true);
    }
  });

  it("keeps context sizes useful and rejects bad saved values", () => {
    expect(LOCAL_CONTEXT_SIZES).toContain(1024);
    expect(safeContextSize("2048")).toBe(2048);
    expect(safeContextSize(1024)).toBe(1024);
    expect(safeContextSize("99999")).toBe(DEFAULT_CONTEXT_SIZE);
    expect(safeContextSize(null)).toBe(DEFAULT_CONTEXT_SIZE);
  });

  it("uses the public model proxy, never the private upload path", () => {
    expect(modelBaseUrl("m")).toMatch(/^https:\/\//);
    expect(modelBaseUrl("m")).toContain("/api/local-model/");
    expect(modelBaseUrl("m")).not.toContain("/api/v1/files");
    expect(modelBaseUrl("m")).not.toContain("/upload");
  });
});

describe("local model panel layout", () => {
  it("scrolls the open panel body inside a bounded card so the chat composer stays reachable", () => {
    const css = readFileSync(path.resolve(import.meta.dirname, "../index.css"), "utf8");
    const bodyRule = /\.local-model-body \{([^}]*)\}/u.exec(css)?.[1] ?? "";
    expect(bodyRule).toContain("max-height:");
    expect(bodyRule).toContain("overflow-y: auto");
    expect(bodyRule).toContain("overscroll-behavior: contain");
    const cardRule = /\.local-model-card \{([^}]*)\}/u.exec(css)?.[1] ?? "";
    expect(cardRule).toContain("flex-direction: column");
    expect(cardRule).toContain("min-height: 0");
    // The phone rule keeps a smaller ceiling so messages and the composer still fit.
    expect(css).toMatch(/@media \(max-width: 850px\)[\s\S]*?\.local-model-body \{[^}]*max-height:/u);
  });

  it("wraps long right-to-left guide text inside the panel and the GitHub card", () => {
    const css = readFileSync(path.resolve(import.meta.dirname, "../index.css"), "utf8");
    const sizeRule = /(?:^|\n)\.local-model-size \{([^}]*)\}/u.exec(css)?.[1] ?? "";
    expect(sizeRule).toContain("white-space: normal");
    expect(sizeRule).toContain("overflow-wrap: anywhere");
    expect(sizeRule).not.toContain("white-space: nowrap");
    // Only the short size label in the header may stay on one line.
    expect(css).toContain(".local-model-head .local-model-size { white-space: nowrap;");
    expect(css).toMatch(/\.github-model-row strong \{[^}]*white-space: normal[^}]*overflow-wrap: anywhere/u);
    expect(css).toMatch(/\.github-model-row small \{[^}]*white-space: normal[^}]*overflow-wrap: anywhere/u);
    expect(css).toMatch(/\.local-model-body \{[^}]*overflow-x: hidden/u);
    expect(css).toContain(".local-model-field select, .local-model-field input { width: 100%; max-width: 100%; min-width: 0; box-sizing: border-box; }");
    // Shared panel safety so Persian paragraphs never spill to the left in any role.
    expect(css).toMatch(/\.admin-panel p,[^{]*\.local-model-card p[^{]*\{[^}]*overflow-wrap: anywhere/u);
  });
});

describe("chunk plan", () => {
  it("counts chunks and gives an inclusive last range", () => {
    expect(chunkCount(10 * CHUNK_BYTES)).toBe(10);
    expect(chunkCount(CHUNK_BYTES + 1)).toBe(2);
    expect(chunkRange(1, CHUNK_BYTES + 10)).toEqual({ start: CHUNK_BYTES, end: CHUNK_BYTES + 9, length: 10 });
    expect(chunkRange(5, 10)).toBeNull();
  });

  it("resumes with only the missing chunks", () => {
    expect(missingChunks(3 * CHUNK_BYTES, [0, 2])).toEqual([1]);
    expect(missingChunks(3 * CHUNK_BYTES, [0, 1, 2])).toEqual([]);
  });
});

describe("download source", () => {
  it("uses the Iran-reachable proxy by default and accepts a custom https base", () => {
    expect(safeSourceBase("")).toBe("https://ai.skteam.ir/api/local-model");
    expect(safeSourceBase("http://insecure.example.com")).toBe("https://ai.skteam.ir/api/local-model");
    expect(safeSourceBase("https://models.example.com/")).toBe("https://models.example.com");
    expect(safeSourceBase("https://ai.skteam.ir/api/local-model/mlc-ai/x/resolve/main/?url=https://huggingface.co/x"))
      .toBe("https://ai.skteam.ir/api/local-model");
    expect(safeSourceBase("https://ai.skteam.ir/api/local-model?url=https://huggingface.co/x"))
      .toBe("https://ai.skteam.ir/api/local-model");
  });
});

describe("local errors", () => {
  it("maps failures to a Persian sentence", () => {
    expect(classifyLoadError("out of memory")).toBe("low-memory");
    expect(classifyLoadError("Loading GPU shader modules failed")).toBe("shader");
    expect(classifyLoadError("CreateComputePipelines failed with VK_ERROR_UNKNOWN - While initializing [ComputePipeline (unlabeled)] at InitializeSpecialization")).toBe("shader");
    expect(isShaderPipelineError("CreateComputePipelines failed with VK_ERROR_UNKNOWN")).toBe(true);
    expect(isShaderPipelineError("MODEL_FILE_NOT_FOUND")).toBe(false);
    expect(LOCAL_ERROR_FA.shader).toContain("q4f32");
    expect(LOCAL_ERROR_FA.shader).toContain("مدل سرور");
    expect(classifyLoadError("x", false)).toBe("offline");
    expect(classifyLoadError("MODEL_INCOMPLETE")).toBe("incomplete");
    expect(classifyLoadError("MODEL_SOURCE_UNREACHABLE")).toBe("source");
    expect(classifyLoadError("MODEL_SIZE_UNKNOWN")).toBe("size");
    expect(classifyLoadError("MODEL_FILE_NOT_FOUND")).toBe("not-found");
    expect(classifyLoadError("HTTP_404")).toBe("not-found");
    expect(classifyLoadError("MODEL_SOURCE_DENIED")).toBe("denied");
    expect(classifyLoadError("MODEL_PATH_NOT_ALLOWED")).toBe("denied");
    expect(classifyLoadError("no adapter found for WebGPU")).toBe("no-webgpu");
    for (const sentence of Object.values(LOCAL_ERROR_FA)) expect(sentence).toMatch(/[\u0600-\u06FF]/);
  });

  it("tries the custom source first, then the proxy, the old mirror and huggingface", () => {
    expect(sourceCandidates("https://my-mirror.test")).toEqual(["https://my-mirror.test", "https://ai.skteam.ir/api/local-model", "https://hf-mirror.com", "https://huggingface.co"]);
    expect(sourceCandidates("http://bad.test")).toEqual(["https://ai.skteam.ir/api/local-model", "https://hf-mirror.com", "https://huggingface.co"]);
    expect(sourceCandidates(null)[0]).toBe("https://ai.skteam.ir/api/local-model");
  });

  it("calls a file complete only when every byte is stored", () => {
    expect(bytesComplete(10, [0])).toBe(true);
    expect(bytesComplete(CHUNK_BYTES + 10, [0])).toBe(false);
    expect(bytesComplete(CHUNK_BYTES + 10, [0, 1])).toBe(true);
    expect(bytesComplete(0, [0])).toBe(false);
  });
});
