import { describe, expect, it } from "vitest";
import { MAX_BATCH, TEST_MESSAGE, testsToCsv, type TestRow } from "./modelTestRoutes";

const row = (over: Partial<TestRow> = {}): TestRow => ({
  id: "t1", model_id: "m1", provider_id: "p1", model: "gpt-test", provider: "OpenAI",
  ok: true, http_status: 200, error_code: null, latency_ms: 900,
  answer_sample: "سلام، من یک مدل هستم", tested_at: "2026-12-15T10:00:00.000Z", ...over,
});

describe("model test page", () => {
  it("has one fixed Persian test message", () => {
    expect(TEST_MESSAGE).toBe("سلام، خوبی؟ خودت را در یک جمله معرفی کن");
  });

  it("keeps one request small so the quota survives", () => {
    expect(MAX_BATCH).toBeLessThanOrEqual(5);
  });

  it("writes a CSV with a header and quoted cells", () => {
    const csv = testsToCsv([row({ model: "a,b" }), row({ id: "t2", ok: false, error_code: "HTTP_429", http_status: 429, answer_sample: 'say "hi"' })]);
    const lines = csv.replace(/^\ufeff/, "").trim().split("\n");
    expect(lines[0]).toBe("model,provider,ok,http_status,error_code,latency_ms,answer,tested_at");
    expect(lines[1]).toContain('"a,b"');
    expect(lines[2]).toContain('"error"');
    expect(csv).toContain('"say ""hi"""');
  });
});
