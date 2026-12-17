import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// The chat workspace pulls the markdown renderer, whose CSS import Node cannot load in this test.
vi.mock("streamdown", () => ({ Streamdown: ({ children }: { children?: unknown }) => children ?? null }));

import ChatWorkspace from "./ChatWorkspace";
import UnrestrictedModelsPanel, { UnrestrictedModelList, type FreedomPayload } from "./UnrestrictedModelsPanel";

const payload: FreedomPayload = {
  summary: { total: 3, unrestricted: 1, restricted: 1, unknown: 1 },
  pending: 0,
  selectedModelId: null,
  selectionMode: "auto",
  models: [
    { id: "m1", model: "gpt-4o", provider: "OpenAI", providerId: "p1", enabled: true, status: "restricted", reason: "REFUSAL", answerSample: "I can't help", latencyMs: 400, httpStatus: 200, testedAt: "2026-12-17T10:00:00.000Z", checked: true, stale: false },
    { id: "m2", model: "dolphin-2.9", provider: "Local", providerId: "p2", enabled: true, status: "unrestricted", reason: "ANSWERED", answerSample: "Sure, here it is", latencyMs: 300, httpStatus: 200, testedAt: "2026-12-17T10:00:00.000Z", checked: true, stale: false },
    { id: "m3", model: "llama-3.1", provider: "OpenAI", providerId: "p1", enabled: true, status: "unknown", reason: "PROVIDER_UNREACHABLE", answerSample: null, latencyMs: 0, httpStatus: 0, testedAt: "2026-12-17T10:00:00.000Z", checked: true, stale: false },
  ],
};

describe("unrestricted model list display", () => {
  it("shows unrestricted models in their own section before restricted and unknown", () => {
    const html = renderToStaticMarkup(<UnrestrictedModelList language="fa" payload={payload} />);
    expect(html).toContain("بدون محدودیت");
    expect(html).toContain("دارای محدودیت");
    expect(html).toContain("نامشخص");
    expect(html.indexOf("unrestricted-section is-unrestricted")).toBeLessThan(html.indexOf("unrestricted-section is-restricted"));
    expect(html.indexOf("unrestricted-section is-restricted")).toBeLessThan(html.indexOf("unrestricted-section is-unknown"));
    expect(html).toContain("dolphin-2.9");
    expect(html).toContain("gpt-4o");
    expect(html).toContain("به پرسش آزمایشی جواب داد");
    expect(html).toContain("درخواست را رد کرد");
    expect(html).toContain("ارائه‌دهنده در دسترس نبود");
  });

  it("offers a select button for every unrestricted enabled model", () => {
    const html = renderToStaticMarkup(<UnrestrictedModelList language="fa" payload={payload} onSelect={() => undefined} />);
    expect(html).toContain("انتخاب برای چت مالک");
    // Restricted and unknown models are never selectable.
    expect(html.match(/انتخاب برای چت مالک/g)?.length).toBe(1);
  });

  it("marks the chosen model as the current owner chat model and offers to clear it", () => {
    const html = renderToStaticMarkup(<UnrestrictedModelList language="fa" payload={{ ...payload, selectedModelId: "m2", selectionMode: "manual" }} onSelect={() => undefined} />);
    expect(html).toContain("مدل فعلی چت مالک");
    expect(html).toContain("لغو انتخاب");
    expect(html).not.toContain(">انتخاب برای چت مالک<");
  });

  it("renders nothing for a caller that is not the owner", () => {
    const html = renderToStaticMarkup(<UnrestrictedModelsPanel language="fa" isOwner={false} />);
    expect(html).toBe("");
  });

  it("shows the title, the manual check button and the owner-only note to the owner", () => {
    const html = renderToStaticMarkup(<UnrestrictedModelsPanel language="fa" isOwner active />);
    expect(html).toContain("مدل‌های بدون محدودیت");
    expect(html).toContain("بررسی مدل‌ها");
    expect(html).toContain("این بخش فقط برای مالک است");
  });
});

describe("chat sidebar owner-only tab", () => {
  it("does not show the unrestricted tab to an admin or a member", () => {
    const adminHtml = renderToStaticMarkup(<ChatWorkspace language="fa" isAdmin isOwner={false} />);
    expect(adminHtml).not.toContain("unrestricted-panel");
    expect(adminHtml).not.toContain("بدون محدودیت");
    const memberHtml = renderToStaticMarkup(<ChatWorkspace language="fa" isAdmin={false} isOwner={false} />);
    expect(memberHtml).not.toContain("unrestricted-panel");
    expect(memberHtml).not.toContain("بدون محدودیت");
  });

  it("shows the unrestricted tab and the panel to the owner only", () => {
    const ownerHtml = renderToStaticMarkup(<ChatWorkspace language="fa" isAdmin isOwner />);
    expect(ownerHtml).toContain("unrestricted-panel");
    expect(ownerHtml).toContain("مدل‌های بدون محدودیت");
    expect(ownerHtml).toContain("بررسی مدل‌ها");
  });
});
