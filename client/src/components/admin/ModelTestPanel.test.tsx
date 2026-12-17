import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TestResultCell, filterModelRows, freeCounts, testErrorLabel, type ModelRow } from "./ModelTestPanel";

const base: ModelRow = {
  id: "m1", model: "canopylabs/orpheus-v1-english", providerId: "p1", provider: "Groq",
  availability: "available", enabled: true,
  billing: { kind: "free", reason: "رایگان", testable: true },
  last: null, testable: true, notTestableReason: null, hasKey: true, hasEndpoint: true,
};

const row = (over: Partial<ModelRow>): ModelRow => ({ ...base, ...over });

describe("model test result labels", () => {
  it("labels a non-chat audio model clearly instead of showing a failed HTTP 400", () => {
    const html = renderToStaticMarkup(<TestResultCell language="fa" model={row({
      model: "canopylabs/orpheus-v1-english", testable: false, notTestableReason: "NOT_CHAT_MODEL",
      last: { id: "t1", model_id: "m1", provider_id: "p1", model: "canopylabs/orpheus-v1-english", provider: "Groq", ok: false, http_status: 400, error_code: "HTTP_400", latency_ms: 117, answer_sample: null, tested_at: "2026-12-17T00:00:00.000Z" },
    })} />);
    expect(html).toContain("مدل غیرچت");
    expect(html).not.toContain("HTTP_400");
  });

  it("labels a batch model clearly instead of showing a failed HTTP 404", () => {
    const html = renderToStaticMarkup(<TestResultCell language="fa" model={row({
      model: "deepseek/deepseek-v4.1-flash-1214:batch", testable: false, notTestableReason: "BATCH_ENDPOINT",
    })} />);
    expect(html).toContain("مدل batch");
    expect(html).toContain("با تست چت سنجیده نمی‌شود");
  });

  it("labels a model with no active key clearly", () => {
    const html = renderToStaticMarkup(<TestResultCell language="fa" model={row({ hasKey: false, last: null })} />);
    expect(html).toContain("کلید فعال ندارد");
  });

  it("still shows a real failure of a chat model with a clear reason", () => {
    const html = renderToStaticMarkup(<TestResultCell language="fa" model={row({
      model: "fireworks/ember-1", last: { id: "t2", model_id: "m1", provider_id: "p1", model: "fireworks/ember-1", provider: "OpenRouter", ok: false, http_status: 404, error_code: "HTTP_404", latency_ms: 118, answer_sample: null, tested_at: "2026-12-17T00:00:00.000Z" },
    })} />);
    expect(html).toContain("مدل روی این ارائه‌دهنده پیدا نشد");
    expect(html).toContain("is-error");
  });

  it("shows a skipped stored error as skipped, not as a successful chat model", () => {
    const html = renderToStaticMarkup(<TestResultCell language="fa" model={row({
      model: "meta-llama/llama-prompt-guard-2-86m", testable: true,
      last: { id: "t3", model_id: "m1", provider_id: "p1", model: "meta-llama/llama-prompt-guard-2-86m", provider: "Groq", ok: false, http_status: null, error_code: "NOT_CHAT_MODEL", latency_ms: null, answer_sample: null, tested_at: "2026-12-17T00:00:00.000Z" },
    })} />);
    expect(html).toContain("مدل غیرچت");
    expect(html).not.toContain("موفق");
  });

  it("never counts a guard model or a skipped row under the Ok filter", () => {
    const guard = row({
      id: "guard", model: "meta-llama/llama-prompt-guard-2-86m", testable: false, notTestableReason: "NOT_CHAT_MODEL",
      last: { id: "t1", model_id: "guard", provider_id: "p1", model: "meta-llama/llama-prompt-guard-2-86m", provider: "Groq", ok: true, http_status: 200, error_code: null, latency_ms: 173, answer_sample: "", tested_at: "2026-12-17T00:00:00.000Z" },
    });
    const nonChat = row({ id: "nc", model: "meta-llama/llama-prompt-guard-2-86m", testable: false, notTestableReason: "NOT_CHAT_MODEL", last: null });
    const chatOk = row({
      id: "ok", model: "fireworks/ember-1",
      last: { id: "t2", model_id: "ok", provider_id: "p1", model: "fireworks/ember-1", provider: "OpenRouter", ok: true, http_status: 200, error_code: null, latency_ms: 210, answer_sample: "سلام", tested_at: "2026-12-17T00:00:00.000Z" },
    });
    const skipped = row({
      id: "sk", model: "gpt-4o", hasKey: false,
      last: { id: "t3", model_id: "sk", provider_id: "p1", model: "gpt-4o", provider: "OpenAI", ok: false, http_status: null, error_code: "NO_ACTIVE_KEY", latency_ms: null, answer_sample: null, tested_at: "2026-12-17T00:00:00.000Z" },
    });
    const failed = row({
      id: "fail", model: "fireworks/other",
      last: { id: "t4", model_id: "fail", provider_id: "p1", model: "fireworks/other", provider: "OpenRouter", ok: false, http_status: 404, error_code: "HTTP_404", latency_ms: 118, answer_sample: null, tested_at: "2026-12-17T00:00:00.000Z" },
    });
    const models = [guard, nonChat, chatOk, skipped, failed];
    expect(filterModelRows(models, { price: "all", state: "ok", search: "", sort: "model" }).map(m => m.id)).toEqual(["ok"]);
    expect(filterModelRows(models, { price: "all", state: "error", search: "", sort: "model" }).map(m => m.id)).toEqual(["fail"]);
    expect(freeCounts(models)).toEqual({ freeTestable: 2, freeAll: 5 });
  });

  it("maps raw codes to clear sentences", () => {
    expect(testErrorLabel("fa", "NO_ACTIVE_KEY")).toBe("کلید فعال ندارد");
    expect(testErrorLabel("fa", "NOT_CHAT_MODEL")).toContain("مدل غیرچت");
    expect(testErrorLabel("fa", "BATCH_ENDPOINT")).toContain("مدل batch");
    expect(testErrorLabel("fa", "HTTP_400")).toContain("درخواست رد شد");
    expect(testErrorLabel("fa", "HTTP_429")).toContain("۴۲۹");
    expect(testErrorLabel("en", "NO_ACTIVE_KEY")).toBe("No active key");
  });
});
