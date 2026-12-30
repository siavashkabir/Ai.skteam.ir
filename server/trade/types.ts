export type TradeSourceId = "tgju" | "brsapi" | "tindex" | "wallex" | "okx" | "coingecko" | "yahoo";

export type TradeItemId =
  | "usd_irt"
  | "eur_irt"
  | "gold18_irt"
  | "gold24_irt"
  | "coin_emami_irt"
  | "gold_ounce_usd"
  | "btc_usd"
  | "eth_usd"
  | "doge_usd";

export type TradeUnit = "IRR" | "USD";

export type TradeSourceStatus = "ok" | "missing_key" | "quota" | "error" | "not_checked";

export type TradeKeys = {
  brsapi?: string;
  tindex?: string;
  wallex?: string;
  coingecko?: string;
  okx?: string;
};

export type Quote = {
  item: TradeItemId;
  labelFa: string;
  value: number;
  unit: TradeUnit;
  changePercent: number | null;
  updatedAt: string;
  source: TradeSourceId;
  sourceLabel: string;
};

export type TradeSourceHealth = {
  source: TradeSourceId;
  labelFa: string;
  status: TradeSourceStatus;
  hasKey: boolean;
  needsKey: boolean;
  keyName: string | null;
  lastAnsweredAt: string | null;
  lastCheckedAt: string | null;
  errorFa: string | null;
};

export type TradeSourceSnapshot = {
  source: TradeSourceId;
  labelFa: string;
  health: TradeSourceHealth;
  quotes: Quote[];
  fromCache: boolean;
};

export type TradeItemResult = {
  id: TradeItemId;
  labelFa: string;
  value: number | null;
  unit: TradeUnit;
  changePercent: number | null;
  updatedAt: string | null;
  source: TradeSourceId | null;
  sourceLabel: string | null;
  errorFa: string | null;
};

export type TradePricesResponse = {
  fetchedAt: string;
  items: TradeItemResult[];
  sources: TradeSourceHealth[];
};

export type TradeHealthResponse = {
  checkedAt: string;
  sources: TradeSourceHealth[];
};

export const TRADE_SOURCES: Array<{
  id: TradeSourceId;
  labelFa: string;
  needsKey: boolean;
  keyEnv?: keyof TradeKeys;
  keyName?: string;
}> = [
  { id: "tgju", labelFa: "TGJU", needsKey: false },
  { id: "brsapi", labelFa: "BrsApi", needsKey: true, keyEnv: "brsapi", keyName: "BRSAPI_KEY" },
  { id: "tindex", labelFa: "Tindex", needsKey: true, keyEnv: "tindex", keyName: "TINDEX_KEY" },
  { id: "wallex", labelFa: "Wallex", needsKey: false, keyEnv: "wallex", keyName: "WALLEX_KEY" },
  { id: "okx", labelFa: "OKX", needsKey: false, keyEnv: "okx", keyName: "OKX_API_KEY" },
  { id: "coingecko", labelFa: "CoinGecko", needsKey: false, keyEnv: "coingecko", keyName: "COINGECKO_API_KEY" },
  { id: "yahoo", labelFa: "Yahoo Finance", needsKey: false },
];

export const SOURCE_IDS: TradeSourceId[] = TRADE_SOURCES.map(source => source.id);

export const TRADE_ITEMS: Array<{ id: TradeItemId; labelFa: string; unit: TradeUnit }> = [
  { id: "usd_irt", labelFa: "دلار آمریکا", unit: "IRR" },
  { id: "eur_irt", labelFa: "یورو", unit: "IRR" },
  { id: "gold18_irt", labelFa: "طلای ۱۸ عیار (هر گرم)", unit: "IRR" },
  { id: "gold24_irt", labelFa: "طلای ۲۴ عیار (هر گرم)", unit: "IRR" },
  { id: "coin_emami_irt", labelFa: "سکه امامی", unit: "IRR" },
  { id: "gold_ounce_usd", labelFa: "انس جهانی طلا", unit: "USD" },
  { id: "btc_usd", labelFa: "بیت‌کوین", unit: "USD" },
  { id: "eth_usd", labelFa: "اتریوم", unit: "USD" },
  { id: "doge_usd", labelFa: "دوج‌کوین", unit: "USD" },
];

export function itemLabel(id: TradeItemId): string {
  return TRADE_ITEMS.find(item => item.id === id)?.labelFa ?? id;
}

export function itemUnit(id: TradeItemId): TradeUnit {
  return TRADE_ITEMS.find(item => item.id === id)?.unit ?? "USD";
}

export function sourceLabel(id: TradeSourceId): string {
  return TRADE_SOURCES.find(source => source.id === id)?.labelFa ?? id;
}

/** Which source is preferred for an item, in order. Later sources are fallbacks. */
export const ITEM_CANDIDATES: Record<TradeItemId, TradeSourceId[]> = {
  usd_irt: ["tgju", "tindex", "brsapi"],
  eur_irt: ["tgju", "tindex", "brsapi"],
  gold18_irt: ["tgju", "tindex", "brsapi"],
  gold24_irt: ["tgju", "tindex", "brsapi"],
  coin_emami_irt: ["tgju", "tindex", "brsapi"],
  gold_ounce_usd: ["yahoo", "tindex"],
  btc_usd: ["okx", "coingecko", "wallex", "tgju", "tindex"],
  eth_usd: ["okx", "coingecko", "wallex", "tgju", "tindex"],
  doge_usd: ["okx", "coingecko", "wallex", "tgju", "tindex"],
};

/** Tindex free plan allows only 300 requests a day; keep its cache five minutes long. */
export const TRADE_SOURCE_CACHE_TTL_MS: Partial<Record<TradeSourceId, number>> = {
  tindex: 5 * 60_000,
};
