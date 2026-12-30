import type { SupabaseClient } from "@supabase/supabase-js";
import { TRADE_ITEMS, type TradeItemId, type TradePricesResponse } from "./types";
import {
  evaluatePortfolio,
  type HoldingInput,
  type PortfolioEvaluation,
  type PortfolioHolding,
} from "./portfolio";

export type PortfolioStoreResult<T> = { ok: true; value: T } | { ok: false; errorFa: string; code: string };

function messageOf(error: unknown): string {
  if (!error) return "";
  if (typeof error === "string") return error;
  const record = error as { message?: unknown; code?: unknown; details?: unknown };
  return [record.message, record.details, record.code].filter(Boolean).map(String).join(" ");
}

function readError(error: unknown): { code: string; errorFa: string } {
  const text = messageOf(error);
  if (/42P01|does not exist|schema cache/i.test(text)) {
    return { code: "PORTFOLIO_TABLE_MISSING", errorFa: "جدول پرتفوی در دیتابیس ساخته نشده است؛ مدیر باید migration را اجرا کند." };
  }
  if (/row-level security|permission denied|rls/i.test(text)) {
    return { code: "PORTFOLIO_FORBIDDEN", errorFa: "دسترسی به پرتفوی شخصی رد شد." };
  }
  return { code: "PORTFOLIO_READ_FAILED", errorFa: "خواندن پرتفوی انجام نشد؛ دوباره تلاش کن." };
}

function toNumber(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function holdingFromRow(raw: unknown): PortfolioHolding | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const assetId = String(row.asset_id ?? "");
  if (!TRADE_ITEMS.some(item => item.id === assetId)) return null;
  const quantity = toNumber(row.quantity);
  const avgBuyPrice = toNumber(row.avg_buy_price);
  if (!(quantity > 0) || !(avgBuyPrice > 0)) return null;
  const buyDateRaw = row.buy_date ?? row.created_at;
  const buyDate = typeof buyDateRaw === "string" ? buyDateRaw.slice(0, 10) : new Date().toISOString().slice(0, 10);
  return {
    id: row.id ? String(row.id) : undefined,
    assetId: assetId as TradeItemId,
    quantity,
    avgBuyPrice,
    buyDate,
    createdAt: typeof row.created_at === "string" ? row.created_at : undefined,
    updatedAt: typeof row.updated_at === "string" ? row.updated_at : undefined,
  };
}

/** Reads only this owner's rows. The route passes the member's RLS client; the assistant passes the server client with the same owner filter. */
export async function listHoldings(client: SupabaseClient, userId: string): Promise<PortfolioStoreResult<PortfolioHolding[]>> {
  try {
    const { data, error } = await client
      .from("trade_portfolios")
      .select("id,asset_id,quantity,avg_buy_price,buy_date,created_at,updated_at")
      .eq("owner_id", userId)
      .order("created_at", { ascending: true });
    if (error) return { ok: false, ...readError(error) };
    const holdings = (Array.isArray(data) ? data : [])
      .map(holdingFromRow)
      .filter((holding): holding is PortfolioHolding => holding !== null);
    return { ok: true, value: holdings };
  } catch (error) {
    return { ok: false, ...readError(error) };
  }
}

export async function saveHolding(client: SupabaseClient, userId: string, input: HoldingInput): Promise<PortfolioStoreResult<PortfolioHolding>> {
  try {
    const nowIso = new Date().toISOString();
    const { data, error } = await client
      .from("trade_portfolios")
      .upsert({
        owner_id: userId,
        asset_id: input.assetId,
        quantity: input.quantity,
        avg_buy_price: input.avgBuyPrice,
        buy_date: input.buyDate,
        updated_at: nowIso,
      }, { onConflict: "owner_id,asset_id" })
      .select("id,asset_id,quantity,avg_buy_price,buy_date,created_at,updated_at")
      .single();
    if (error) {
      const read = readError(error);
      return read.code === "PORTFOLIO_TABLE_MISSING" ? { ok: false, ...read } : { ok: false, code: "PORTFOLIO_SAVE_FAILED", errorFa: "ذخیرهٔ دارایی در پرتفوی انجام نشد؛ دوباره تلاش کن." };
    }
    const holding = holdingFromRow(data);
    if (!holding) return { ok: false, code: "PORTFOLIO_SAVE_FAILED", errorFa: "ذخیرهٔ دارایی در پرتفوی انجام نشد." };
    return { ok: true, value: holding };
  } catch (error) {
    const read = readError(error);
    return read.code === "PORTFOLIO_TABLE_MISSING" ? { ok: false, ...read } : { ok: false, code: "PORTFOLIO_SAVE_FAILED", errorFa: "ذخیرهٔ دارایی در پرتفوی انجام نشد؛ دوباره تلاش کن." };
  }
}

export async function deleteHolding(client: SupabaseClient, userId: string, id: string): Promise<PortfolioStoreResult<{ id: string }>> {
  try {
    const { data, error } = await client
      .from("trade_portfolios")
      .delete()
      .eq("id", id)
      .eq("owner_id", userId)
      .select("id")
      .maybeSingle();
    if (error) return { ok: false, ...readError(error) };
    if (!data) return { ok: false, code: "PORTFOLIO_NOT_FOUND", errorFa: "این دارایی در پرتفوی تو پیدا نشد." };
    return { ok: true, value: { id } };
  } catch (error) {
    return { ok: false, ...readError(error) };
  }
}

export async function loadPortfolioEvaluation(
  client: SupabaseClient,
  userId: string,
  prices: TradePricesResponse,
): Promise<PortfolioStoreResult<PortfolioEvaluation>> {
  const holdings = await listHoldings(client, userId);
  if (!holdings.ok) return holdings;
  return { ok: true, value: evaluatePortfolio(holdings.value, prices) };
}
