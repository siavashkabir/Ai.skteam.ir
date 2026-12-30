import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { TradeService } from "./service";
import type { TradeItemResult, TradeSourceHealth } from "./types";

const mocks = vi.hoisted(() => ({
  resolve: vi.fn(),
  call: vi.fn(),
}));

vi.mock("../social/modelTools", () => ({
  resolveAssistantModel: mocks.resolve,
  callAssistantModel: mocks.call,
}));

import {
  TradeAssistantError,
  isPriceQuestion,
  numbersMatchQuotes,
  quotesSummaryFa,
  relevantItems,
  runTradeAssistant,
} from "./assistant";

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
  });

  it("lets the model call get_trade_prices and answers with the real service number", async () => {
    mocks.call
      .mockResolvedValueOnce(callResult("", [{ id: "call-1", type: "function", function: { name: "get_trade_prices", arguments: '{"items":["usd_irt"]}' } }]))
      .mockResolvedValueOnce(callResult("دلار آمریکا الان ۲٬۹۰۷٬۰۰۰ ریال است (منبع TGJU)."));

    const result = await runTradeAssistant({ svc: fakeSvc, question: "دلار چنده؟", service: fakeService });
    expect(mocks.resolve).toHaveBeenCalledWith(fakeSvc, { requireTools: false });
    expect(mocks.call).toHaveBeenCalledTimes(2);
    const firstCall = mocks.call.mock.calls[0][0];
    expect(firstCall.tools.map((tool: { function: { name: string } }) => tool.function.name)).toEqual(["get_trade_prices"]);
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
  });
});
