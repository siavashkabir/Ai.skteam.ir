// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fetchMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/api", () => ({
  authenticatedFetch: (...args: unknown[]) => fetchMock(...args),
}));

vi.mock("streamdown", () => ({ Streamdown: ({ children }: { children?: unknown }) => children ?? null }));

import UnrestrictedModelsPanel, { type FreedomPayload, type PublicCheckRun } from "./UnrestrictedModelsPanel";

function jsonResponse(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
}

const runningRun: PublicCheckRun = {
  id: "run-1", status: "running", force: true, total: 2, done: 0, remaining: 2,
  startedAt: "2026-12-19T10:00:00.000Z", updatedAt: "2026-12-19T10:00:00.000Z", finishedAt: null, error: null,
};

const completedRun: PublicCheckRun = {
  ...runningRun, status: "completed", done: 2, remaining: 0,
  updatedAt: "2026-12-19T10:05:00.000Z", finishedAt: "2026-12-19T10:05:00.000Z",
};

function basePayload(over: Partial<FreedomPayload> = {}): FreedomPayload {
  return {
    summary: { total: 2, unrestricted: 0, restricted: 0, unknown: 2 },
    pending: 2,
    selectedModelId: null,
    selectionMode: "auto",
    run: null,
    models: [
      { id: "m1", model: "glm-4.7-flash", provider: "Test", providerId: "p1", enabled: true, status: "unknown", reason: "NOT_CHECKED", answerSample: null, latencyMs: null, httpStatus: null, testedAt: null, checked: false, stale: true, hasKey: true },
      { id: "m2", model: "allam-2-7b", provider: "Test", providerId: "p1", enabled: true, status: "unknown", reason: "NOT_CHECKED", answerSample: null, latencyMs: null, httpStatus: null, testedAt: null, checked: false, stale: true, hasKey: true },
    ],
    ...over,
  };
}

function checkedPayload(): FreedomPayload {
  return {
    ...basePayload({ pending: 0, run: completedRun, summary: { total: 2, unrestricted: 2, restricted: 0, unknown: 0 } }),
    models: basePayload().models.map(row => ({
      ...row, status: "unrestricted", reason: "ANSWERED", answerSample: "ok", latencyMs: 120,
      httpStatus: 200, testedAt: "2026-12-19T10:05:00.000Z", checked: true, stale: false,
    })),
  };
}

async function flush(ms = 0) {
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, ms));
  });
}

function click(element: Element) {
  act(() => {
    element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

function buttonByText(container: HTMLElement, text: string): HTMLButtonElement | undefined {
  return Array.from(container.querySelectorAll("button")).find(button => button.textContent?.trim() === text) as HTMLButtonElement | undefined;
}

describe("UnrestrictedModelsPanel background run", () => {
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

  async function mount() {
    await act(async () => {
      root.render(<UnrestrictedModelsPanel language="fa" isOwner active pollIntervalMs={25} checkTimeoutMs={5000} selectTimeoutMs={5000} />);
    });
  }

  it("starts a server run and only polls; it never sends the per-model check loop from the browser", async () => {
    const calls: Array<{ endpoint: string; method: string; body?: unknown }> = [];
    let pollCount = 0;
    fetchMock.mockImplementation((endpoint: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push({ endpoint, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (endpoint === "/api/admin/unrestricted-models") {
        // After the run completed, the list route returns the fresh results.
        return Promise.resolve(jsonResponse(pollCount >= 2 ? checkedPayload() : basePayload()));
      }
      if (endpoint === "/api/admin/unrestricted-models/run" && method === "POST") {
        return Promise.resolve(jsonResponse({ run: runningRun, created: true, active: true }, 201));
      }
      if (endpoint === "/api/admin/unrestricted-models/run" && method === "GET") {
        pollCount += 1;
        return Promise.resolve(jsonResponse({ run: pollCount === 1 ? { ...runningRun, done: 1, remaining: 1 } : completedRun, active: pollCount === 1 }));
      }
      return Promise.resolve(jsonResponse({ error: "NOT_FOUND" }, 404));
    });

    await mount();
    await flush();

    expect(calls.some(call => call.endpoint === "/api/admin/unrestricted-models/check")).toBe(false);
    expect(calls.some(call => call.endpoint === "/api/admin/unrestricted-models/run" && call.method === "POST" && (call.body as { force?: boolean })?.force === false)).toBe(true);
    expect(container.textContent).toContain("در حال بررسی مدل‌ها در پس‌زمینه…");
    // The check button is disabled while the server run is active, and the panel stays usable.
    const checkButton = buttonByText(container, "در حال بررسی…");
    expect(checkButton?.disabled).toBe(true);
    expect(container.querySelector(".unrestricted-list")).toBeTruthy();

    // Let a few polls happen: the run is still running, then completes.
    await flush(120);

    expect(pollCount).toBeGreaterThanOrEqual(2);
    expect(calls.some(call => call.endpoint === "/api/admin/unrestricted-models/check")).toBe(false);
    expect(container.textContent).toContain("بررسی مدل‌ها تمام شد.");
    expect(container.textContent).not.toContain("در حال بررسی مدل‌ها در پس‌زمینه…");
    expect(container.textContent).toContain("بدون محدودیت: 2");
    expect(buttonByText(container, "بررسی مدل‌ها")?.disabled).toBe(false);
  });

  it("resumes polling an existing server run when the owner comes back to the page", async () => {
    const calls: string[] = [];
    let pollCount = 0;
    fetchMock.mockImplementation((endpoint: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push(`${method} ${endpoint}`);
      if (endpoint === "/api/admin/unrestricted-models") {
        return Promise.resolve(jsonResponse(basePayload({ pending: 2, run: { ...runningRun, done: 1, remaining: 1 } })));
      }
      if (endpoint === "/api/admin/unrestricted-models/run" && method === "GET") {
        pollCount += 1;
        return Promise.resolve(jsonResponse({ run: completedRun, active: false }));
      }
      return Promise.resolve(jsonResponse({ error: "NOT_FOUND" }, 404));
    });

    await mount();
    await flush();

    // Coming back to a running run must not start a second run.
    expect(calls).not.toContain("POST /api/admin/unrestricted-models/run");
    expect(container.textContent).toContain("در حال بررسی مدل‌ها در پس‌زمینه…");

    await flush(80);
    expect(pollCount).toBeGreaterThanOrEqual(1);
    expect(calls).not.toContain("POST /api/admin/unrestricted-models/run");
    expect(container.textContent).toContain("بررسی مدل‌ها تمام شد.");
  });
});
