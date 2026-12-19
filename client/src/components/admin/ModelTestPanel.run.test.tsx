// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fetchMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/api", () => ({
  authenticatedFetch: (...args: unknown[]) => fetchMock(...args),
}));

vi.mock("streamdown", () => ({ Streamdown: ({ children }: { children?: unknown }) => children ?? null }));

import ModelTestPanel, { type ModelRow } from "./ModelTestPanel";

function jsonResponse(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
}

const model: ModelRow = {
  id: "11111111-1111-4111-8111-111111111111",
  model: "test/chat-model",
  providerId: "22222222-2222-4222-8222-222222222222",
  provider: "Test",
  availability: "available",
  enabled: true,
  billing: { kind: "free", reason: "رایگان", testable: true },
  last: null,
  testable: true,
  notTestableReason: null,
  hasKey: true,
  hasEndpoint: true,
};

const runningRun = {
  id: "run-1", status: "running", total: 1, done: 0, remaining: 1,
  startedAt: "2026-12-19T10:00:00.000Z", updatedAt: "2026-12-19T10:00:00.000Z", finishedAt: null, error: null,
};
const completedRun = { ...runningRun, status: "completed", done: 1, remaining: 0, finishedAt: "2026-12-19T10:01:00.000Z" };

async function flush(ms = 0) {
  await act(async () => { await new Promise(resolve => setTimeout(resolve, ms)); });
}

describe("ModelTestPanel background run", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    fetchMock.mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("sends one start request and only polls the run status; it never tests models one by one from the browser", async () => {
    const calls: Array<{ endpoint: string; method: string; body?: unknown }> = [];
    let runPolls = 0;
    let started = false;
    fetchMock.mockImplementation((endpoint: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push({ endpoint, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (endpoint === "/api/admin/model-tests") return Promise.resolve(jsonResponse({ models: [model], message: "سلام" }));
      if (endpoint === "/api/admin/model-failures") return Promise.resolve(jsonResponse({ failures: [] }));
      if (endpoint === "/api/admin/model-tests/run" && method === "POST") { started = true; return Promise.resolve(jsonResponse({ run: runningRun, created: true, active: true }, 201)); }
      if (endpoint === "/api/admin/model-tests/run" && method === "GET") {
        if (!started) return Promise.resolve(jsonResponse({ run: null, active: false }));
        runPolls += 1;
        return Promise.resolve(jsonResponse({ run: runPolls >= 2 ? completedRun : runningRun, active: runPolls < 2 }));
      }
      return Promise.resolve(jsonResponse({ error: "NOT_FOUND" }, 404));
    });

    await act(async () => { root.render(<ModelTestPanel language="fa" pollIntervalMs={20} />); });
    await flush();

    const startButton = Array.from(container.querySelectorAll("button")).find(button => button.textContent?.includes("تست این فهرست"));
    expect(startButton).toBeTruthy();
    await act(async () => { startButton!.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    await flush();
    expect(container.textContent).toContain("تست در پس‌زمینه شروع شد");

    await flush(80);
    await flush();

    expect(calls.some(call => call.endpoint === "/api/admin/model-tests/batch")).toBe(false);
    const startCall = calls.find(call => call.endpoint === "/api/admin/model-tests/run" && call.method === "POST");
    expect(startCall).toBeTruthy();
    expect((startCall!.body as { modelIds: string[] }).modelIds).toEqual([model.id]);
    expect(calls.filter(call => call.endpoint === "/api/admin/model-tests/run" && call.method === "GET").length).toBeGreaterThanOrEqual(2);
  });
});
