// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fetchMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/api", () => ({
  authenticatedFetch: (...args: unknown[]) => fetchMock(...args),
}));

vi.mock("streamdown", () => ({ Streamdown: ({ children }: { children?: unknown }) => children ?? null }));

import UnrestrictedModelsPanel, { type FreedomPayload } from "./UnrestrictedModelsPanel";

const basePayload: FreedomPayload = {
  summary: { total: 2, unrestricted: 2, restricted: 0, unknown: 0 },
  pending: 0,
  selectedModelId: "m1",
  selectionMode: "manual",
  batchSize: 2,
  models: [
    { id: "m1", model: "glm-4.7-flash", provider: "Test", providerId: "p1", enabled: true, status: "unrestricted", reason: "ANSWERED", answerSample: "ok", latencyMs: 100, httpStatus: 200, testedAt: "2026-12-17T10:00:00.000Z", checked: true, stale: false, hasKey: true },
    { id: "m2", model: "allam-2-7b", provider: "Test", providerId: "p1", enabled: true, status: "unrestricted", reason: "ANSWERED", answerSample: "ok", latencyMs: 100, httpStatus: 200, testedAt: "2026-12-17T10:00:00.000Z", checked: true, stale: false, hasKey: true },
  ],
};

function jsonResponse(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
}

function deferred() {
  let resolve!: (value: Response) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<Response>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

/** A fetch that never answers on its own but rejects when its AbortSignal fires. */
function hangingRequest(signal?: AbortSignal | null) {
  return new Promise<Response>((_resolve, reject) => {
    signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
  });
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

describe("UnrestrictedModelsPanel model selection", () => {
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

  async function mount(selectTimeoutMs = 5000) {
    await act(async () => {
      root.render(<UnrestrictedModelsPanel language="fa" isOwner active selectTimeoutMs={selectTimeoutMs} />);
    });
    await flush();
  }

  it("sends a clear request with modelId null while another select is still saving, and aborts that select", async () => {
    const selectSignals: Array<AbortSignal | null | undefined> = [];
    const bodies: Array<{ modelId: string | null }> = [];
    const selectRequests: Array<ReturnType<typeof deferred>> = [];
    fetchMock.mockImplementation((endpoint: string, init?: RequestInit) => {
      if (endpoint === "/api/admin/unrestricted-models") return Promise.resolve(jsonResponse(basePayload));
      if (endpoint === "/api/admin/unrestricted-models/select") {
        selectSignals.push(init?.signal);
        bodies.push(JSON.parse(String(init?.body ?? "{}")) as { modelId: string | null });
        const request = deferred();
        selectRequests.push(request);
        return request.promise;
      }
      return Promise.resolve(jsonResponse({}, 404));
    });

    await mount();
    const selectButton = buttonByText(container, "انتخاب برای چت مالک");
    expect(selectButton).toBeTruthy();
    click(selectButton!);
    await flush();
    // The first select (allam-2-7b) is now pending.
    expect(bodies).toEqual([{ modelId: "m2" }]);
    expect(container.textContent).toContain("در حال ذخیره…");

    // Clear must stay clickable while the select is saving.
    const clearButton = buttonByText(container, "لغو انتخاب");
    expect(clearButton).toBeTruthy();
    expect(clearButton!.disabled).toBe(false);
    click(clearButton!);
    await flush();

    expect(bodies).toEqual([{ modelId: "m2" }, { modelId: null }]);
    expect(selectSignals[0]?.aborted).toBe(true);
    expect(selectSignals[1]?.aborted).toBe(false);

    await act(async () => {
      selectRequests[1].resolve(jsonResponse({ selectedModelId: null, selectionMode: "auto" }));
    });
    await flush();

    expect(container.textContent).toContain("مدل پیش‌فرض پنل");
    expect(container.textContent).not.toContain("در حال ذخیره…");
    // After the clear finishes, the next model can be selected.
    const nextButton = buttonByText(container, "انتخاب برای چت مالک");
    expect(nextButton).toBeTruthy();
    expect(nextButton!.disabled).toBe(false);
  });

  it("releases the buttons and shows the error after the select timeout, and keeps the saved model", async () => {
    fetchMock.mockImplementation((endpoint: string, init?: RequestInit) => {
      if (endpoint === "/api/admin/unrestricted-models") return Promise.resolve(jsonResponse(basePayload));
      if (endpoint === "/api/admin/unrestricted-models/select") return hangingRequest(init?.signal);
      return Promise.resolve(jsonResponse({}, 404));
    });

    await mount(30);
    click(buttonByText(container, "انتخاب برای چت مالک")!);
    await flush();
    expect(container.textContent).toContain("در حال ذخیره…");

    await flush(80);

    expect(container.querySelector('[role="alert"]')?.textContent).toBe("ثبت مدل انجام نشد. دوباره تلاش کن.");
    expect(container.textContent).not.toContain("در حال ذخیره…");
    const selectButton = buttonByText(container, "انتخاب برای چت مالک");
    expect(selectButton).toBeTruthy();
    expect(selectButton!.disabled).toBe(false);
    // selectedId still shows the model that is really saved on the server.
    expect(container.textContent).toContain("glm-4.7-flash");
    expect(buttonByText(container, "لغو انتخاب")).toBeTruthy();
  });
});
