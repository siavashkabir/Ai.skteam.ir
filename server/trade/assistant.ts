import type { SupabaseClient } from "@supabase/supabase-js";
import { callAssistantModel, resolveAssistantModel, type ToolCall, type ToolDefinition, type WireMessage } from "../social/modelTools";
import type { TradeService } from "./service";
import { TRADE_ITEMS, type TradeItemId, type TradeItemResult, type TradePricesResponse, type TradeSourceHealth } from "./types";
import { portfolioNumbers, portfolioSummaryFa, type PortfolioEvaluation } from "./portfolio";
import { loadPortfolioEvaluation } from "./portfolioStore";

export const TRADE_SYSTEM_PROMPT = [
  "تو «دستیار ترید» پنل SK Team هستی. کوتاه، دقیق و فارسی جواب بده.",
  "برای هر قیمت، عدد را فقط از ابزار get_trade_prices بگیر. هیچ عددی از حافظه یا حدس نگو.",
  "اگر ابزار برای موردی خطا یا کلید نداشت، همان را روشن بگو و عدد نساز.",
  "برای دارایی‌ها، سود، ضرر، قیمت سر به سر و پیشنهاد خرید یا فروش کاربر فقط از ابزار get_trade_portfolio استفاده کن و جواب را شخصی و بر اساس همان پرتفوی بده.",
  "اگر پرسش به قیمت یا پرتفوی ربط ندارد، بگو در این بخش فقط دربارهٔ بازار و پرتفوی تو جواب می‌دهی.",
].join("\n");

export const TRADE_TOOLS: ToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "get_trade_prices",
      description: "خواندن قیمت لحظه‌ای دلار، طلا، سکه و ارز دیجیتال از سرویس ترید پنل",
      parameters: {
        type: "object",
        properties: {
          items: {
            type: "array",
            items: { type: "string", enum: TRADE_ITEMS.map(item => item.id) },
            description: "اختیاری؛ فهرست موردها مثل usd_irt، gold18_irt، coin_emami_irt، btc_usd",
          },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_trade_portfolio",
      description: "خواندن پرتفوی شخصی همان کاربر که وارد شده است: مقدار دارایی، میانگین قیمت خرید، تاریخ خرید، سود/ضرر، قیمت سر به سر و پیشنهاد بر اساس قیمت لحظه‌ای",
      parameters: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
    },
  },
];

export class TradeAssistantError extends Error {
  constructor(public status: number, public code: string, message?: string) {
    super(message || code);
  }
}

export type TradeAnswer = {
  answer: string;
  quotes: TradeItemResult[];
  sources: TradeSourceHealth[];
  toolCalls: string[];
  model: string | null;
};

function parseArgs(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw || "{}");
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function normalizeDigits(text: string): string {
  return text
    .replace(/[۰-۹]/g, digit => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, digit => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/[,٬]/g, "");
}

/** A price question needs a real tool result; a greeting does not. */
export function isPriceQuestion(question: string): boolean {
  return /(دلار|یورو|طلا|سکه|بیت\s*کوین|بیتکوین|اتریوم|دوج|ارز\s*دیجیتال|کریپتو|تتر|انس|قیمت|نرخ|چنده|چند\s*است|گرم|مثقال|usd|btc|eth|doge|gold|coin)/i.test(question);
}

function wantsQuote(question: string): boolean {
  return isPriceQuestion(question) || /[0-9۰-۹٠-٩]/.test(question);
}

/** A question about the member's own holdings, profit/loss or buy/sell advice. */
export function isPortfolioQuestion(question: string): boolean {
  return /(پرتفوی|پورتفو|سبد\s*(دارایی|سهام|ارز)|دارایی|سود|ضرر|سر\s*به\s*سر|سربه\s*سر|میانگین\s*خرید|بفروشم|بخرم|نگه\s*دارم|خریدم|فروختم|موجودی)/i.test(question);
}

/** Which items the question is about; an empty list means show every quote. */
export function relevantItems(question: string): TradeItemId[] {
  const text = question.toLowerCase();
  const items = new Set<TradeItemId>();
  if (/دلار|usd|dollar/.test(text)) items.add("usd_irt");
  if (/یورو|eur/.test(text)) items.add("eur_irt");
  if (/طلا|gold/.test(text)) {
    items.add("gold18_irt");
    items.add("gold_ounce_usd");
    if (/۲۴|24/.test(text)) items.add("gold24_irt");
  }
  if (/سکه|sekke|coin_emami|emami/.test(text)) items.add("coin_emami_irt");
  if (/بیت|btc|bitcoin/.test(text)) items.add("btc_usd");
  if (/اتریوم|eth|ethereum/.test(text)) items.add("eth_usd");
  if (/دوج|doge|dogecoin/.test(text)) items.add("doge_usd");
  if (/ارز\s*دیجیتال|کریپتو|crypto|رمزارز/.test(text)) {
    items.add("btc_usd");
    items.add("eth_usd");
    items.add("doge_usd");
  }
  if (/انس|ounce/.test(text)) items.add("gold_ounce_usd");
  return [...items];
}

export function toolOutputOf(prices: TradePricesResponse, question: string): Record<string, unknown> {
  const wanted = relevantItems(question);
  const items = wanted.length > 0 ? prices.items.filter(item => wanted.includes(item.id)) : prices.items;
  return {
    fetchedAt: prices.fetchedAt,
    items,
    sources: prices.sources.map(source => ({
      id: source.source,
      label: source.labelFa,
      status: source.status,
      lastAnsweredAt: source.lastAnsweredAt,
      errorFa: source.errorFa,
    })),
  };
}

/** A truthful fallback answer built only from service data, used when a model adds numbers not in the result. */
export function quotesSummaryFa(quotes: TradeItemResult[]): string {
  if (quotes.length === 0) return "قیمتی از سرویس ترید در دسترس نیست.";
  const lines = quotes.map(item => {
    if (item.value === null || !item.sourceLabel) return `${item.labelFa}: ${item.errorFa ?? "در دسترس نیست."}`;
    const unit = item.unit === "USD" ? "دلار" : "ریال";
    const formatted = item.unit === "USD"
      ? item.value.toLocaleString("fa-IR", { maximumFractionDigits: item.value < 1 ? 6 : 2 })
      : Math.round(item.value).toLocaleString("fa-IR");
    const updated = item.updatedAt ? `، به‌روزرسانی ${new Date(item.updatedAt).toLocaleTimeString("fa-IR", { timeZone: "Asia/Tehran", hour: "2-digit", minute: "2-digit" })}` : "";
    return `${item.labelFa}: ${formatted} ${unit} — منبع ${item.sourceLabel}${updated}`;
  });
  return `قیمت‌های لحظه‌ای از سرویس ترید:\n${lines.join("\n")}`;
}

/** Tool result the model reads for the member's own portfolio. */
export function portfolioToolOutput(evaluation: PortfolioEvaluation): Record<string, unknown> {
  return {
    holdings: evaluation.holdings,
    summary: evaluation.summary,
  };
}

/** Rejects an answer with a portfolio number that is not in the real evaluation or quotes. */
export function numbersMatchPortfolio(answer: string, evaluation: PortfolioEvaluation, quotes: TradeItemResult[] = []): boolean {
  const allowed = new Set<string>();
  const add = (value: number | null | undefined) => {
    if (value === null || value === undefined || !Number.isFinite(value)) return;
    for (const candidate of [String(Math.round(value)), String(Math.abs(value)), value.toFixed(2).replace(/\.0+$/, ""), value.toFixed(1), String(Math.round(Math.abs(value)))]) {
      allowed.add(candidate);
    }
  };
  for (const value of portfolioNumbers(evaluation)) add(value);
  for (const quote of quotes) { add(quote.value); add(quote.changePercent); }
  for (const item of evaluation.holdings) {
    if (item.buyDate) for (const part of item.buyDate.split("-")) add(Number(part));
  }
  for (const token of normalizeDigits(answer).match(/\d+(?:\.\d+)?/g) ?? []) {
    if (token.length < 3) continue;
    const plain = token.replace(/\.0+$/, "");
    if (allowed.has(plain) || allowed.has(String(Math.round(Number(plain))))) continue;
    return false;
  }
  return true;
}

/** Rejects an answer that carries a number not present in the real quote result. */
export function numbersMatchQuotes(answer: string, quotes: TradeItemResult[]): boolean {
  const allowed = new Set<string>();
  const addNumber = (value: number | null) => {
    if (value === null || !Number.isFinite(value)) return;
    allowed.add(String(Math.round(value)));
    allowed.add(String(Math.abs(value)));
    allowed.add(value.toFixed(2).replace(/\.0+$/, ""));
    allowed.add(value.toFixed(1));
  };
  for (const item of quotes) {
    addNumber(item.value);
    addNumber(item.changePercent);
    if (item.updatedAt) {
      const date = new Date(item.updatedAt);
      allowed.add(String(date.getUTCHours()));
      allowed.add(String(date.getUTCMinutes()));
      allowed.add(String(date.getUTCFullYear()));
    }
  }
  const normalized = normalizeDigits(answer);
  const tokens = normalized.match(/\d+(?:\.\d+)?/g) ?? [];
  for (const token of tokens) {
    if (token.length < 3) continue; // 18, 24, 2: small numbers are labels or decimals
    const plain = token.replace(/\.0+$/, "");
    const rounded = String(Math.round(Number(plain)));
    if (allowed.has(plain) || allowed.has(rounded)) continue;
    return false;
  }
  return true;
}

function parseItems(value: unknown): TradeItemId[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is TradeItemId => typeof item === "string" && TRADE_ITEMS.some(row => row.id === item));
}

/**
 * The model receives real prices only through the `get_trade_prices` tool. When the configured
 * model cannot call tools, the server runs the same tool and gives its result to the model as
 * tool data; neither path lets the model answer a price from memory.
 */
export async function runTradeAssistant(input: {
  svc: SupabaseClient;
  question: string;
  service: TradeService;
  userId?: string;
  maxIterations?: number;
}): Promise<TradeAnswer> {
  const question = input.question.trim();
  if (!question) throw new TradeAssistantError(400, "EMPTY_QUESTION", "سؤال خالی است.");
  if (question.length > 500) throw new TradeAssistantError(400, "QUESTION_TOO_LONG", "سؤال طولانی است؛ کوتاه‌تر بنویس.");

  const model = await resolveAssistantModel(input.svc, { requireTools: false });
  if (!model.ok) throw new TradeAssistantError(model.error.status, model.error.code, model.error.message);

  const wire: WireMessage[] = [
    { role: "system", content: TRADE_SYSTEM_PROMPT },
    { role: "user", content: question },
  ];
  const usedTools: string[] = [];
  const quoteMap = new Map<string, TradeItemResult>();
  let prices: TradePricesResponse | null = null;
  let portfolio: PortfolioEvaluation | null = null;
  let portfolioErrorFa: string | null = null;
  let answer = "";
  let toolPathFailed = false;

  const loadPortfolio = async (): Promise<Record<string, unknown>> => {
    prices = await input.service.prices();
    if (!input.userId) {
      portfolioErrorFa = "برای خواندن پرتفوی باید وارد حساب شوی.";
      return { errorFa: portfolioErrorFa };
    }
    const loaded = await loadPortfolioEvaluation(input.svc, input.userId, prices);
    if (!loaded.ok) {
      portfolioErrorFa = loaded.errorFa;
      return { errorFa: loaded.errorFa };
    }
    portfolio = loaded.value;
    return portfolioToolOutput(loaded.value);
  };

  const runTool = async (call: ToolCall): Promise<Record<string, unknown>> => {
    if (call.function.name === "get_trade_portfolio") return loadPortfolio();
    if (call.function.name !== "get_trade_prices") return { error: "ابزار ناشناخته است." };
    const args = parseArgs(call.function.arguments);
    const wanted = parseItems(args.items);
    prices = await input.service.prices();
    const list = wanted.length > 0 ? prices.items.filter(item => wanted.includes(item.id)) : prices.items;
    for (const item of list) quoteMap.set(item.id, item);
    return {
      fetchedAt: prices.fetchedAt,
      items: list,
      sources: prices.sources.map(source => ({
        id: source.source,
        label: source.labelFa,
        status: source.status,
        lastAnsweredAt: source.lastAnsweredAt,
        errorFa: source.errorFa,
      })),
    };
  };

  const maxIterations = Math.min(Math.max(input.maxIterations ?? 4, 1), 6);
  for (let step = 0; step < maxIterations; step += 1) {
    let response: Awaited<ReturnType<typeof callAssistantModel>>;
    try {
      response = await callAssistantModel({
        svc: input.svc,
        target: model.value.target,
        messages: wire,
        tools: TRADE_TOOLS,
      });
    } catch (error) {
      throw new TradeAssistantError(502, "MODEL_CALL_FAILED", error instanceof Error ? error.message : "فراخوانی مدل انجام نشد.");
    }
    if (!response.ok) {
      if (response.error.code === "MODEL_TOOLS_UNSUPPORTED") {
        toolPathFailed = true;
        break;
      }
      throw new TradeAssistantError(response.error.status, response.error.code, response.error.message);
    }
    if (response.toolCalls.length === 0) {
      answer = response.content.trim();
      break;
    }
    wire.push({ role: "assistant", content: response.content || "", tool_calls: response.toolCalls });
    for (const call of response.toolCalls) {
      usedTools.push(call.function.name);
      let output: Record<string, unknown>;
      try {
        output = await runTool(call);
      } catch {
        output = { error: "خواندن قیمت از سرویس ترید انجام نشد." };
      }
      wire.push({ role: "tool", tool_call_id: call.id, name: call.function.name, content: JSON.stringify(output).slice(0, 20_000) });
    }
  }

  // A price or portfolio question answered without a tool result is never trusted (model memory).
  const portfolioQuestion = isPortfolioQuestion(question);
  const mustUsePrices = wantsQuote(question) && !usedTools.includes("get_trade_prices") && isPriceQuestion(question);
  const mustUsePortfolio = portfolioQuestion && !usedTools.includes("get_trade_portfolio");
  if (toolPathFailed || mustUsePrices || mustUsePortfolio) {
    const toolData: Record<string, unknown> = {};
    if (toolPathFailed || mustUsePrices || (isPriceQuestion(question) && !usedTools.includes("get_trade_prices"))) {
      prices = await input.service.prices();
      const output = toolOutputOf(prices, question);
      const items = (output.items as TradeItemResult[] | undefined) ?? [];
      for (const item of items) quoteMap.set(item.id, item);
      if (!usedTools.includes("get_trade_prices")) usedTools.push("get_trade_prices");
      toolData.prices = output;
    }
    if (portfolioQuestion || usedTools.includes("get_trade_portfolio")) {
      toolData.portfolio = await loadPortfolio();
      if (!usedTools.includes("get_trade_portfolio")) usedTools.push("get_trade_portfolio");
    }
    const fallbackWire: WireMessage[] = [
      {
        role: "system",
        content: `${TRADE_SYSTEM_PROMPT}\n\nنتیجهٔ ابزارها (فقط از همین اعداد و همین پرتفوی استفاده کن؛ هیچ عددی اضافه نکن):\n${JSON.stringify(toolData).slice(0, 20_000)}`,
      },
      { role: "user", content: question },
    ];
    const bridged = await callAssistantModel({
      svc: input.svc,
      target: model.value.target,
      messages: fallbackWire,
      tools: [],
    });
    if (!bridged.ok) throw new TradeAssistantError(bridged.error.status, bridged.error.code, bridged.error.message);
    answer = bridged.content.trim();
  }

  const quotes = [...quoteMap.values()];
  if (portfolioQuestion) {
    if (!portfolio) {
      const errorAnswer = `پرتفوی تو خوانده نشد: ${portfolioErrorFa ?? "دوباره تلاش کن."}`;
      if (!answer || /[0-9۰-۹٠-٩]/.test(answer)) answer = errorAnswer;
    } else if (!answer || !numbersMatchPortfolio(answer, portfolio, quotes)) {
      answer = portfolioSummaryFa(portfolio);
    }
  } else if (isPriceQuestion(question)) {
    if (quotes.length === 0) {
      if (answer && /[0-9۰-۹٠-٩]/.test(answer)) answer = "قیمت لحظه‌ای در دسترس نیست؛ عددی از حافظه نمی‌گویم. دوباره تلاش کن.";
      else answer = answer || "قیمت لحظه‌ای در دسترس نیست.";
    } else if (!answer || !numbersMatchQuotes(answer, quotes)) {
      answer = quotesSummaryFa(quotes);
    }
  }
  if (!answer) answer = portfolio ? portfolioSummaryFa(portfolio) : quotes.length > 0 ? quotesSummaryFa(quotes) : "پاسخی آماده نشد؛ دوباره تلاش کن.";

  const sources = prices?.sources ?? (await input.service.health()).sources;
  return {
    answer,
    quotes,
    sources,
    toolCalls: usedTools,
    model: model.value.model,
  };
}
