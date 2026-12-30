import { describe, expect, it } from "vitest";
import { Hono } from "hono";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AppEnv } from "../env";
import { ApiError } from "../lib/api";
import { classifyRequest } from "../tools/toolRouter";
import { loadTradeKeyFiles } from "./keyFiles";
import { tindexApiUrlFromEnv, tradeKeysFromEnv } from "./keys";
import { MIN_TRADE_CACHE_TTL_MS, createTradeService, type TradeServiceOptions } from "./service";
import { registerTradeRoutes } from "./routes";
import type { TradeHealthResponse, TradePricesResponse, TradeSourceSnapshot } from "./types";

type Handler = (url: string, init?: RequestInit) => Response | Promise<Response>;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function makeFetch(handler: Handler) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    return handler(url, init);
  }) as typeof fetch;
  return { fetchImpl, calls };
}

const T0 = Date.parse("2026-12-29T08:30:00.000Z");

function serviceWith(handler: Handler, options: Partial<TradeServiceOptions> = {}) {
  let clock = T0;
  const { fetchImpl, calls } = makeFetch(handler);
  const service = createTradeService({
    fetchImpl,
    getKeys: () => ({}),
    now: () => clock,
    ...options,
  });
  return {
    service,
    calls,
    advance(ms: number) { clock += ms; },
    setClock(value: number) { clock = value; },
  };
}

const tgjuPayload = {
  current: {
    price_dollar_rl: { p: "2,907,000", dp: 1.2, ts: "2026-12-29 12:00:00" },
    price_eur: { p: "3,120,100", dp: -0.3, ts: "2026-12-29 12:00:00" },
    geram18: { p: "252,124,000", dp: 0.4, ts: "2026-12-29 12:00:00" },
    geram24: { p: "336,165,000", ts: "2026-12-29 12:00:00" },
    sekee: { p: "2,534,950,000", ts: "2026-12-29 12:00:00" },
    "crypto-bitcoin": { p: "48676.42", dp: -0.5, ts: "2026-12-29 12:00:00" },
    "crypto-ethereum": { p: "1576.05", dp: 0.7, ts: "2026-12-29 12:00:00" },
    "crypto-dogecoin": { p: "0.04665489", dp: 1.1, ts: "2026-12-29 12:00:00" },
  },
};

// BrsApi documents Toman units: 290,700 Toman must become 2,907,000 Rial.
const brsPayload = {
  gold: [{ symbol: "geram18", price: "25,212,400", unit: "تومان", percent: 0.4, date: "2026-12-29", time: "12:00:00" }],
  currency: [{ symbol: "price_dollar_rl", price: 290700, unit: "تومان", percent: 1.2, date: "2026-12-29", time: "12:00:00" }],
  coin: [{ symbol: "sekee", price: 253495000, unit: "تومان", date: "2026-12-29", time: "12:00:00" }],
};

// Tindex public boards API: rows are in Toman since July 2026 and become Rial.
const tindexPayload = {
  success: true,
  data: [
    { key: "currency", rows: [{ slug: "USD-EXCHANGE-RATE", price: 290000, unit: "تومان", change: 0.5, updated_at: "2026-12-29T08:20:00Z" }] },
    { key: "gold", rows: [{ slug: "GOLD-18K", price: 25200000, unit: "تومان/گرم", change: -0.2, updated_at: "2026-12-29T08:20:00Z" }] },
    { key: "crypto", rows: [{ slug: "btc", price: 48700, unit: "دلار", updated_at: "2026-12-29T08:20:00Z" }] },
  ],
};

const wallexPayload = {
  result: {
    symbols: {
      BTCUSDT: { stats: { lastPrice: "48658.30", "24h_ch": -0.7 }, updatedAt: "2026-12-29T08:20:00Z" },
      ETHUSDT: { stats: { lastPrice: "3200.50", "24h_ch": 1.1 }, updatedAt: "2026-12-29T08:20:00Z" },
      DOGEUSDT: { stats: { lastPrice: "0.1234", "24h_ch": 2.5 }, updatedAt: "2026-12-29T08:20:00Z" },
    },
  },
};

const coinGeckoPayload = {
  bitcoin: { usd: 48729, usd_24h_change: -1.2, last_updated_at: 1798610961 },
  ethereum: { usd: 3200, usd_24h_change: 0.8, last_updated_at: 1798610961 },
  dogecoin: { usd: 0.12, usd_24h_change: 2.1, last_updated_at: 1798610961 },
};

const yahooPayload = {
  chart: {
    result: [{
      meta: { regularMarketPrice: 4321.5, chartPreviousClose: 4300, regularMarketTime: 1798610371 },
      indicators: { quote: [{ close: [4321.5] }] },
    }],
  },
};

function okxPayloadFor(url: string) {
  const instrument = new URL(url).searchParams.get("instId");
  const last = instrument === "ETH-USDT" ? "3200" : instrument === "DOGE-USDT" ? "0.12" : "48779.1";
  return { code: "0", data: [{ last, open24h: "48000", ts: "1798610986068" }] };
}

describe("trade source adapters (mock)", () => {
  it("TGJU parses dollar, euro, gold 18/24 and coin in Rial with timestamps", async () => {
    const { service, calls } = serviceWith(() => jsonResponse(tgjuPayload));
    const snapshot = await service.source("tgju");
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain("call1.tgju.org/ajax.json");
    expect(snapshot.health.status).toBe("ok");
    expect(snapshot.health.needsKey).toBe(false);
    expect(snapshot.health.lastAnsweredAt).toBe(new Date(T0).toISOString());
    expect(snapshot.quotes.find(q => q.item === "usd_irt")?.value).toBe(2907000);
    expect(snapshot.quotes.find(q => q.item === "usd_irt")?.unit).toBe("IRR");
    expect(snapshot.quotes.find(q => q.item === "usd_irt")?.changePercent).toBe(1.2);
    expect(snapshot.quotes.find(q => q.item === "eur_irt")?.value).toBe(3120100);
    expect(snapshot.quotes.find(q => q.item === "gold18_irt")?.value).toBe(252124000);
    expect(snapshot.quotes.find(q => q.item === "gold24_irt")?.value).toBe(336165000);
    expect(snapshot.quotes.find(q => q.item === "coin_emami_irt")?.value).toBe(2534950000);
    expect(snapshot.quotes.find(q => q.item === "btc_usd")?.value).toBe(48676.42);
    expect(snapshot.quotes.find(q => q.item === "eth_usd")?.value).toBe(1576.05);
    expect(snapshot.quotes.find(q => q.item === "doge_usd")?.value).toBe(0.04665489);
    expect(snapshot.quotes.find(q => q.item === "btc_usd")?.unit).toBe("USD");
    expect(snapshot.quotes.every(q => q.source === "tgju" && q.sourceLabel === "TGJU")).toBe(true);
    expect(snapshot.quotes.every(q => Number.isFinite(Date.parse(q.updatedAt)))).toBe(true);
  });

  it("BrsApi uses BRSAPI_KEY and parses gold/currency/coin; without key it reports missing_key and never calls the network", async () => {
    const withKey = serviceWith(() => jsonResponse(brsPayload), { getKeys: () => ({ brsapi: "brs-key" }) });
    const snapshot = await withKey.service.source("brsapi");
    expect(withKey.calls).toHaveLength(1);
    expect(withKey.calls[0].url).toContain("api.brsapi.ir/Market/Gold_Currency.php?key=brs-key");
    expect(snapshot.health.status).toBe("ok");
    expect(snapshot.health.hasKey).toBe(true);
    expect(snapshot.quotes.find(q => q.item === "usd_irt")?.value).toBe(2907000);
    expect(snapshot.quotes.find(q => q.item === "gold18_irt")?.value).toBe(252124000);
    expect(snapshot.quotes.find(q => q.item === "coin_emami_irt")?.value).toBe(2534950000);
    expect(snapshot.quotes.every(q => q.unit === "IRR")).toBe(true);

    const noKey = serviceWith(() => jsonResponse(brsPayload));
    const missing = await noKey.service.source("brsapi");
    expect(noKey.calls).toHaveLength(0);
    expect(missing.health.status).toBe("missing_key");
    expect(missing.health.hasKey).toBe(false);
    expect(missing.health.errorFa).toContain("BRSAPI_KEY");
    expect(missing.health.lastAnsweredAt).toBeNull();
    expect(missing.quotes).toEqual([]);
  });

  it("Tindex uses TINDEX_KEY and TINDEX_API_URL; without key it reports missing_key and never calls the network", async () => {
    const withKey = serviceWith(url => {
      expect(url).toBe("https://tindex.app/api/public/boards");
      return jsonResponse(tindexPayload);
    }, {
      getKeys: () => ({ tindex: "tindex-key" }),
      getTindexUrl: () => "https://tindex.app/api/public/boards",
    });
    const snapshot = await withKey.service.source("tindex");
    expect(withKey.calls).toHaveLength(1);
    const headers = withKey.calls[0].init?.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer tindex-key");
    expect(snapshot.health.status).toBe("ok");
    expect(snapshot.quotes.find(q => q.item === "usd_irt")?.value).toBe(2900000);
    expect(snapshot.quotes.find(q => q.item === "gold18_irt")?.value).toBe(252000000);
    // Toman values become Rial; the crypto row is already in Dollar and stays as it is.
    expect(snapshot.quotes.find(q => q.item === "btc_usd")?.value).toBe(48700);
    expect(snapshot.quotes.find(q => q.item === "btc_usd")?.unit).toBe("USD");
    expect(snapshot.quotes.find(q => q.item === "usd_irt")?.changePercent).toBe(0.5);
    expect(snapshot.quotes.find(q => q.item === "usd_irt")?.updatedAt).toBe("2026-12-29T08:20:00.000Z");
    const noKey = serviceWith(() => jsonResponse(tindexPayload));
    const missing = await noKey.service.source("tindex");
    expect(noKey.calls).toHaveLength(0);
    expect(missing.health.status).toBe("missing_key");
    expect(missing.health.errorFa).toContain("TINDEX_KEY");
    expect(missing.quotes).toEqual([]);
  });

  it("Wallex parses public crypto markets without a key", async () => {
    const { service, calls } = serviceWith(() => jsonResponse(wallexPayload));
    const snapshot = await service.source("wallex");
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain("api.wallex.ir/v1/markets");
    expect(snapshot.health.status).toBe("ok");
    expect(snapshot.quotes.find(q => q.item === "btc_usd")?.value).toBe(48658.3);
    expect(snapshot.quotes.find(q => q.item === "btc_usd")?.changePercent).toBe(-0.7);
    expect(snapshot.quotes.find(q => q.item === "eth_usd")?.value).toBe(3200.5);
    expect(snapshot.quotes.find(q => q.item === "doge_usd")?.value).toBe(0.1234);
    expect(snapshot.quotes.every(q => q.unit === "USD" && q.sourceLabel === "Wallex")).toBe(true);
  });

  it("OKX parses BTC/ETH/DOGE tickers in USD", async () => {
    const { service, calls } = serviceWith(url => jsonResponse(okxPayloadFor(url)));
    const snapshot = await service.source("okx");
    expect(calls).toHaveLength(3);
    expect(snapshot.health.status).toBe("ok");
    expect(snapshot.quotes.find(q => q.item === "btc_usd")?.value).toBe(48779.1);
    expect(snapshot.quotes.find(q => q.item === "eth_usd")?.value).toBe(3200);
    expect(snapshot.quotes.find(q => q.item === "doge_usd")?.value).toBe(0.12);
    expect(snapshot.quotes.find(q => q.item === "btc_usd")?.updatedAt).toBe("2026-12-30T06:09:46.068Z");
    expect(snapshot.quotes.every(q => q.unit === "USD" && q.source === "okx")).toBe(true);
  });

  it("CoinGecko parses simple prices and sends COINGECKO_API_KEY when present", async () => {
    const { service, calls } = serviceWith(() => jsonResponse(coinGeckoPayload), { getKeys: () => ({ coingecko: "cg-key" }) });
    const snapshot = await service.source("coingecko");
    expect(calls).toHaveLength(1);
    const headers = calls[0].init?.headers as Record<string, string>;
    expect(headers["x-cg-demo-api-key"]).toBe("cg-key");
    expect(snapshot.health.status).toBe("ok");
    expect(snapshot.health.hasKey).toBe(true);
    expect(snapshot.quotes.find(q => q.item === "btc_usd")?.value).toBe(48729);
    expect(snapshot.quotes.find(q => q.item === "btc_usd")?.changePercent).toBe(-1.2);
    expect(snapshot.quotes.find(q => q.item === "doge_usd")?.value).toBe(0.12);
  });

  it("Yahoo parses COMEX gold futures in USD", async () => {
    const { service, calls } = serviceWith(() => jsonResponse(yahooPayload));
    const snapshot = await service.source("yahoo");
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain("query1.finance.yahoo.com/v8/finance/chart/GC=F");
    expect(snapshot.health.status).toBe("ok");
    expect(snapshot.quotes).toHaveLength(1);
    expect(snapshot.quotes[0].item).toBe("gold_ounce_usd");
    expect(snapshot.quotes[0].value).toBe(4321.5);
    expect(snapshot.quotes[0].unit).toBe("USD");
    expect(snapshot.quotes[0].sourceLabel).toBe("Yahoo Finance");
  });
});

describe("trade cache and failures", () => {
  it("caches each source for at least 30 seconds and refetches after the window", async () => {
    const { service, calls, advance } = serviceWith(() => jsonResponse(tgjuPayload), { cacheTtlMs: 1_000 });
    expect(service.cacheTtlMs).toBe(MIN_TRADE_CACHE_TTL_MS);
    const first = await service.source("tgju");
    expect(first.fromCache).toBe(false);
    expect(calls).toHaveLength(1);

    const second = await service.source("tgju");
    expect(second.fromCache).toBe(true);
    expect(calls).toHaveLength(1);

    advance(29_999);
    expect((await service.source("tgju")).fromCache).toBe(true);
    expect(calls).toHaveLength(1);

    advance(2);
    const refreshed = await service.source("tgju");
    expect(refreshed.fromCache).toBe(false);
    expect(calls).toHaveLength(2);
  });

  it("reports quota as a clear Persian error and never makes up a number", async () => {
    const { service } = serviceWith(() => jsonResponse({}, 429));
    const snapshot = await service.source("okx");
    expect(snapshot.health.status).toBe("quota");
    expect(snapshot.health.errorFa).toContain("سهمیه");
    expect(snapshot.health.lastAnsweredAt).toBeNull();
    expect(snapshot.quotes).toEqual([]);
  });

  it("keeps the last time a source answered after a later outage", async () => {
    let fail = false;
    const { service, advance } = serviceWith(() => (fail ? jsonResponse({}, 500) : jsonResponse(tgjuPayload)));
    const first = await service.source("tgju");
    expect(first.health.status).toBe("ok");
    expect(first.health.lastAnsweredAt).toBe(new Date(T0).toISOString());

    advance(30_001);
    fail = true;
    const second = await service.source("tgju");
    expect(second.health.status).toBe("error");
    expect(second.health.errorFa).toContain("HTTP 500");
    expect(second.quotes).toEqual([]);
    expect(second.health.lastAnsweredAt).toBe(first.health.lastAnsweredAt);
    expect(second.health.lastCheckedAt).toBe(new Date(T0 + 30_001).toISOString());
  });

  it("turns a network failure into a clear Persian error and an empty quote list", async () => {
    const { service } = serviceWith(() => { throw new Error("connect ECONNREFUSED"); });
    const snapshot = await service.source("yahoo");
    expect(snapshot.health.status).toBe("error");
    expect(snapshot.health.errorFa).toContain("ارتباط با منبع برقرار نشد");
    expect(snapshot.quotes).toEqual([]);
  });

  it("turns BrsApi 401/403 and Tindex 401/404/5xx into specific Persian messages", async () => {
    const brs401 = serviceWith(() => jsonResponse({}, 401), { getKeys: () => ({ brsapi: "bad" }) });
    const brs401Snapshot = await brs401.service.source("brsapi");
    expect(brs401Snapshot.health.status).toBe("error");
    expect(brs401Snapshot.health.errorFa).toContain("BRSAPI_KEY");
    expect(brs401Snapshot.health.errorFa).toContain("401");
    expect(brs401Snapshot.quotes).toEqual([]);

    const brs403 = serviceWith(() => jsonResponse({}, 403), { getKeys: () => ({ brsapi: "bad" }) });
    const brs403Snapshot = await brs403.service.source("brsapi");
    expect(brs403Snapshot.health.errorFa).toContain("BrsApi");
    expect(brs403Snapshot.health.errorFa).toContain("403");
    expect(brs403Snapshot.health.errorFa).toContain("متوقف");

    const tindex401 = serviceWith(() => jsonResponse({}, 401), { getKeys: () => ({ tindex: "bad" }), getTindexUrl: () => "https://tindex.app/api/public/boards" });
    const tindex401Snapshot = await tindex401.service.source("tindex");
    expect(tindex401Snapshot.health.status).toBe("error");
    expect(tindex401Snapshot.health.errorFa).toContain("TINDEX_KEY");
    expect(tindex401Snapshot.health.errorFa).toContain("401");

    const tindex404 = serviceWith(() => jsonResponse({}, 404), { getKeys: () => ({ tindex: "k" }), getTindexUrl: () => "https://tindex.app/api/public/boards" });
    expect((await tindex404.service.source("tindex")).health.errorFa).toContain("TINDEX_API_URL");

    const tindex530 = serviceWith(() => jsonResponse({}, 530), { getKeys: () => ({ tindex: "k" }), getTindexUrl: () => "https://tindex.app/api/public/boards" });
    const tindex530Snapshot = await tindex530.service.source("tindex");
    expect(tindex530Snapshot.health.status).toBe("error");
    expect(tindex530Snapshot.health.errorFa).toContain("Tindex");
    expect(tindex530Snapshot.health.errorFa).toContain("530");
  });

  it("keeps Tindex in cache for five minutes to respect its daily request limit", async () => {
    const { service, calls, advance } = serviceWith(() => jsonResponse(tindexPayload), {
      getKeys: () => ({ tindex: "k" }),
      getTindexUrl: () => "https://tindex.app/api/public/boards",
      cacheTtlMs: 30_000,
    });
    expect((await service.source("tindex")).fromCache).toBe(false);
    expect(calls).toHaveLength(1);
    advance(31_000);
    expect((await service.source("tindex")).fromCache).toBe(true);
    expect(calls).toHaveLength(1);
    advance(4 * 60_000);
    expect((await service.source("tindex")).fromCache).toBe(true);
    expect(calls).toHaveLength(1);
    advance(30_000);
    expect((await service.source("tindex")).fromCache).toBe(false);
    expect(calls).toHaveLength(2);
  });

  it("aggregates with fallback and shows errors instead of fabricated numbers when all candidates fail", async () => {
    const failing = serviceWith(() => jsonResponse({}, 503));
    const noKeyPrices: TradePricesResponse = await failing.service.prices();
    expect(noKeyPrices.items).toHaveLength(9);
    for (const item of noKeyPrices.items) {
      expect(item.value).toBeNull();
      expect(item.source).toBeNull();
      expect(item.sourceLabel).toBeNull();
      expect(item.errorFa).toBeTruthy();
      expect(item.errorFa).toContain("در دسترس نیست");
    }
    const usdError = noKeyPrices.items.find(item => item.id === "usd_irt")?.errorFa ?? "";
    expect(usdError).toContain("BRSAPI_KEY");
    expect(usdError).toContain("TINDEX_KEY");
    const health = await failing.service.health();
    expect(health.sources.find(source => source.source === "brsapi")?.status).toBe("missing_key");
    expect(health.sources.find(source => source.source === "tindex")?.status).toBe("missing_key");
    expect(health.sources.find(source => source.source === "tgju")?.status).toBe("error");
    expect(health.sources.every(source => source.lastAnsweredAt === null)).toBe(true);

    const fallback = serviceWith(url => {
      if (url.includes("brsapi.ir")) return jsonResponse({ currency: [{ symbol: "price_dollar_rl", price: 291000, unit: "تومان" }] });
      return jsonResponse({}, 503);
    }, { getKeys: () => ({ brsapi: "brs-key" }) });
    const prices: TradePricesResponse = await fallback.service.prices();
    const usd = prices.items.find(item => item.id === "usd_irt");
    expect(usd?.value).toBe(2910000);
    expect(usd?.source).toBe("brsapi");
    expect(usd?.sourceLabel).toBe("BrsApi");
    expect(usd?.errorFa).toBeNull();
    const gold = prices.items.find(item => item.id === "gold18_irt");
    expect(gold?.value).toBeNull();
    expect(gold?.errorFa).toContain("در دسترس نیست");
    for (const item of prices.items) {
      if (item.value !== null) expect(item.source).not.toBeNull();
      else expect(item.errorFa).toBeTruthy();
    }
  });
});

describe("trade routes and helpers", () => {
  const snapshot: TradeSourceSnapshot = {
    source: "tgju",
    labelFa: "TGJU",
    health: {
      source: "tgju", labelFa: "TGJU", status: "ok", hasKey: false, needsKey: false,
      keyName: null, lastAnsweredAt: new Date(T0).toISOString(), lastCheckedAt: new Date(T0).toISOString(), errorFa: null,
    },
    quotes: [],
    fromCache: false,
  };
  const healthBody: TradeHealthResponse = { checkedAt: new Date(T0).toISOString(), sources: [snapshot.health] };
  const pricesBody: TradePricesResponse = { fetchedAt: new Date(T0).toISOString(), items: [], sources: [snapshot.health] };
  const fakeService = {
    cacheTtlMs: 30_000,
    source: async () => snapshot,
    health: async () => healthBody,
    prices: async () => pricesBody,
  };

  it("serves /api/v1/trade/health and /prices without auth and protects /ask", async () => {
    const app = new Hono<AppEnv>();
    app.onError((error, c) => {
      if (error instanceof ApiError) return c.json({ error: error.code }, error.status as 400);
      return c.json({ error: "INTERNAL" }, 500);
    });
    registerTradeRoutes(app, fakeService);

    const health = await app.request("/api/v1/trade/health");
    expect(health.status).toBe(200);
    expect((await health.json() as TradeHealthResponse).sources[0].source).toBe("tgju");

    const prices = await app.request("/api/v1/trade/prices");
    expect(prices.status).toBe(200);
    expect(pricesBody.items).toEqual([]);

    const ask = await app.request("/api/v1/trade/ask", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ question: "دلار چنده؟" }) });
    expect(ask.status).toBe(401);
    expect((await ask.json() as { error: string }).error).toBe("UNAUTHORIZED");

    // Every portfolio path needs a signed-in member; there is no public read or write.
    const portfolioGet = await app.request("/api/v1/trade/portfolio");
    expect(portfolioGet.status).toBe(401);
    const portfolioPost = await app.request("/api/v1/trade/portfolio", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ assetId: "usd_irt", quantity: 1, avgBuyPrice: 1 }) });
    expect(portfolioPost.status).toBe(401);
    const portfolioDelete = await app.request("/api/v1/trade/portfolio/11111111-1111-4111-8111-111111111111", { method: "DELETE" });
    expect(portfolioDelete.status).toBe(401);
  });

  it("routes market price questions to the trade tool, not to model memory", () => {
    expect(classifyRequest("دلار چنده؟").tool).toBe("trade");
    expect(classifyRequest("قیمت طلا و سکه امروز چنده").tool).toBe("trade");
    expect(classifyRequest("بیت‌کوین الان چنده؟").tool).toBe("trade");
    expect(classifyRequest("پرتفوی من چقدر سود کرده؟").tool).toBe("trade");
    expect(classifyRequest("طلای من را بفروشم یا نگه دارم؟").tool).toBe("trade");
    expect(classifyRequest("سود بانکی چقدر است؟").tool).toBe("chat");
    expect(classifyRequest("طلا چیست؟").tool).toBe("chat");
    expect(classifyRequest("یک عکس از قیمت دلار بساز").tool).toBe("image");
    expect(classifyRequest("کد این فایل را اصلاح کن").tool).toBe("code");
  });

  it("reads keys from environment and can load Node key files (keys/brsapi.txt)", () => {
    const saved = process.env.BRSAPI_KEY;
    const savedUrl = process.env.TINDEX_API_URL;
    const dir = mkdtempSync(join(tmpdir(), "trade-keys-"));
    try {
      mkdirSync(join(dir, "keys"));
      writeFileSync(join(dir, "keys", "brsapi.txt"), "  key-from-file  \n");
      delete process.env.BRSAPI_KEY;
      expect(tradeKeysFromEnv().brsapi).toBeUndefined();
      expect(loadTradeKeyFiles(dir)).toContain("BRSAPI_KEY");
      expect(tradeKeysFromEnv().brsapi).toBe("key-from-file");

      process.env.TINDEX_API_URL = "https://tindex.example/custom";
      expect(tindexApiUrlFromEnv()).toBe("https://tindex.example/custom");
      delete process.env.TINDEX_API_URL;
      expect(tindexApiUrlFromEnv()).toBe("https://tindex.app/api/public/boards");
      process.env.TINDEX_API_URL = "https://api.tindex.ir/v1/market/quotes";
      expect(tindexApiUrlFromEnv()).toBe("https://tindex.app/api/public/boards");
    } finally {
      if (saved === undefined) delete process.env.BRSAPI_KEY;
      else process.env.BRSAPI_KEY = saved;
      if (savedUrl === undefined) delete process.env.TINDEX_API_URL;
      else process.env.TINDEX_API_URL = savedUrl;
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
