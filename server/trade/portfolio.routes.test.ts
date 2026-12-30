import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Portfolio routes with the real Hono handlers and an in-memory RLS-like table. Only the auth
 * session is replaced, so the route validation, owner scoping and money math run for real.
 */
const USER_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_USER = "22222222-2222-4222-8222-222222222222";

type Row = Record<string, unknown>;
const fake = vi.hoisted(() => ({
  rows: [] as Row[],
  userId: "11111111-1111-4111-8111-111111111111",
  fail: null as { code?: string; message?: string } | null,
}));

vi.mock("../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/api")>();
  return {
    ...actual,
    requireMember: async () => ({ user: { id: fake.userId }, client: makeClient() }),
  };
});

vi.mock("../supabase", () => ({
  createServiceRoleClient: () => makeClient(),
}));

let lastUpsert: Row | null = null;

function makeClient() {
  const api = {
    from: (_table: string) => new Query(),
  };
  return api;
}

class Query {
  private op: "select" | "upsert" | "delete" = "select";
  private payload: Row | null = null;
  private filters: Array<(row: Row) => boolean> = [];
  private mode: "many" | "single" | "maybe" = "many";
  private orderBy: { column: string; ascending: boolean } | null = null;

  select(_columns?: string) {
    return this;
  }
  order(column: string, options?: { ascending?: boolean }) {
    this.orderBy = { column, ascending: options?.ascending !== false };
    return this;
  }
  eq(column: string, value: unknown) {
    this.filters.push(row => row[column] === value);
    return this;
  }
  upsert(payload: Row, _options?: { onConflict?: string }) {
    this.op = "upsert";
    this.payload = payload;
    lastUpsert = payload;
    return this;
  }
  delete() {
    this.op = "delete";
    return this;
  }
  single() {
    this.mode = "single";
    return this;
  }
  maybeSingle() {
    this.mode = "maybe";
    return this;
  }
  then<T>(onfulfilled?: ((value: { data: unknown; error: unknown }) => T) | null, onrejected?: ((reason: unknown) => T) | null) {
    return Promise.resolve(this.run()).then(onfulfilled, onrejected);
  }
  private run(): { data: unknown; error: unknown } {
    if (fake.fail) return { data: null, error: fake.fail };
    if (this.op === "upsert") {
      const payload = this.payload ?? {};
      const existing = fake.rows.find(row => row.owner_id === payload.owner_id && row.asset_id === payload.asset_id);
      if (existing) {
        Object.assign(existing, payload);
        return { data: this.mode === "many" ? [existing] : { ...existing }, error: null };
      }
      const created = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...payload };
      fake.rows.push(created);
      return { data: this.mode === "many" ? [created] : { ...created }, error: null };
    }
    if (this.op === "delete") {
      const match = fake.rows.find(row => this.filters.every(filter => filter(row)));
      if (match) fake.rows = fake.rows.filter(row => row !== match);
      return { data: match ? { ...match } : null, error: null };
    }
    let rows = fake.rows.filter(row => this.filters.every(filter => filter(row))).map(row => ({ ...row }));
    if (this.orderBy) rows.sort((a, b) => String(a[this.orderBy!.column]).localeCompare(String(b[this.orderBy!.column])) * (this.orderBy!.ascending ? 1 : -1));
    if (this.mode === "single" || this.mode === "maybe") return { data: rows[0] ?? null, error: null };
    return { data: rows, error: null };
  }
}

import { Hono } from "hono";
import type { AppEnv } from "../env";
import { ApiError } from "../lib/api";
import { registerTradeRoutes } from "./routes";
import type { TradeService } from "./service";
import type { TradePricesResponse, TradeSourceHealth } from "./types";

const HEALTH: TradeSourceHealth = {
  source: "tgju", labelFa: "TGJU", status: "ok", hasKey: false, needsKey: false,
  keyName: null, lastAnsweredAt: "2026-12-29T08:30:00.000Z", lastCheckedAt: "2026-12-29T08:30:00.000Z", errorFa: null,
};
const PRICES: TradePricesResponse = {
  fetchedAt: "2026-12-29T08:30:00.000Z",
  items: [
    { id: "usd_irt", labelFa: "دلار آمریکا", value: 2_907_000, unit: "IRR", changePercent: 1.2, updatedAt: "2026-12-29T08:30:00.000Z", source: "tgju", sourceLabel: "TGJU", errorFa: null },
    { id: "gold18_irt", labelFa: "طلای ۱۸ عیار (هر گرم)", value: 252_124_000, unit: "IRR", changePercent: 0.4, updatedAt: "2026-12-29T08:30:00.000Z", source: "tgju", sourceLabel: "TGJU", errorFa: null },
  ],
  sources: [HEALTH],
};
const fakeService: TradeService = {
  cacheTtlMs: 30_000,
  source: vi.fn(),
  health: async () => ({ checkedAt: PRICES.fetchedAt, sources: PRICES.sources }),
  prices: async () => PRICES,
};

const app = new Hono<AppEnv>();
app.onError((error, c) => {
  if (error instanceof ApiError) {
    for (const [key, value] of Object.entries(error.headers)) c.header(key, value);
    return c.json({ error: error.code, ...error.extra }, error.status as 400);
  }
  return c.json({ error: "INTERNAL" }, 500);
});
registerTradeRoutes(app, fakeService);

function post(body: unknown) {
  return app.request("/api/v1/trade/portfolio", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("portfolio API with the signed-in member", () => {
  beforeEach(() => {
    fake.rows = [];
    fake.userId = USER_ID;
    fake.fail = null;
    lastUpsert = null;
  });

  it("starts empty, validates input with Persian messages, then saves a holding for the same owner", async () => {
    const empty = await app.request("/api/v1/trade/portfolio");
    expect(empty.status).toBe(200);
    expect(await empty.json()).toMatchObject({ holdings: [], summary: { holdingsCount: 0 } });

    const invalid = await post({ assetId: "usd_irt", quantity: 0, avgBuyPrice: 10 });
    expect(invalid.status).toBe(400);
    const invalidBody = (await invalid.json()) as { error: string; message: string };
    expect(invalidBody.error).toBe("INVALID_HOLDING");
    expect(invalidBody.message).toContain("مقدار");

    const saved = await post({ assetId: "usd_irt", quantity: 100, avgBuyPrice: 2_500_000, buyDate: "2026-01-15" });
    expect(saved.status).toBe(201);
    const savedBody = (await saved.json()) as {
      holding: { id: string; currentPrice: number; costBasis: number; currentValue: number; pnl: number; pnlPercent: number; breakEvenPrice: number; alertLevel: string; suggestionFa: string };
    };
    expect(lastUpsert?.owner_id).toBe(USER_ID);
    expect(lastUpsert?.asset_id).toBe("usd_irt");
    expect(savedBody.holding.currentPrice).toBe(2_907_000);
    expect(savedBody.holding.costBasis).toBe(250_000_000);
    expect(savedBody.holding.currentValue).toBe(290_700_000);
    expect(savedBody.holding.pnl).toBe(40_700_000);
    expect(savedBody.holding.pnlPercent).toBeCloseTo(16.28, 2);
    expect(savedBody.holding.breakEvenPrice).toBe(2_500_000);
    expect(savedBody.holding.alertLevel).toBe("gain");
    expect(savedBody.holding.suggestionFa).toContain("فروش");
    expect(fake.rows).toHaveLength(1);

    // Saving the same asset again updates the same row instead of adding a second one.
    const updated = await post({ assetId: "usd_irt", quantity: 50, avgBuyPrice: 2_600_000, buyDate: "2026-01-15" });
    expect(updated.status).toBe(201);
    expect(fake.rows).toHaveLength(1);

    const list = await app.request("/api/v1/trade/portfolio");
    expect(list.status).toBe(200);
    const listBody = (await list.json()) as { holdings: Array<{ id: string; quantity: number; currentPrice: number }>; summary: { byUnit: { IRR?: { currentValue: number } } }; fetchedAt: string };
    expect(listBody.holdings).toHaveLength(1);
    expect(listBody.holdings[0].quantity).toBe(50);
    expect(listBody.holdings[0].currentPrice).toBe(2_907_000);
    expect(listBody.summary.byUnit.IRR?.currentValue).toBe(145_350_000);
    expect(listBody.fetchedAt).toBe(PRICES.fetchedAt);
  });

  it("never lets one member read or delete another member's holding", async () => {
    await post({ assetId: "gold18_irt", quantity: 2, avgBuyPrice: 300_000_000, buyDate: "2026-02-01" });
    const id = String(fake.rows[0].id);
    expect(fake.rows[0].owner_id).toBe(USER_ID);

    // Another member sees an empty list: the filter is by the session's owner id.
    fake.userId = OTHER_USER;
    const otherList = await app.request("/api/v1/trade/portfolio");
    expect(((await otherList.json()) as { holdings: unknown[] }).holdings).toEqual([]);
    const foreignDelete = await app.request(`/api/v1/trade/portfolio/${id}`, { method: "DELETE" });
    expect(foreignDelete.status).toBe(404);
    expect(fake.rows).toHaveLength(1);

    fake.userId = USER_ID;
    const list = await app.request("/api/v1/trade/portfolio");
    const body = (await list.json()) as { holdings: Array<{ id: string; alertLevel: string; pnl: number }> };
    expect(body.holdings).toHaveLength(1);
    expect(body.holdings[0].pnl).toBeLessThan(0);
    expect(body.holdings[0].alertLevel).toBe("loss");

    const removed = await app.request(`/api/v1/trade/portfolio/${id}`, { method: "DELETE" });
    expect(removed.status).toBe(200);
    expect(await removed.json()).toEqual({ deleted: true, id });
    expect(fake.rows).toHaveLength(0);

    const secondDelete = await app.request(`/api/v1/trade/portfolio/${id}`, { method: "DELETE" });
    expect(secondDelete.status).toBe(404);
    const badId = await app.request("/api/v1/trade/portfolio/not-a-uuid", { method: "DELETE" });
    expect(badId.status).toBe(400);
  });

  it("shows a clear Persian message when the portfolio table is missing", async () => {
    fake.fail = { code: "42P01", message: 'relation "trade_portfolios" does not exist' };
    const list = await app.request("/api/v1/trade/portfolio");
    expect(list.status).toBe(503);
    const body = (await list.json()) as { error: string; message: string };
    expect(body.error).toBe("PORTFOLIO_TABLE_MISSING");
    expect(body.message).toContain("جدول پرتفوی");
    expect(body.message).toContain("migration");

    const save = await post({ assetId: "usd_irt", quantity: 1, avgBuyPrice: 1 });
    expect(save.status).toBe(503);
    expect(((await save.json()) as { message: string }).message).toContain("جدول پرتفوی");
  });
});
