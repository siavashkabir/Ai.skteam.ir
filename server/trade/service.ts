import {
  ITEM_CANDIDATES,
  SOURCE_IDS,
  TRADE_ITEMS,
  TRADE_SOURCE_CACHE_TTL_MS,
  TRADE_SOURCES,
  type TradeHealthResponse,
  type TradeItemResult,
  type TradeKeys,
  type TradePricesResponse,
  type TradeSourceHealth,
  type TradeSourceId,
  type TradeSourceSnapshot,
  type TradeSourceStatus,
} from "./types";
import { MissingKeyError, QuotaError, SourceError, SOURCE_FETCHERS } from "./sources";
import { tindexApiUrlFromEnv, tradeKeysFromEnv } from "./keys";

/** Never call an external source more often than every 30 seconds. */
export const MIN_TRADE_CACHE_TTL_MS = 30_000;
export const DEFAULT_TRADE_TIMEOUT_MS = 8_000;

export type TradeServiceOptions = {
  fetchImpl?: typeof fetch;
  getKeys?: () => TradeKeys;
  getTindexUrl?: () => string;
  now?: () => number;
  cacheTtlMs?: number;
  timeoutMs?: number;
};

export type TradeService = {
  readonly cacheTtlMs: number;
  source(id: TradeSourceId): Promise<TradeSourceSnapshot>;
  health(): Promise<TradeHealthResponse>;
  prices(): Promise<TradePricesResponse>;
};

type StoredState = {
  status: TradeSourceStatus;
  lastAnsweredAt: string | null;
  lastCheckedAt: string | null;
  errorFa: string | null;
};

type CachedSnapshot = {
  expiresAt: number;
  snapshot: TradeSourceSnapshot;
};

function newState(): StoredState {
  return { status: "not_checked", lastAnsweredAt: null, lastCheckedAt: null, errorFa: null };
}

function errorDetails(error: unknown): { status: TradeSourceStatus; errorFa: string } {
  if (error instanceof MissingKeyError) return { status: "missing_key", errorFa: error.message };
  if (error instanceof QuotaError) return { status: "quota", errorFa: error.message };
  if (error instanceof SourceError) return { status: "error", errorFa: error.message };
  if (error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError")) {
    return { status: "error", errorFa: "زمان پاسخ منبع تمام شد." };
  }
  return { status: "error", errorFa: "ارتباط با منبع برقرار نشد." };
}

function sourceMeta(id: TradeSourceId) {
  const meta = TRADE_SOURCES.find(source => source.id === id);
  if (!meta) throw new Error(`unknown trade source: ${id}`);
  return meta;
}

export function createTradeService(options: TradeServiceOptions = {}): TradeService {
  const fetchImpl = options.fetchImpl ?? fetch;
  const getKeys = options.getKeys ?? tradeKeysFromEnv;
  const getTindexUrl = options.getTindexUrl ?? tindexApiUrlFromEnv;
  const now = options.now ?? Date.now;
  const timeoutMs = Math.max(1_000, options.timeoutMs ?? DEFAULT_TRADE_TIMEOUT_MS);
  const cacheTtlMs = Math.max(MIN_TRADE_CACHE_TTL_MS, options.cacheTtlMs ?? MIN_TRADE_CACHE_TTL_MS);
  const cache = new Map<TradeSourceId, CachedSnapshot>();
  const state = new Map<TradeSourceId, StoredState>(SOURCE_IDS.map(id => [id, newState()]));

  function healthOf(id: TradeSourceId, keys: TradeKeys): TradeSourceHealth {
    const meta = sourceMeta(id);
    const stored = state.get(id)!;
    const hasKey = Boolean(meta.keyEnv && keys[meta.keyEnv]?.trim());
    return {
      source: id,
      labelFa: meta.labelFa,
      status: stored.status,
      hasKey,
      needsKey: meta.needsKey,
      keyName: meta.keyName ?? null,
      lastAnsweredAt: stored.lastAnsweredAt,
      lastCheckedAt: stored.lastCheckedAt,
      errorFa: stored.errorFa,
    };
  }

  async function refresh(id: TradeSourceId): Promise<TradeSourceSnapshot> {
    const timestamp = now();
    const cached = cache.get(id);
    if (cached && timestamp < cached.expiresAt) {
      return { ...cached.snapshot, fromCache: true };
    }
    const meta = sourceMeta(id);
    const keys = getKeys();
    const nowIso = new Date(timestamp).toISOString();
    const stored = state.get(id)!;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let quotes: TradeSourceSnapshot["quotes"] = [];
    let status: TradeSourceStatus = "ok";
    let errorFa: string | null = null;
    try {
      if (meta.needsKey && meta.keyEnv && !keys[meta.keyEnv]?.trim()) {
        throw new MissingKeyError(`کلید ${meta.keyName ?? meta.keyEnv} ثبت نشده است.`);
      }
      quotes = await SOURCE_FETCHERS[id]({
        fetchImpl,
        keys,
        signal: controller.signal,
        nowIso,
        tindexUrl: getTindexUrl(),
      });
      if (!quotes || quotes.length === 0) throw new SourceError("منبع قیمت معتبری برنگرداند.");
    } catch (error) {
      const details = errorDetails(error);
      status = details.status;
      errorFa = details.errorFa;
      quotes = [];
    } finally {
      clearTimeout(timer);
    }
    stored.status = status;
    stored.lastCheckedAt = nowIso;
    if (status === "ok") {
      stored.lastAnsweredAt = nowIso;
      stored.errorFa = null;
    } else {
      stored.errorFa = errorFa;
    }
    const health = healthOf(id, keys);
    const snapshot: TradeSourceSnapshot = {
      source: id,
      labelFa: meta.labelFa,
      health,
      quotes,
      fromCache: false,
    };
    const sourceTtl = Math.max(cacheTtlMs, TRADE_SOURCE_CACHE_TTL_MS[id] ?? 0);
    cache.set(id, { expiresAt: timestamp + sourceTtl, snapshot });
    return snapshot;
  }

  async function allSnapshots(): Promise<TradeSourceSnapshot[]> {
    return Promise.all(SOURCE_IDS.map(id => refresh(id)));
  }

  return {
    cacheTtlMs,
    source: refresh,
    async health() {
      const snapshots = await allSnapshots();
      return {
        checkedAt: new Date(now()).toISOString(),
        sources: snapshots.map(snapshot => snapshot.health),
      };
    },
    async prices() {
      const snapshots = await allSnapshots();
      const bySource = new Map(snapshots.map(snapshot => [snapshot.source, snapshot]));
      const items: TradeItemResult[] = TRADE_ITEMS.map(item => {
        const candidates = ITEM_CANDIDATES[item.id] ?? [];
        for (const sourceId of candidates) {
          const found = bySource.get(sourceId)?.quotes.find(quote => quote.item === item.id);
          if (found && Number.isFinite(found.value) && found.value > 0) {
            return {
              id: item.id,
              labelFa: item.labelFa,
              value: found.value,
              unit: item.unit,
              changePercent: found.changePercent,
              updatedAt: found.updatedAt,
              source: found.source,
              sourceLabel: found.sourceLabel,
              errorFa: null,
            };
          }
        }
        const reasons = [...new Set(candidates
          .map(sourceId => bySource.get(sourceId)?.health.errorFa)
          .filter((value): value is string => Boolean(value)))];
        return {
          id: item.id,
          labelFa: item.labelFa,
          value: null,
          unit: item.unit,
          changePercent: null,
          updatedAt: null,
          source: null,
          sourceLabel: null,
          errorFa: reasons.length > 0
            ? `قیمت ${item.labelFa} در دسترس نیست: ${reasons.join("؛ ")}`
            : `قیمت ${item.labelFa} از منابع فعلی در دسترس نیست.`,
        };
      });
      return {
        fetchedAt: new Date(now()).toISOString(),
        items,
        sources: snapshots.map(snapshot => snapshot.health),
      };
    },
  };
}

let defaultService: TradeService | null = null;

/** One shared cache per Worker isolate (and per Node process). */
export function getTradeService(): TradeService {
  if (!defaultService) defaultService = createTradeService();
  return defaultService;
}

/** Test hook: drop the shared cache and its last-answer times. */
export function resetTradeService(): void {
  defaultService = null;
}
