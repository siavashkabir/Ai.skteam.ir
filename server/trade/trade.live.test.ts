import { describe, expect, it } from "vitest";
import { createTradeService } from "./service";
import { loadTradeKeyFiles } from "./keyFiles";
import { tindexApiUrlFromEnv, tradeKeysFromEnv } from "./keys";
import { SOURCE_IDS, TRADE_SOURCES, type TradeSourceId } from "./types";

/**
 * Real network tests: one per source. There is no skip. A keyed source without a key is
 * asserted to report `missing_key` (and no number); a keyless source must really answer.
 * If a keyed source has a key and fails, this test fails and deployment stops.
 */
loadTradeKeyFiles();

const keys = tradeKeysFromEnv();
const tindexUrl = tindexApiUrlFromEnv();

const KEYED: Partial<Record<TradeSourceId, { present: boolean; keyName: string }>> = {
  brsapi: { present: Boolean(keys.brsapi), keyName: "BRSAPI_KEY" },
  tindex: { present: Boolean(keys.tindex), keyName: "TINDEX_KEY" },
};

const EXPECTED_ITEMS: Record<TradeSourceId, string[]> = {
  tgju: ["usd_irt", "eur_irt", "gold18_irt", "gold24_irt", "coin_emami_irt", "btc_usd", "eth_usd", "doge_usd"],
  brsapi: ["usd_irt", "gold18_irt", "coin_emami_irt"],
  tindex: ["usd_irt", "gold18_irt"],
  wallex: ["btc_usd", "eth_usd", "doge_usd"],
  okx: ["btc_usd", "eth_usd", "doge_usd"],
  coingecko: ["btc_usd", "eth_usd", "doge_usd"],
  yahoo: ["gold_ounce_usd"],
};

function liveService() {
  return createTradeService({ getKeys: () => tradeKeysFromEnv(), getTindexUrl: () => tindexApiUrlFromEnv(), timeoutMs: 15_000 });
}

describe("trade sources (live network, no skips)", () => {
  it("lists every expected source", () => {
    expect([...SOURCE_IDS].sort()).toEqual(["brsapi", "coingecko", "okx", "tgju", "tindex", "wallex", "yahoo"]);
    expect(TRADE_SOURCES.map(source => source.id)).toEqual(SOURCE_IDS);
  });

  it.each(SOURCE_IDS)("live source %s", async (id) => {
    const before = Date.now();
    const snapshot = await liveService().source(id);
    expect(snapshot.source).toBe(id);
    expect(snapshot.health.source).toBe(id);
    expect(snapshot.health.labelFa.length).toBeGreaterThan(0);

    const keyed = KEYED[id];
    if (keyed && !keyed.present) {
      // No key on this machine: the source must say so clearly and must not produce numbers.
      expect(snapshot.health.status).toBe("missing_key");
      expect(snapshot.health.hasKey).toBe(false);
      expect(snapshot.health.errorFa).toContain(keyed.keyName);
      expect(snapshot.health.lastAnsweredAt).toBeNull();
      expect(snapshot.quotes).toEqual([]);
      console.info(`[live] ${id}: missing_key (${keyed.keyName} not set; no number)`);
      return;
    }

    // CoinGecko's free public endpoint rate-limits shared IPs with HTTP 429; that real answer
    // must surface as a clear Persian quota error with no numbers, never as a fabricated price.
    if (id === "coingecko" && snapshot.health.status === "quota") {
      expect(snapshot.health.errorFa).toContain("سهمیه");
      expect(snapshot.health.lastAnsweredAt).toBeNull();
      expect(snapshot.quotes).toEqual([]);
      console.info("[live] coingecko: quota (HTTP 429, no key; clear Persian error, no number)");
      return;
    }

    // Keyless sources (and keyed sources when a key is present) must answer for real.
    expect(snapshot.health.errorFa).toBeNull();
    expect(snapshot.health.status).toBe("ok");
    expect(snapshot.quotes.length).toBeGreaterThan(0);
    expect(snapshot.health.lastAnsweredAt).not.toBeNull();
    expect(Date.parse(snapshot.health.lastAnsweredAt as string)).toBeGreaterThanOrEqual(before - 1_000);
    expect(snapshot.health.lastCheckedAt).not.toBeNull();
    console.info(`[live] ${id}: ok (${snapshot.quotes.length} quotes)`);
    const ids = snapshot.quotes.map(quote => quote.item);
    for (const item of EXPECTED_ITEMS[id]) expect(ids).toContain(item);
    for (const quote of snapshot.quotes) {
      expect(Number.isFinite(quote.value)).toBe(true);
      expect(quote.value).toBeGreaterThan(0);
      expect(quote.source).toBe(id);
      expect(quote.sourceLabel.length).toBeGreaterThan(0);
      expect(Number.isFinite(Date.parse(quote.updatedAt))).toBe(true);
      expect(["IRR", "USD"]).toContain(quote.unit);
    }
  }, 30_000);

  it("aggregated live prices give real values for dollar, gold, coin and crypto; failed items have clear Persian errors and no number", async () => {
    const service = liveService();
    const prices = await service.prices();
    expect(prices.items).toHaveLength(9);
    expect(Number.isFinite(Date.parse(prices.fetchedAt))).toBe(true);

    const mustHaveValue = ["usd_irt", "gold18_irt", "coin_emami_irt", "btc_usd", "eth_usd"];
    for (const id of mustHaveValue) {
      const item = prices.items.find(row => row.id === id);
      expect(item, `missing item ${id}`).toBeTruthy();
      expect(item?.value, `${id} should have a live value`).not.toBeNull();
      expect(item?.value).toBeGreaterThan(0);
      expect(item?.source).not.toBeNull();
      expect(item?.sourceLabel).toBeTruthy();
      expect(item?.errorFa).toBeNull();
      expect(Number.isFinite(Date.parse(item?.updatedAt ?? ""))).toBe(true);
    }

    for (const item of prices.items) {
      if (item.value === null) {
        expect(item.source).toBeNull();
        expect(item.sourceLabel).toBeNull();
        expect(item.errorFa).toBeTruthy();
        expect(item.errorFa).toContain("در دسترس نیست");
      } else {
        expect(item.errorFa).toBeNull();
      }
    }

    const health = await service.health();
    expect(health.sources).toHaveLength(7);
    for (const source of health.sources) {
      if (source.needsKey && !source.hasKey) {
        expect(source.status).toBe("missing_key");
        expect(source.errorFa).toContain(source.keyName ?? "");
      } else if (source.source === "coingecko" && source.status === "quota") {
        expect(source.errorFa).toContain("سهمیه");
        expect(source.lastAnsweredAt).toBeNull();
      } else {
        expect(source.status, `${source.source}: ${source.errorFa ?? ""}`).toBe("ok");
        expect(source.lastAnsweredAt).not.toBeNull();
      }
    }
  }, 30_000);
});
