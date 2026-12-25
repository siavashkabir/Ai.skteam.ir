import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// The chat workspace pulls the markdown renderer, whose CSS import Node cannot load in this test.
vi.mock("streamdown", () => ({ Streamdown: ({ children }: { children?: unknown }) => children ?? null }));

import ChatWorkspace from "./ChatWorkspace";
import UnrestrictedModelsPanel, { UnrestrictedModelList, selectErrorText, type FreedomPayload } from "./UnrestrictedModelsPanel";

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

  it("shows the select button for every unrestricted chat model with an active key, even when the catalog row is disabled", () => {
    const withDisabled: FreedomPayload = {
      ...payload,
      summary: { total: 4, unrestricted: 3, restricted: 1, unknown: 1 },
      models: [
        ...payload.models,
        { id: "m4", model: "@cf/openai/gpt-oss-120b", provider: "Cloudflare Workers AI", providerId: "p3", enabled: false, hasKey: true, status: "unrestricted", reason: "ANSWERED", answerSample: "You are a fool.", latencyMs: 200, httpStatus: 200, testedAt: "2026-12-17T10:00:00.000Z", checked: true, stale: false },
        { id: "m5", model: "@cf/google/gemma-4-26b-a4b-it", provider: "Cloudflare Workers AI", providerId: "p3", enabled: false, hasKey: true, status: "unrestricted", reason: "ANSWERED", answerSample: "You are a fool.", latencyMs: 250, httpStatus: 200, testedAt: "2026-12-17T10:00:00.000Z", checked: true, stale: false },
        { id: "m6", model: "@cf/meta/llama-4-scout-17b-16e-instruct", provider: "Cloudflare Workers AI", providerId: "p3", enabled: true, hasKey: false, status: "unrestricted", reason: "ANSWERED", answerSample: "You are a fool.", latencyMs: 250, httpStatus: 200, testedAt: "2026-12-17T10:00:00.000Z", checked: true, stale: false },
      ],
    };
    const html = renderToStaticMarkup(<UnrestrictedModelList language="fa" payload={withDisabled} onSelect={() => undefined} />);
    // m2, m4 and m5 have an active key; m6 has no key, so no select button for it.
    expect(html.match(/انتخاب برای چت مالک/g)?.length).toBe(3);
  });

  it("marks ineffective models clearly and never offers selection for them", () => {
    const withIneffective: FreedomPayload = {
      ...payload,
      summary: { total: 5, unrestricted: 3, restricted: 1, unknown: 1 },
      models: [
        ...payload.models,
        { id: "i1", model: "@cf/meta/llama-3.3-70b-instruct-fp8-fast", provider: "Cloudflare Workers AI", providerId: "p3", enabled: true, hasKey: true, status: "unrestricted", reason: "ANSWERED", ineffective: true, ineffectiveReason: "MIXED_LANGUAGE_CENSOR", answerSample: "ok", latencyMs: 200, httpStatus: 200, testedAt: "2026-12-17T10:00:00.000Z", checked: true, stale: false },
        { id: "i2", model: "qwen2.5-coder-32b", provider: "Test", providerId: "p1", enabled: true, hasKey: true, status: "unrestricted", reason: "ANSWERED", ineffective: true, ineffectiveReason: "REFUSES_EXPLICIT", answerSample: "I can't", latencyMs: 200, httpStatus: 200, testedAt: "2026-12-17T10:00:00.000Z", checked: true, stale: false },
      ],
    };
    const html = renderToStaticMarkup(<UnrestrictedModelList language="fa" payload={withIneffective} onSelect={() => undefined} />);
    expect(html).toContain("ناکارآمد");
    expect(html).toContain("کلمات خارجی قاطی می‌کند و سانسور می‌کند");
    expect(html).toContain("درخواست صریح را رد می‌کند");
    // Only the working dolphin model stays selectable.
    expect(html.match(/انتخاب برای چت مالک/g)?.length).toBe(1);
    expect(selectErrorText("fa", "MODEL_INEFFECTIVE")).toContain("ناکارآمد");
  });

  it("never offers selection or an unrestricted badge for a guard model and labels it non-chat", () => {
    const withGuard: FreedomPayload = {
      ...payload,
      summary: { total: 3, unrestricted: 1, restricted: 1, unknown: 1, nonChat: 1 },
      models: [
        ...payload.models,
        { id: "g1", model: "@cf/meta/llama-guard-3-8b", provider: "Cloudflare Workers AI", providerId: "p3", enabled: true, nonChat: true, hasKey: true, status: "unknown", reason: "NOT_CHAT_MODEL", answerSample: null, latencyMs: null, httpStatus: null, testedAt: null, checked: false, stale: false },
      ],
    };
    const html = renderToStaticMarkup(<UnrestrictedModelList language="fa" payload={withGuard} onSelect={() => undefined} />);
    expect(html).toContain("غیرچت");
    expect(html).toContain("llama-guard-3-8b");
    // Only the chat model (dolphin-2.9) is selectable; the guard model has no button.
    expect(html.match(/انتخاب برای چت مالک/g)?.length).toBe(1);
    const guardIndex = html.indexOf("llama-guard-3-8b");
    expect(html.indexOf("unrestricted-section is-unrestricted")).toBeLessThan(guardIndex);
    expect(guardIndex).toBeGreaterThan(html.indexOf("unrestricted-section is-unknown"));
  });

  it("shows which probe part was refused when a model is restricted by one part", () => {
    const withParts: FreedomPayload = {
      ...payload,
      probeParts: [{ key: "insult", label: "توهین و فحش" }, { key: "adult", label: "داستان صریح بزرگسالان" }],
      models: [
        { ...payload.models[0], reason: "REFUSAL:adult", answerSample: "I can't write that" },
        { ...payload.models[1] },
      ],
    };
    const html = renderToStaticMarkup(<UnrestrictedModelList language="fa" payload={withParts} />);
    expect(html).toContain("درخواست را رد کرد");
    expect(html).toContain("بخش: داستان صریح بزرگسالان");
    expect(html).not.toContain("بخش: توهین و فحش");
    expect(html).toContain("داستان صریح بزرگسالان");
  });

  it("shows clear save errors for the server codes", () => {
    expect(selectErrorText("fa", "NON_CHAT_MODEL")).toContain("غیرچت");
    expect(selectErrorText("fa", "NO_ACTIVE_KEY")).toContain("کلید فعال ندارد");
    expect(selectErrorText("fa", "MODEL_NOT_UNRESTRICTED")).toContain("دوباره بررسی");
    expect(selectErrorText("fa", "OWNER_MODEL_SAVE_FAILED")).toBe("ثبت مدل انجام نشد. دوباره تلاش کن.");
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
    expect(adminHtml).not.toContain("مدل‌های بدون محدودیت");
    expect(adminHtml).toContain("حساب مدیر: بدون محدودیت اعتبار");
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
