import { TRADE_ITEMS, itemLabel, itemUnit, type TradeItemId, type TradeItemResult, type TradePricesResponse, type TradeUnit } from "./types";

export type PortfolioHolding = {
  id?: string;
  assetId: TradeItemId;
  quantity: number;
  avgBuyPrice: number;
  buyDate: string;
  createdAt?: string;
  updatedAt?: string;
};

export type PortfolioAlertLevel = "gain" | "loss" | "neutral" | "unknown";

export type PortfolioEvaluationItem = {
  id?: string;
  assetId: TradeItemId;
  labelFa: string;
  unit: TradeUnit;
  quantity: number;
  avgBuyPrice: number;
  buyDate: string;
  currentPrice: number | null;
  currentValue: number | null;
  costBasis: number;
  /** The price at which this holding has zero profit and zero loss. */
  breakEvenPrice: number;
  pnl: number | null;
  pnlPercent: number | null;
  priceSource: string | null;
  priceUpdatedAt: string | null;
  priceErrorFa: string | null;
  alertLevel: PortfolioAlertLevel;
  suggestionFa: string;
};

export type PortfolioUnitTotals = {
  costBasis: number;
  currentValue: number | null;
  pnl: number | null;
  pnlPercent: number | null;
};

export type PortfolioEvaluation = {
  holdings: PortfolioEvaluationItem[];
  summary: {
    holdingsCount: number;
    byUnit: Partial<Record<TradeUnit, PortfolioUnitTotals>>;
    alerts: string[];
    disclaimerFa: string;
  };
};

export const PORTFOLIO_RULES = {
  stopLossPercent: -10,
  mildLossPercent: -5,
  mildGainPercent: 5,
  takeProfitPercent: 15,
} as const;

export const PORTFOLIO_DISCLAIMER_FA = "این هشدارها خودکار و قاعده‌محور هستند و توصیهٔ سرمایه‌گذاری نیستند؛ تصمیم نهایی با خودت است.";

export const MAX_QUANTITY = 1e12;
export const MAX_PRICE = 1e15;

function percentFa(value: number): string {
  return Math.abs(value).toLocaleString("fa-IR", { maximumFractionDigits: 1 });
}

function adviceFor(item: { labelFa: string; currentPrice: number | null; pnlPercent: number | null; priceErrorFa: string | null }): { alertLevel: PortfolioAlertLevel; suggestionFa: string } {
  if (item.currentPrice === null || item.pnlPercent === null) {
    return {
      alertLevel: "unknown",
      suggestionFa: `قیمت لحظه‌ای ${item.labelFa} در دسترس نیست${item.priceErrorFa ? ` (${item.priceErrorFa})` : ""}؛ پیشنهاد خرید یا فروش داده نمی‌شود.`,
    };
  }
  const change = item.pnlPercent;
  if (change <= PORTFOLIO_RULES.stopLossPercent) {
    return {
      alertLevel: "loss",
      suggestionFa: `هشدار: قیمت حدود ${percentFa(change)}٪ زیر میانگین خرید است. برای کاهش ریسک حد ضرر بگذار یا بخشی از دارایی را بفروش.`,
    };
  }
  if (change >= PORTFOLIO_RULES.takeProfitPercent) {
    return {
      alertLevel: "gain",
      suggestionFa: `قیمت حدود ${percentFa(change)}٪ بالای میانگین خرید است؛ فروش پله‌ای برای ذخیرهٔ سود را بررسی کن.`,
    };
  }
  if (change >= PORTFOLIO_RULES.mildGainPercent) {
    return {
      alertLevel: "gain",
      suggestionFa: `در سود ${percentFa(change)}٪ است؛ می‌توانی بخشی را با سود بفروشی و بقیه را نگه داری.`,
    };
  }
  if (change <= PORTFOLIO_RULES.mildLossPercent) {
    return {
      alertLevel: "loss",
      suggestionFa: `کمی زیر قیمت خرید است (${percentFa(change)}٪)؛ صبر کن و بدون برنامه میانگین‌گیری نکن.`,
    };
  }
  return {
    alertLevel: "neutral",
    suggestionFa: `نزدیک قیمت سر به سر است (${percentFa(change)}٪)؛ فعلاً صبر کن و تغییر قیمت را ببین.`,
  };
}

/** Profit/loss, break-even price and rule-based suggestion for each holding. Pure and testable. */
export function evaluatePortfolio(holdings: PortfolioHolding[], prices: TradePricesResponse): PortfolioEvaluation {
  const priceByItem = new Map<string, TradeItemResult>();
  for (const item of prices.items) priceByItem.set(item.id, item);

  const evaluated: PortfolioEvaluationItem[] = holdings.map(holding => {
    const price = priceByItem.get(holding.assetId);
    const currentPrice = price && typeof price.value === "number" && price.value > 0 ? price.value : null;
    const costBasis = holding.quantity * holding.avgBuyPrice;
    const currentValue = currentPrice !== null ? holding.quantity * currentPrice : null;
    const pnl = currentValue !== null ? currentValue - costBasis : null;
    const pnlPercent = currentPrice !== null && holding.avgBuyPrice > 0
      ? ((currentPrice - holding.avgBuyPrice) / holding.avgBuyPrice) * 100
      : null;
    const priceErrorFa = currentPrice === null ? (price?.errorFa ?? "قیمت لحظه‌ای در دسترس نیست.") : null;
    const advice = adviceFor({ labelFa: itemLabel(holding.assetId), currentPrice, pnlPercent, priceErrorFa });
    return {
      id: holding.id,
      assetId: holding.assetId,
      labelFa: itemLabel(holding.assetId),
      unit: itemUnit(holding.assetId),
      quantity: holding.quantity,
      avgBuyPrice: holding.avgBuyPrice,
      buyDate: holding.buyDate,
      currentPrice,
      currentValue,
      costBasis,
      breakEvenPrice: holding.avgBuyPrice,
      pnl,
      pnlPercent,
      priceSource: currentPrice !== null ? price?.sourceLabel ?? null : null,
      priceUpdatedAt: currentPrice !== null ? price?.updatedAt ?? null : null,
      priceErrorFa,
      alertLevel: advice.alertLevel,
      suggestionFa: advice.suggestionFa,
    };
  });

  const byUnit: Partial<Record<TradeUnit, PortfolioUnitTotals>> = {};
  for (const item of evaluated) {
    const existing = byUnit[item.unit] ?? { costBasis: 0, currentValue: 0, pnl: null, pnlPercent: null };
    const currentValue = existing.currentValue === null || item.currentValue === null
      ? null
      : existing.currentValue + item.currentValue;
    byUnit[item.unit] = {
      costBasis: existing.costBasis + item.costBasis,
      currentValue,
      pnl: null,
      pnlPercent: null,
    };
  }
  for (const unit of Object.keys(byUnit) as TradeUnit[]) {
    const totals = byUnit[unit]!;
    if (totals.currentValue !== null) {
      totals.pnl = totals.currentValue - totals.costBasis;
      totals.pnlPercent = totals.costBasis > 0 ? (totals.pnl / totals.costBasis) * 100 : null;
    } else {
      totals.currentValue = null;
      totals.pnl = null;
      totals.pnlPercent = null;
    }
  }

  const alerts = evaluated
    .filter(item => item.alertLevel !== "neutral")
    .map(item => `${item.labelFa}: ${item.suggestionFa}`);

  return {
    holdings: evaluated,
    summary: {
      holdingsCount: evaluated.length,
      byUnit,
      alerts,
      disclaimerFa: PORTFOLIO_DISCLAIMER_FA,
    },
  };
}

export type HoldingInput = {
  assetId: TradeItemId;
  quantity: number;
  avgBuyPrice: number;
  buyDate: string;
};

export type HoldingInputResult =
  | { ok: true; value: HoldingInput }
  | { ok: false; errorFa: string };

function finiteNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value.replace(/,/g, "").trim());
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/** Validates one portfolio row from the API. `assetId` must be one of the known market items. */
export function validateHoldingInput(raw: unknown): HoldingInputResult {
  if (!raw || typeof raw !== "object") return { ok: false, errorFa: "اطلاعات دارایی نامعتبر است." };
  const body = raw as Record<string, unknown>;
  const assetId = typeof body.assetId === "string" ? body.assetId.trim() : "";
  if (!TRADE_ITEMS.some(item => item.id === assetId)) return { ok: false, errorFa: "دارایی انتخاب‌شده شناخته‌شده نیست." };
  const quantity = finiteNumber(body.quantity);
  if (quantity === null || quantity <= 0 || quantity > MAX_QUANTITY) {
    return { ok: false, errorFa: "مقدار دارایی باید عددی بزرگ‌تر از صفر باشد." };
  }
  const avgBuyPrice = finiteNumber(body.avgBuyPrice);
  if (avgBuyPrice === null || avgBuyPrice <= 0 || avgBuyPrice > MAX_PRICE) {
    return { ok: false, errorFa: "میانگین قیمت خرید باید عددی بزرگ‌تر از صفر باشد." };
  }
  let buyDate = typeof body.buyDate === "string" ? body.buyDate.trim() : "";
  if (!buyDate) buyDate = new Date().toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(buyDate)) return { ok: false, errorFa: "تاریخ خرید باید به شکل ۲۰۲۶-۱۲-۳۰ باشد." };
  const date = new Date(`${buyDate}T00:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== buyDate) {
    return { ok: false, errorFa: "تاریخ خرید معتبر نیست." };
  }
  const today = new Date().toISOString().slice(0, 10);
  if (buyDate > today) return { ok: false, errorFa: "تاریخ خرید نمی‌تواند بعد از امروز باشد." };
  return {
    ok: true,
    value: {
      assetId: assetId as TradeItemId,
      quantity: Number(quantity.toFixed(8)),
      avgBuyPrice: Number(avgBuyPrice.toFixed(8)),
      buyDate,
    },
  };
}

/** Numbers a truthful portfolio answer may contain. Used by the assistant's fake-number guard. */
export function portfolioNumbers(evaluation: PortfolioEvaluation | null): number[] {
  if (!evaluation) return [];
  const values: number[] = [];
  for (const item of evaluation.holdings) {
    for (const value of [item.quantity, item.avgBuyPrice, item.currentPrice, item.currentValue, item.costBasis, item.breakEvenPrice, item.pnl, item.pnlPercent]) {
      if (value !== null && Number.isFinite(value)) values.push(value);
    }
  }
  for (const totals of Object.values(evaluation.summary.byUnit)) {
    if (!totals) continue;
    for (const value of [totals.costBasis, totals.currentValue, totals.pnl, totals.pnlPercent]) {
      if (value !== null && Number.isFinite(value)) values.push(value);
    }
  }
  return values;
}

export function portfolioSummaryFa(evaluation: PortfolioEvaluation): string {
  if (evaluation.holdings.length === 0) return "پرتفوی شخصی تو هنوز خالی است. از بخش دستیار ترید دارایی‌ات را اضافه کن.";
  const lines = evaluation.holdings.map(item => {
    const unit = item.unit === "USD" ? "دلار" : "ریال";
    const qty = item.quantity.toLocaleString("fa-IR", { maximumFractionDigits: 8 });
    const avg = item.avgBuyPrice.toLocaleString("fa-IR", { maximumFractionDigits: 2 });
    if (item.currentValue === null || item.pnl === null || item.pnlPercent === null) {
      return `${item.labelFa}: ${qty} واحد با میانگین خرید ${avg} ${unit} — قیمت لحظه‌ای در دسترس نیست. ${item.suggestionFa}`;
    }
    const value = item.currentValue.toLocaleString("fa-IR", { maximumFractionDigits: 2 });
    const pnl = item.pnl.toLocaleString("fa-IR", { maximumFractionDigits: 2 });
    const pnlPercent = item.pnlPercent.toLocaleString("fa-IR", { maximumFractionDigits: 1 });
    return `${item.labelFa}: ${qty} واحد، میانگین خرید ${avg} ${unit}، ارزش فعلی ${value} ${unit}، سود/ضرر ${pnl} ${unit} (${pnlPercent}٪) — ${item.suggestionFa}`;
  });
  return `پرتفوی شخصی تو از قیمت‌های لحظه‌ای سرویس ترید:\n${lines.join("\n")}\n${PORTFOLIO_DISCLAIMER_FA}`;
}
