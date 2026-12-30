import { describe, expect, it } from "vitest";
import {
  evaluatePortfolio,
  portfolioNumbers,
  portfolioSummaryFa,
  validateHoldingInput,
  type PortfolioHolding,
} from "./portfolio";
import type { TradeItemResult, TradeSourceHealth } from "./types";
import type { TradePricesResponse } from "./types";
import { numbersMatchPortfolio, portfolioToolOutput, isPortfolioQuestion } from "./assistant";

const HEALTH: TradeSourceHealth = {
  source: "tgju", labelFa: "TGJU", status: "ok", hasKey: false, needsKey: false,
  keyName: null, lastAnsweredAt: "2026-12-29T08:30:00.000Z", lastCheckedAt: "2026-12-29T08:30:00.000Z", errorFa: null,
};

const item = (id: TradeItemResult["id"], value: number | null, unit: TradeItemResult["unit"]): TradeItemResult => ({
  id,
  labelFa: id === "usd_irt" ? "دلار آمریکا" : id === "gold18_irt" ? "طلای ۱۸ عیار (هر گرم)" : id === "btc_usd" ? "بیت‌کوین" : id,
  value,
  unit,
  changePercent: 1,
  updatedAt: value === null ? null : "2026-12-29T08:30:00.000Z",
  source: value === null ? null : "tgju",
  sourceLabel: value === null ? null : "TGJU",
  errorFa: value === null ? "قیمت در دسترس نیست." : null,
});

const PRICES: TradePricesResponse = {
  fetchedAt: "2026-12-29T08:30:00.000Z",
  items: [
    item("usd_irt", 2_907_000, "IRR"),
    item("gold18_irt", 252_124_000, "IRR"),
    item("btc_usd", 48_676.42, "USD"),
    item("eth_usd", null, "USD"),
  ],
  sources: [HEALTH],
};

const holdings: PortfolioHolding[] = [
  { id: "h1", assetId: "usd_irt", quantity: 10, avgBuyPrice: 2_500_000, buyDate: "2026-01-15" },
  { id: "h2", assetId: "gold18_irt", quantity: 2, avgBuyPrice: 300_000_000, buyDate: "2026-02-01" },
  { id: "h3", assetId: "btc_usd", quantity: 0.5, avgBuyPrice: 48_676.42, buyDate: "2026-03-01" },
  { id: "h4", assetId: "eth_usd", quantity: 3, avgBuyPrice: 2_000, buyDate: "2026-04-01" },
];

describe("portfolio profit/loss, break-even and advice", () => {
  it("computes cost, current value, P/L, break-even price and take-profit advice", () => {
    const result = evaluatePortfolio(holdings, PRICES);
    const usd = result.holdings.find(row => row.assetId === "usd_irt")!;
    expect(usd.currentPrice).toBe(2_907_000);
    expect(usd.costBasis).toBe(25_000_000);
    expect(usd.currentValue).toBe(29_070_000);
    expect(usd.pnl).toBe(4_070_000);
    expect(usd.pnlPercent).toBeCloseTo(16.28, 2);
    expect(usd.breakEvenPrice).toBe(2_500_000);
    expect(usd.alertLevel).toBe("gain");
    expect(usd.suggestionFa).toContain("فروش");
    expect(usd.priceSource).toBe("TGJU");
    expect(usd.buyDate).toBe("2026-01-15");
  });

  it("raises a clear stop-loss warning when the price is more than 10% below the average buy", () => {
    const result = evaluatePortfolio(holdings, PRICES);
    const gold = result.holdings.find(row => row.assetId === "gold18_irt")!;
    expect(gold.pnl).toBeLessThan(0);
    expect(gold.pnlPercent).toBeLessThan(-10);
    expect(gold.breakEvenPrice).toBe(300_000_000);
    expect(gold.alertLevel).toBe("loss");
    expect(gold.suggestionFa).toContain("هشدار");
    expect(gold.suggestionFa).toContain("حد ضرر");
    expect(gold.suggestionFa).toContain("بفروش");
  });

  it("says break-even (سر به سر) when the current price equals the average buy price", () => {
    const result = evaluatePortfolio([holdings[2]], PRICES);
    const btc = result.holdings[0];
    expect(btc.pnl).toBe(0);
    expect(btc.pnlPercent).toBe(0);
    expect(btc.alertLevel).toBe("neutral");
    expect(btc.suggestionFa).toContain("سر به سر");
  });

  it("gives no buy/sell advice and no invented number when the live price is missing", () => {
    const result = evaluatePortfolio([holdings[3]], PRICES);
    const eth = result.holdings[0];
    expect(eth.currentPrice).toBeNull();
    expect(eth.currentValue).toBeNull();
    expect(eth.pnl).toBeNull();
    expect(eth.pnlPercent).toBeNull();
    expect(eth.alertLevel).toBe("unknown");
    expect(eth.suggestionFa).toContain("در دسترس نیست");
    expect(eth.suggestionFa).not.toContain("بفروش");
    expect(result.summary.byUnit.USD?.currentValue).toBeNull();
    expect(result.summary.byUnit.USD?.pnl).toBeNull();
    expect(result.summary.alerts[0]).toContain("در دسترس نیست");
  });

  it("totals separately per currency and keeps IRR and USD amounts apart", () => {
    const result = evaluatePortfolio(holdings.slice(0, 3), PRICES);
    const irr = result.summary.byUnit.IRR!;
    expect(irr.costBasis).toBe(25_000_000 + 600_000_000);
    expect(irr.currentValue).toBe(29_070_000 + 504_248_000);
    expect(irr.pnl).toBeCloseTo(irr.currentValue! - irr.costBasis, 5);
    expect(irr.pnlPercent).toBeCloseTo((irr.pnl! / irr.costBasis) * 100, 5);
    const usd = result.summary.byUnit.USD!;
    expect(usd.costBasis).toBeCloseTo(24_338.21, 2);
    expect(usd.currentValue).toBeCloseTo(24_338.21, 2);
    expect(usd.pnl).toBeCloseTo(0, 2);
    expect(result.summary.holdingsCount).toBe(3);
    expect(result.summary.disclaimerFa).toContain("توصیهٔ سرمایه‌گذاری نیستند");
  });
});

describe("portfolio input validation", () => {
  it("accepts a valid holding and normalizes comma numbers", () => {
    const parsed = validateHoldingInput({ assetId: "usd_irt", quantity: "1,000", avgBuyPrice: "2,500,000.5", buyDate: "2026-01-15" });
    expect(parsed).toEqual({ ok: true, value: { assetId: "usd_irt", quantity: 1000, avgBuyPrice: 2_500_000.5, buyDate: "2026-01-15" } });
  });

  it("rejects unknown assets, zero amounts, bad prices and bad or future dates with Persian messages", () => {
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ assetId: "dollar", quantity: 1, avgBuyPrice: 10 }, "شناخته‌شده نیست"],
      [{ assetId: "usd_irt", quantity: 0, avgBuyPrice: 10 }, "مقدار"],
      [{ assetId: "usd_irt", quantity: 1, avgBuyPrice: -5 }, "میانگین قیمت"],
      [{ assetId: "usd_irt", quantity: 1, avgBuyPrice: 10, buyDate: "2026/01/15" }, "تاریخ خرید"],
      [{ assetId: "usd_irt", quantity: 1, avgBuyPrice: 10, buyDate: "2026-02-31" }, "تاریخ خرید"],
      [{ assetId: "usd_irt", quantity: 1, avgBuyPrice: 10, buyDate: "2999-01-01" }, "بعد از امروز"],
    ];
    for (const [input, expected] of cases) {
      const parsed = validateHoldingInput(input);
      expect(parsed.ok).toBe(false);
      if (!parsed.ok) expect(parsed.errorFa).toContain(expected);
    }
    expect(validateHoldingInput(null).ok).toBe(false);
  });
});

describe("portfolio assistant helpers", () => {
  it("builds a truthful Persian summary and accepts only real portfolio numbers", () => {
    const evaluation = evaluatePortfolio(holdings.slice(0, 2), PRICES);
    const summary = portfolioSummaryFa(evaluation);
    expect(summary).toContain("پرتفوی شخصی تو");
    expect(summary).toContain("دلار آمریکا");
    expect(summary).toContain("طلای ۱۸ عیار");
    expect(summary).toContain("فروش");
    expect(summary).toContain("هشدار");
    expect(numbersMatchPortfolio("ارزش دلار تو ۲۹٬۰۷۰٬۰۰۰ ریال و سودت ۴٬۰۷۰٬۰۰۰ ریال است.", evaluation)).toBe(true);
    expect(numbersMatchPortfolio("سود تو ۹۹۹۹۹۹۹۹ ریال است.", evaluation)).toBe(false);
    expect(numbersMatchPortfolio(summary, evaluation)).toBe(true);
    expect(portfolioNumbers(evaluation).length).toBeGreaterThan(5);
    expect(portfolioToolOutput(evaluation).holdings).toHaveLength(2);
  });

  it("recognizes portfolio questions and leaves unrelated chat alone", () => {
    expect(isPortfolioQuestion("پرتفوی من چقدر سود کرده؟")).toBe(true);
    expect(isPortfolioQuestion("طلای من را بفروشم یا نگه دارم؟")).toBe(true);
    expect(isPortfolioQuestion("قیمت سر به سر بیت‌کوینم چنده؟")).toBe(true);
    expect(isPortfolioQuestion("سلام")).toBe(false);
    expect(isPortfolioQuestion("دلار چنده؟")).toBe(false);
  });
});
