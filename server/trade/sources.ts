import {
  itemLabel,
  itemUnit,
  sourceLabel,
  type Quote,
  type TradeItemId,
  type TradeKeys,
  type TradeSourceId,
} from "./types";

export class MissingKeyError extends Error {}
export class QuotaError extends Error {}
export class SourceError extends Error {}
export class SourceHttpError extends SourceError {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export type SourceFetchContext = {
  fetchImpl: typeof fetch;
  keys: TradeKeys;
  signal: AbortSignal;
  nowIso: string;
  tindexUrl: string;
};

const BROWSER_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function parseNumber(raw: unknown, allowNegative = false): number | null {
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) return null;
    return raw > 0 || (allowNegative && raw !== 0) ? raw : raw === 0 && allowNegative ? 0 : null;
  }
  if (typeof raw !== "string") return null;
  const latin = raw
    .replace(/[۰-۹]/g, digit => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, digit => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/,/g, "")
    .replace(/٬/g, "")
    .trim();
  if (!latin) return null;
  const value = Number(latin);
  if (!Number.isFinite(value)) return null;
  if (value > 0) return value;
  if (allowNegative && value <= 0) return value;
  return null;
}

function parseDate(raw: unknown, assumeTehran = false): string | null {
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    const milliseconds = raw < 1e12 ? raw * 1000 : raw;
    const date = new Date(milliseconds);
    return Number.isFinite(date.getTime()) ? date.toISOString() : null;
  }
  if (typeof raw !== "string" || !raw.trim()) return null;
  const trimmed = raw.trim();
  if (/^\d+$/.test(trimmed)) return parseDate(Number(trimmed), assumeTehran);
  const iso = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(trimmed)
    ? `${trimmed.replace(" ", "T")}${assumeTehran ? "+03:30" : "Z"}`
    : trimmed;
  const date = new Date(iso);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

function quote(
  source: TradeSourceId,
  item: TradeItemId,
  value: number,
  updatedAt: string,
  changePercent: number | null,
): Quote {
  return {
    item,
    labelFa: itemLabel(item),
    value,
    unit: itemUnit(item),
    changePercent: changePercent === null || !Number.isFinite(changePercent) ? null : Number(changePercent.toFixed(2)),
    updatedAt,
    source,
    sourceLabel: sourceLabel(source),
  };
}

async function getJson(ctx: SourceFetchContext, url: string, headers: Record<string, string> = {}): Promise<unknown> {
  let response: Response;
  try {
    // Detach fetch from the context object: Cloudflare Workers requires the global `this`.
    const doFetch = ctx.fetchImpl;
    response = await doFetch(url, {
      method: "GET",
      headers: { accept: "application/json", ...headers },
      signal: ctx.signal,
    });
  } catch (error) {
    console.warn(`[trade] fetch failed ${url.split("?")[0]}: ${error instanceof Error ? `${error.name}: ${error.message}` : String(error)}`);
    if (ctx.signal.aborted || (error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError"))) {
      throw new SourceError("زمان پاسخ منبع تمام شد.");
    }
    throw new SourceError("ارتباط با منبع برقرار نشد.");
  }
  if (response.status === 429) throw new QuotaError("سهمیهٔ این منبع تمام شده است.");
  if (response.status === 401) throw new SourceHttpError(401, "کلید این منبع پذیرفته نشد (HTTP 401).");
  if (response.status === 403) throw new SourceHttpError(403, "این منبع دسترسی از این سرور را رد کرد (HTTP 403).");
  if (!response.ok) throw new SourceHttpError(response.status, `سرور منبع خطا داد (HTTP ${response.status}).`);
  try {
    return await response.json();
  } catch {
    throw new SourceError("پاسخ منبع خوانده نشد.");
  }
}

/** Values from Toman-based sources are changed to Rial for every IRR item. */
function toItemUnit(value: number, item: TradeItemId, unitText: string, defaultToman = true): number {
  if (itemUnit(item) !== "IRR") return value;
  const text = unitText.trim().toLowerCase();
  const isRial = /ریال|rial/.test(text);
  const isToman = /تومان|تومن|toman/.test(text);
  if (isRial) return value;
  if (isToman || (defaultToman && !text)) return Number((value * 10).toFixed(4));
  return value;
}

function collectRows(root: unknown, keys: string[]): Record<string, unknown>[] {
  const rows: Record<string, unknown>[] = [];
  if (Array.isArray(root)) {
    for (const row of root) if (row && typeof row === "object") rows.push(row as Record<string, unknown>);
    return rows;
  }
  if (!root || typeof root !== "object") return rows;
  for (const key of keys) {
    const value = (root as Record<string, unknown>)[key];
    if (Array.isArray(value)) {
      for (const row of value) if (row && typeof row === "object") rows.push(row as Record<string, unknown>);
    } else if (value && typeof value === "object") {
      for (const [name, row] of Object.entries(value as Record<string, unknown>)) {
        if (row && typeof row === "object" && !Array.isArray(row)) rows.push({ symbol: name, ...(row as Record<string, unknown>) });
      }
    }
  }
  return rows;
}

function normalizeSymbol(raw: unknown): string {
  return String(raw ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function pickItemForSymbol(symbol: string): TradeItemId | null {
  const s = normalizeSymbol(symbol);
  if (["pricedollarrl", "dollar", "usd", "usdirt", "pricedollar", "dollarrl", "priceusd", "usdexchangerate", "dollarexchange"].includes(s)) return "usd_irt";
  if (["priceeur", "eur", "eurirt", "euro", "eurl", "eurrial", "eurexchangerate"].includes(s)) return "eur_irt";
  if (["geram18", "gold18", "gold18k", "18", "gram18", "geram18gram", "gold18gram", "gold18gramtoman"].includes(s)) return "gold18_irt";
  if (["geram24", "gold24", "gold24k", "24", "gram24", "geram24gram", "gold24gram"].includes(s)) return "gold24_irt";
  if (["sekee", "sekkeh", "coinemami", "emami", "seke", "coin", "coinemamiirt", "sekkeyeemami", "emamicoin"].includes(s) || s.includes("sekke") || s.includes("emami")) return "coin_emami_irt";
  if (["xauusd", "goldounce", "ounce", "xau"].includes(s)) return "gold_ounce_usd";
  if (["btc", "bitcoin", "cryptobitcoin"].includes(s)) return "btc_usd";
  if (["eth", "ethereum", "ether", "cryptoethereum"].includes(s)) return "eth_usd";
  if (["doge", "dogecoin", "cryptodogecoin"].includes(s)) return "doge_usd";
  return null;
}

function rowValue(row: Record<string, unknown>): number | null {
  for (const key of ["price", "p", "value", "lastPrice", "last", "close", "current", "current_price"]) {
    const value = parseNumber(row[key]);
    if (value !== null) return value;
  }
  return null;
}

function rowChangePercent(row: Record<string, unknown>): number | null {
  for (const key of ["percent", "dp", "change_percent", "changePercent", "change", "priceChangePercent24h"]) {
    const value = parseNumber(row[key], true);
    if (value !== null) return value;
  }
  return null;
}

function rowUpdatedAt(row: Record<string, unknown>, nowIso: string): string {
  const date = row.date ?? row.jalali_date ?? row.updated_at ?? row.updatedAt;
  const time = row.time ?? row.updated_time;
  const combined = typeof date === "string" && typeof time === "string" && !date.includes("T") && !date.includes(" ") ? `${date} ${time}` : date;
  return parseDate(combined, true) ?? parseDate(row.ts ?? row.timestamp ?? row.time_unix, true) ?? nowIso;
}

/** TGJU: one public JSON for dollar, euro, gold, coin and crypto (Rial items and USD crypto). */
export async function fetchTgju(ctx: SourceFetchContext): Promise<Quote[]> {
  const payload = await getJson(ctx, "https://call1.tgju.org/ajax.json", { "user-agent": BROWSER_UA });
  const current = payload && typeof payload === "object" ? (payload as { current?: Record<string, unknown> }).current : null;
  if (!current || typeof current !== "object") throw new SourceError("پاسخ TGJU ساختار مورد انتظار را نداشت.");
  const specs: Array<[string, TradeItemId]> = [
    ["price_dollar_rl", "usd_irt"],
    ["price_eur", "eur_irt"],
    ["geram18", "gold18_irt"],
    ["geram24", "gold24_irt"],
    ["sekee", "coin_emami_irt"],
    ["crypto-bitcoin", "btc_usd"],
    ["crypto-ethereum", "eth_usd"],
    ["crypto-dogecoin", "doge_usd"],
  ];
  const quotes: Quote[] = [];
  for (const [symbol, item] of specs) {
    const row = current[symbol];
    if (!row || typeof row !== "object") continue;
    const record = row as Record<string, unknown>;
    const value = parseNumber(record.p);
    if (value === null) continue;
    quotes.push(quote("tgju", item, value, parseDate(record.ts, true) ?? ctx.nowIso, parseNumber(record.dp, true)));
  }
  if (quotes.length === 0) throw new SourceError("TGJU قیمت معتبری برنگرداند.");
  return quotes;
}

/** BrsApi (keyed): gold and currency JSON. Its documented unit is Toman, changed to Rial here. */
export async function fetchBrsApi(ctx: SourceFetchContext): Promise<Quote[]> {
  const key = ctx.keys.brsapi?.trim();
  if (!key) throw new MissingKeyError("کلید BRSAPI_KEY ثبت نشده است.");
  let payload: unknown;
  try {
    payload = await getJson(ctx, `https://api.brsapi.ir/Market/Gold_Currency.php?key=${encodeURIComponent(key)}`, { "user-agent": BROWSER_UA });
  } catch (error) {
    if (error instanceof SourceHttpError && error.status === 401) {
      throw new SourceError("کلید BRSAPI_KEY نامعتبر یا منقضی شده است (HTTP 401).");
    }
    if (error instanceof SourceHttpError && error.status === 403) {
      throw new SourceError("BrsApi درخواست این سرور را رد کرد (HTTP 403)؛ سرویس طلا و ارز BrsApi ممکن است برای دسترسی عمومی متوقف شده باشد.");
    }
    throw error;
  }
  const root = payload && typeof payload === "object" ? payload as Record<string, unknown> : {};
  const rows = collectRows(payload, ["gold", "currency", "coin", "coins", "data", "result", "items"]);
  const map = new Map<TradeItemId, Record<string, unknown>>();
  for (const row of rows) {
    const item = pickItemForSymbol(String(row.symbol ?? row.Symbol ?? row.name ?? row.key ?? ""));
    if (item && !map.has(item)) map.set(item, row);
  }
  const quotes: Quote[] = [];
  for (const [item, row] of map) {
    const rawValue = rowValue(row);
    if (rawValue === null) continue;
    const value = toItemUnit(rawValue, item, String(row.unit ?? root.unit ?? ""), true);
    if (!(value > 0)) continue;
    quotes.push(quote("brsapi", item, value, rowUpdatedAt(row, ctx.nowIso), rowChangePercent(row)));
  }
  if (quotes.length === 0) throw new SourceError("BrsApi قیمت معتبری برنگرداند.");
  return quotes;
}

function collectTindexRows(payload: unknown): Record<string, unknown>[] {
  const rows: Record<string, unknown>[] = [];
  const data = payload && typeof payload === "object" ? (payload as { data?: unknown }).data : null;
  const addRows = (value: unknown) => {
    if (!value || typeof value !== "object") return;
    const record = value as Record<string, unknown>;
    if (Array.isArray(record.rows)) {
      for (const row of record.rows) if (row && typeof row === "object") rows.push(row as Record<string, unknown>);
    }
  };
  if (Array.isArray(data)) {
    for (const entry of data) {
      if (!entry || typeof entry !== "object") continue;
      const record = entry as Record<string, unknown>;
      if (Array.isArray(record.rows)) addRows(record);
      else if (record.slug || record.price !== undefined) rows.push(record);
    }
  } else if (data && typeof data === "object") {
    addRows(data);
  }
  if (rows.length === 0) return collectRows(payload, ["data", "result", "quotes", "items", "gold", "currency", "coin", "coins"]);
  return rows;
}

/**
 * Tindex (keyed): the documented public API is https://tindex.app/api/public/boards with
 * Authorization: Bearer <token>. Values are in Toman since July 2026 and become Rial here.
 */
export async function fetchTindex(ctx: SourceFetchContext): Promise<Quote[]> {
  const key = ctx.keys.tindex?.trim();
  if (!key) throw new MissingKeyError("کلید TINDEX_KEY ثبت نشده است.");
  let payload: unknown;
  try {
    payload = await getJson(ctx, ctx.tindexUrl, {
      "user-agent": BROWSER_UA,
      Authorization: `Bearer ${key}`,
    });
  } catch (error) {
    if (error instanceof SourceHttpError) {
      if (error.status === 401) throw new SourceError("کلید TINDEX_KEY نامعتبر یا منقضی شده است (HTTP 401).");
      if (error.status === 403) throw new SourceError("Tindex دسترسی این سرور را رد کرد (HTTP 403).");
      if (error.status === 404) throw new SourceError("نشانی API تیندکس پیدا نشد (HTTP 404)؛ مقدار TINDEX_API_URL را بررسی کن.");
      if (error.status >= 500) throw new SourceError(`سرور Tindex خطا داد (HTTP ${error.status}).`);
    }
    throw error;
  }
  const root = payload && typeof payload === "object" ? payload as { success?: boolean; message?: string } : {};
  if (root.success === false) {
    const detail = typeof root.message === "string" && root.message.trim() ? root.message.trim().slice(0, 180) : "";
    throw new SourceError(`Tindex درخواست را رد کرد${detail ? `: ${detail}` : "."}`);
  }
  const rows = collectTindexRows(payload);
  const map = new Map<TradeItemId, Record<string, unknown>>();
  for (const row of rows) {
    const item = pickItemForSymbol(String(row.slug ?? row.symbol ?? row.key ?? row.name ?? row.item ?? row.code ?? ""));
    if (item && !map.has(item)) map.set(item, row);
  }
  const quotes: Quote[] = [];
  for (const [item, row] of map) {
    const rawValue = rowValue(row);
    if (rawValue === null) continue;
    const value = toItemUnit(rawValue, item, String(row.unit ?? ""), true);
    if (!(value > 0)) continue;
    quotes.push(quote("tindex", item, value, rowUpdatedAt(row, ctx.nowIso), rowChangePercent(row)));
  }
  if (quotes.length === 0) throw new SourceError("Tindex قیمت معتبری برنگرداند.");
  return quotes;
}

/** Wallex public markets: crypto/USDT prices. A key is optional and not needed for this public path. */
export async function fetchWallex(ctx: SourceFetchContext): Promise<Quote[]> {
  const payload = await getJson(ctx, "https://api.wallex.ir/v1/markets", { "user-agent": BROWSER_UA });
  const symbols = (payload as { result?: { symbols?: Record<string, unknown> } } | null)?.result?.symbols;
  if (!symbols || typeof symbols !== "object") throw new SourceError("پاسخ Wallex ساختار مورد انتظار را نداشت.");
  const specs: Array<[string, TradeItemId]> = [["BTCUSDT", "btc_usd"], ["ETHUSDT", "eth_usd"], ["DOGEUSDT", "doge_usd"]];
  const quotes: Quote[] = [];
  for (const [symbol, item] of specs) {
    const row = symbols[symbol] as Record<string, unknown> | undefined;
    if (!row) continue;
    const stats = (row.stats ?? {}) as Record<string, unknown>;
    const value = parseNumber(stats.lastPrice ?? row.lastPrice);
    if (value === null) continue;
    const change = parseNumber(stats["24h_ch"] ?? stats.priceChangePercent24h ?? row.priceChangePercent24h, true);
    quotes.push(quote("wallex", item, value, parseDate(row.updatedAt ?? stats.updatedAt) ?? ctx.nowIso, change));
  }
  if (quotes.length === 0) throw new SourceError("Wallex قیمت معتبری برنگرداند.");
  return quotes;
}

/** OKX public ticker (USD): BTC, ETH and DOGE. */
export async function fetchOkx(ctx: SourceFetchContext): Promise<Quote[]> {
  const specs: Array<[string, TradeItemId]> = [["BTC-USDT", "btc_usd"], ["ETH-USDT", "eth_usd"], ["DOGE-USDT", "doge_usd"]];
  const results = await Promise.allSettled(specs.map(async ([instrument, item]) => {
    const payload = await getJson(ctx, `https://www.okx.com/api/v5/market/ticker?instId=${instrument}`, { "user-agent": BROWSER_UA });
    const root = payload as { code?: string; data?: Array<Record<string, unknown>> } | null;
    if (!root || String(root.code) !== "0" || !Array.isArray(root.data) || !root.data[0]) return null;
    const row = root.data[0];
    const value = parseNumber(row.last);
    if (value === null) return null;
    const open = parseNumber(row.open24h);
    const change = open && open > 0 ? ((value - open) / open) * 100 : null;
    const ts = Number(row.ts);
    const updatedAt = Number.isFinite(ts) && ts > 0 ? new Date(ts).toISOString() : ctx.nowIso;
    return quote("okx", item, value, updatedAt, change);
  }));
  const quotes = results.flatMap(result => result.status === "fulfilled" && result.value ? [result.value] : []);
  if (quotes.length === 0) {
    const firstError = results.find(result => result.status === "rejected") as PromiseRejectedResult | undefined;
    if (firstError?.reason instanceof Error) throw firstError.reason;
    throw new SourceError("OKX قیمت معتبری برنگرداند.");
  }
  return quotes;
}

/** CoinGecko public simple-price API (a demo key is used when COINGECKO_API_KEY is set). */
export async function fetchCoinGecko(ctx: SourceFetchContext): Promise<Quote[]> {
  const key = ctx.keys.coingecko?.trim();
  const specs: Array<[string, TradeItemId]> = [["bitcoin", "btc_usd"], ["ethereum", "eth_usd"], ["dogecoin", "doge_usd"]];
  const url = `https://api.coingecko.com/api/v3/simple/price?ids=${specs.map(([id]) => id).join(",")}&vs_currencies=usd&include_24hr_change=true&include_last_updated_at=true`;
  const headers: Record<string, string> = { "user-agent": BROWSER_UA };
  if (key) headers["x-cg-demo-api-key"] = key;
  const payload = await getJson(ctx, url, headers);
  if (!payload || typeof payload !== "object") throw new SourceError("پاسخ CoinGecko ساختار مورد انتظار را نداشت.");
  const quotes: Quote[] = [];
  for (const [id, item] of specs) {
    const row = (payload as Record<string, unknown>)[id] as Record<string, unknown> | undefined;
    if (!row) continue;
    const value = parseNumber(row.usd);
    if (value === null) continue;
    const updatedAt = parseDate(row.last_updated_at) ?? ctx.nowIso;
    quotes.push(quote("coingecko", item, value, updatedAt, parseNumber(row.usd_24h_change, true)));
  }
  if (quotes.length === 0) throw new SourceError("CoinGecko قیمت معتبری برنگرداند.");
  return quotes;
}

/** Yahoo Finance chart API: COMEX gold futures (USD per ounce). */
export async function fetchYahoo(ctx: SourceFetchContext): Promise<Quote[]> {
  const payload = await getJson(ctx, "https://query1.finance.yahoo.com/v8/finance/chart/GC=F?interval=1m&range=1d", { "user-agent": BROWSER_UA });
  const result = (payload as { chart?: { result?: Array<Record<string, unknown>> } } | null)?.chart?.result?.[0];
  if (!result) throw new SourceError("پاسخ Yahoo ساختار مورد انتظار را نداشت.");
  const meta = (result.meta ?? {}) as Record<string, unknown>;
  let value = parseNumber(meta.regularMarketPrice);
  if (value === null) {
    const quoteRows = ((result.indicators as { quote?: Array<Record<string, unknown>> } | undefined)?.quote ?? [])[0];
    const closes = Array.isArray(quoteRows?.close) ? quoteRows.close : [];
    for (let index = closes.length - 1; index >= 0 && value === null; index -= 1) value = parseNumber(closes[index]);
  }
  if (value === null) throw new SourceError("Yahoo قیمت معتبری برنگرداند.");
  const previous = parseNumber(meta.chartPreviousClose ?? meta.previousClose);
  const change = previous && previous > 0 ? ((value - previous) / previous) * 100 : null;
  const updatedAt = parseDate(meta.regularMarketTime) ?? ctx.nowIso;
  return [quote("yahoo", "gold_ounce_usd", value, updatedAt, change)];
}

export const SOURCE_FETCHERS: Record<TradeSourceId, (ctx: SourceFetchContext) => Promise<Quote[]>> = {
  tgju: fetchTgju,
  brsapi: fetchBrsApi,
  tindex: fetchTindex,
  wallex: fetchWallex,
  okx: fetchOkx,
  coingecko: fetchCoinGecko,
  yahoo: fetchYahoo,
};
