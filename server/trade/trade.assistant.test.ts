import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { TradeService } from "./service";
import type { TradeItemResult, TradeSourceHealth } from "./types";

const mocks = vi.hoisted(() => ({
  resolve: vi.fn(),
  call: vi.fn(),
}));
const storeMocks = vi.hoisted(() => ({ load: vi.fn() }));

vi.mock("../social/modelTools", () => ({
  resolveAssistantModel: mocks.resolve,
  callAssistantModel: mocks.call,
}));
vi.mock("./portfolioStore", () => ({ loadPortfolioEvaluation: storeMocks.load }));

import {
  TradeAssistantError,
  isPortfolioQuestion,
  isPriceQuestion,
  numbersMatchPortfolio,
  numbersMatchQuotes,
  quotesSummaryFa,
  relevantItems,
  runTradeAssistant,
} from "./assistant";
import { evaluatePortfolio } from "./portfolio";

const fakeSvc = {} as SupabaseClient;

const USD_QUOTE: TradeItemResult = {
  id: "usd_irt",
  labelFa: "دلار آمریکا",
  value: 2907000,
  unit: "IRR",
  changePercent: 1.2,
  updatedAt: "2026-12-29T08:30:00.000Z",
  source: "tgju",
  sourceLabel: "TGJU",
  errorFa: null,
};

const TGJU_HEALTH: TradeSourceHealth = {
  source: "tgju",
  labelFa: "TGJU",
  status: "ok",
  hasKey: false,
  needsKey: false,
  keyName: null,
  lastAnsweredAt: "2026-12-29T08:30:00.000Z",
  lastCheckedAt: "2026-12-29T08:30:00.000Z",
  errorFa: null,
};

const BTC_HEALTH: TradeSourceHealth = {
  source: "coingecko",
  labelFa: "CoinGecko",
  status: "quota",
  hasKey: false,
  needsKey: false,
  keyName: null,
  lastAnsweredAt: null,
  lastCheckedAt: "2026-12-29T08:30:00.000Z",
  errorFa: "سهمیهٔ این منبع تمام شده است.",
};

const PRICES = {
  fetchedAt: "2026-12-29T08:30:00.000Z",
  items: [USD_QUOTE],
  sources: [TGJU_HEALTH, BTC_HEALTH],
};

const pricesSpy = vi.fn(async () => PRICES);
const fakeService: TradeService = {
  cacheTtlMs: 30_000,
  source: vi.fn(),
  health: async () => ({ checkedAt: PRICES.fetchedAt, sources: PRICES.sources }),
  prices: pricesSpy,
};

const PORTFOLIO_EVALUATION = evaluatePortfolio([
  { id: "holding-1", assetId: "usd_irt", quantity: 10, avgBuyPrice: 2_500_000, buyDate: "2026-01-15" },
], PRICES);

const modelTarget = {
  providerId: "provider-1",
  provider: "openai",
  endpoint: "https://model.example/v1",
  model: "test-model",
};

function resolveOk() {
  mocks.resolve.mockResolvedValue({ ok: true, value: { target: modelTarget, model: "test-model", capabilities: null } });
}

function callResult(content: string, toolCalls: unknown[] = []) {
  return { ok: true, content, toolCalls, usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 }, keyId: "key-1" };
}

describe("trade assistant tool calling", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resolveOk();
    pricesSpy.mockResolvedValue(PRICES);
    storeMocks.load.mockResolvedValue({ ok: true, value: PORTFOLIO_EVALUATION });
  });

  it("lets the model call get_trade_prices and answers with the real service number", async () => {
    mocks.call
      .mockResolvedValueOnce(callResult("", [{ id: "call-1", type: "function", function: { name: "get_trade_prices", arguments: '{"items":["usd_irt"]}' } }]))
      .mockResolvedValueOnce(callResult("دلار آمریکا الان ۲٬۹۰۷٬۰۰۰ ریال است (منبع TGJU)."));

    const result = await runTradeAssistant({ svc: fakeSvc, question: "دلار چنده؟", service: fakeService });
    expect(mocks.resolve).toHaveBeenCalledWith(fakeSvc, { requireTools: false });
    expect(mocks.call).toHaveBeenCalledTimes(2);
    const firstCall = mocks.call.mock.calls[0][0];
    expect(firstCall.tools.map((tool: { function: { name: string } }) => tool.function.name)).toEqual(["get_trade_prices", "get_trade_portfolio"]);
    const secondCall = mocks.call.mock.calls[1][0];
    const toolMessage = secondCall.messages.find((message: { role: string }) => message.role === "tool");
    expect(toolMessage).toBeTruthy();
    expect(toolMessage.content).toContain("2907000");
    expect(toolMessage.tool_call_id).toBe("call-1");
    expect(result.answer).toContain("۲٬۹۰۷٬۰۰۰");
    expect(result.quotes.map(quote => quote.id)).toEqual(["usd_irt"]);
    expect(result.quotes[0].value).toBe(2907000);
    expect(result.toolCalls).toEqual(["get_trade_prices"]);
    expect(pricesSpy).toHaveBeenCalledTimes(1);
  });

  it("when the model rejects tools, the server runs the tool and feeds the real result to the model", async () => {
    mocks.call
      .mockResolvedValueOnce({ ok: false, error: { code: "MODEL_TOOLS_UNSUPPORTED", message: "not supported", status: 400 } })
      .mockResolvedValueOnce(callResult("دلار آمریکا ۲۹۰۷۰۰۰ ریال است."));

    const result = await runTradeAssistant({ svc: fakeSvc, question: "دلار چنده؟", service: fakeService });
    expect(pricesSpy).toHaveBeenCalledTimes(1);
    expect(mocks.call).toHaveBeenCalledTimes(2);
    const bridgeCall = mocks.call.mock.calls[1][0];
    expect(bridgeCall.tools).toEqual([]);
    expect(bridgeCall.messages[0].role).toBe("system");
    expect(bridgeCall.messages[0].content).toContain("2907000");
    expect(bridgeCall.messages[0].content).toContain("get_trade_prices");
    expect(result.answer).toContain("۲۹۰۷۰۰۰");
    expect(result.quotes[0].value).toBe(2907000);
    expect(result.toolCalls).toEqual(["get_trade_prices"]);
  });

  it("rejects a price answer made from model memory and replaces it with tool-backed data", async () => {
    mocks.call
      .mockResolvedValueOnce(callResult("دلار ۵۰۰۰۰ ریال است."))
      .mockResolvedValueOnce(callResult("دلار آمریکا ۲٬۹۰۷٬۰۰۰ ریال است."));

    const result = await runTradeAssistant({ svc: fakeSvc, question: "دلار چنده؟", service: fakeService });
    expect(pricesSpy).toHaveBeenCalledTimes(1);
    expect(mocks.call).toHaveBeenCalledTimes(2);
    const bridgeCall = mocks.call.mock.calls[1][0];
    expect(bridgeCall.messages[0].content).toContain("2907000");
    expect(result.answer).toContain("۲٬۹۰۷٬۰۰۰");
    expect(result.answer).not.toContain("۵۰۰۰۰");
    expect(result.answer).not.toContain("50,000");
    expect(result.toolCalls).toEqual(["get_trade_prices"]);
  });

  it("replaces an answer that invents a number after the real tool call", async () => {
    mocks.call
      .mockResolvedValueOnce(callResult("", [{ id: "call-1", type: "function", function: { name: "get_trade_prices", arguments: "{}" } }]))
      .mockResolvedValueOnce(callResult("دلار ۱۲۳۴۵۶۷۸ ریال است."));

    const result = await runTradeAssistant({ svc: fakeSvc, question: "دلار چنده؟", service: fakeService });
    expect(result.answer).toContain("۲٬۹۰۷٬۰۰۰");
    expect(result.answer).not.toContain("۱۲۳۴۵۶۷۸");
    expect(result.answer).not.toContain("12345678");
    expect(result.answer).toContain("TGJU");
  });

  it("does not call the price service for a non-price greeting", async () => {
    mocks.call.mockResolvedValueOnce(callResult("سلام! چطور کمک کنم؟"));
    const result = await runTradeAssistant({ svc: fakeSvc, question: "سلام", service: fakeService });
    expect(result.answer).toBe("سلام! چطور کمک کنم؟");
    expect(pricesSpy).not.toHaveBeenCalled();
    expect(result.toolCalls).toEqual([]);
  });

  it("lets the model call get_trade_portfolio and gives a personal answer for that user's own holdings", async () => {
    mocks.call
      .mockResolvedValueOnce(callResult("", [{ id: "call-p", type: "function", function: { name: "get_trade_portfolio", arguments: "{}" } }]))
      .mockResolvedValueOnce(callResult("ارزش فعلی دارایی دلاری تو ۲۹٬۰۷۰٬۰۰۰ ریال و سودت ۴٬۰۷۰٬۰۰۰ ریال است؛ فروش پله‌ای را بررسی کن."));
    const result = await runTradeAssistant({ svc: fakeSvc, question: "پرتفوی من چقدر سود کرده؟", service: fakeService, userId: "user-1" });
    expect(storeMocks.load).toHaveBeenCalledWith(fakeSvc, "user-1", PRICES);
    expect(mocks.call).toHaveBeenCalledTimes(2);
    const toolMessage = mocks.call.mock.calls[1][0].messages.find((message: { role: string }) => message.role === "tool");
    expect(toolMessage.name).toBe("get_trade_portfolio");
    expect(toolMessage.content).toContain("2500000");
    expect(toolMessage.content).toContain("2907000");
    expect(toolMessage.content).toContain("breakEvenPrice");
    expect(toolMessage.content).toContain("suggestionFa");
    expect(result.answer).toContain("۲۹٬۰۷۰٬۰۰۰");
    expect(result.answer).toContain("۴٬۰۷۰٬۰۰۰");
    expect(result.toolCalls).toContain("get_trade_portfolio");
    expect(result.toolCalls).not.toContain("get_trade_prices");
  });

  it("judges a portfolio question from a real tool result even when the model ignores the tool", async () => {
    mocks.call
      .mockResolvedValueOnce(callResult("سود تو ۹۹۹٬۹۹۹٬۹۹۹ ریال است."))
      .mockResolvedValueOnce(callResult("سود تو ۱۲۳٬۴۵۶٬۷۸۹ ریال است."));
    const result = await runTradeAssistant({ svc: fakeSvc, question: "سود پرتفوی من چقدر است؟", service: fakeService, userId: "user-1" });
    expect(storeMocks.load).toHaveBeenCalledTimes(1);
    expect(mocks.call).toHaveBeenCalledTimes(2);
    const bridgeCall = mocks.call.mock.calls[1][0];
    expect(bridgeCall.tools).toEqual([]);
    expect(bridgeCall.messages[0].content).toContain("get_trade_portfolio");
    expect(bridgeCall.messages[0].content).toContain("2907000");
    expect(result.answer).toContain("پرتفوی شخصی تو");
    expect(result.answer).toContain("دلار آمریکا");
    expect(result.answer).not.toContain("۹۹۹٬۹۹۹٬۹۹۹");
    expect(result.answer).not.toContain("۱۲۳٬۴۵۶٬۷۸۹");
    expect(result.toolCalls).toContain("get_trade_portfolio");
  });

  it("refuses to invent portfolio data when there is no signed-in user or the portfolio cannot be read", async () => {
    mocks.call.mockResolvedValueOnce(callResult("")).mockResolvedValueOnce(callResult(""));
    const result = await runTradeAssistant({ svc: fakeSvc, question: "پرتفوی من چقدر سود کرده؟", service: fakeService });
    expect(storeMocks.load).not.toHaveBeenCalled();
    expect(result.answer).toContain("وارد حساب");
    expect(result.answer).toContain("خوانده نشد");

    storeMocks.load.mockResolvedValueOnce({ ok: false, code: "PORTFOLIO_TABLE_MISSING", errorFa: "جدول پرتفوی در دیتابیس ساخته نشده است." });
    mocks.call.mockResolvedValueOnce(callResult("")).mockResolvedValueOnce(callResult(""));
    const failed = await runTradeAssistant({ svc: fakeSvc, question: "پرتفوی من چقدر سود کرده؟", service: fakeService, userId: "user-1" });
    expect(failed.answer).toContain("جدول پرتفوی");
    expect(failed.answer).toContain("خوانده نشد");
  });

  it("returns a clear error when no chat model is configured", async () => {
    mocks.resolve.mockResolvedValueOnce({ ok: false, error: { code: "AI_NOT_CONFIGURED", message: "مدل تنظیم نشده", status: 503 } });
    const error = await runTradeAssistant({ svc: fakeSvc, question: "دلار چنده؟", service: fakeService }).catch(cause => cause);
    expect(error).toBeInstanceOf(TradeAssistantError);
    expect(error).toMatchObject({ code: "AI_NOT_CONFIGURED", status: 503 });
  });

  it("pure helpers keep price intent, item selection and numeric checks correct", () => {
    expect(isPriceQuestion("دلار چنده؟")).toBe(true);
    expect(isPriceQuestion("سلام")).toBe(false);
    expect(relevantItems("دلار چنده؟")).toEqual(["usd_irt"]);
    expect(relevantItems("طلای ۱۸ عیار")).toContain("gold18_irt");
    expect(relevantItems("بیت‌کوین و اتریوم")).toEqual(["btc_usd", "eth_usd"]);
    expect(numbersMatchQuotes("دلار ۲٬۹۰۷٬۰۰۰ ریال است", [USD_QUOTE])).toBe(true);
    expect(numbersMatchQuotes("دلار ۵۰۰۰۰ ریال است", [USD_QUOTE])).toBe(false);
    expect(quotesSummaryFa([USD_QUOTE])).toContain("۲٬۹۰۷٬۰۰۰");
    expect(quotesSummaryFa([{ ...USD_QUOTE, value: null, source: null, sourceLabel: null, errorFa: "کلید ندارد" }])).toContain("کلید ندارد");
    expect(isPortfolioQuestion("پرتفوی من چقدر سود کرده؟")).toBe(true);
    expect(isPortfolioQuestion("طلای من را بفروشم؟")).toBe(true);
    expect(isPortfolioQuestion("دلار چنده؟")).toBe(false);
    expect(numbersMatchPortfolio("ارزش فعلی ۲۹٬۰۷۰٬۰۰۰ و سود ۴٬۰۷۰٬۰۰۰ ریال", PORTFOLIO_EVALUATION)).toBe(true);
    expect(numbersMatchPortfolio("ارزش فعلی ۵٬۵۵۵٬۵۵۵ ریال", PORTFOLIO_EVALUATION)).toBe(false);
  });
});
