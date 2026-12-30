import type { Hono } from "hono";
import type { AppEnv } from "../env";
import { ApiError, allow, clientIp, isUuid, readBody, requireMember } from "../lib/api";
import { createServiceRoleClient } from "../supabase";
import { getTradeService, type TradeService } from "./service";
import { TradeAssistantError, runTradeAssistant } from "./assistant";
import { evaluatePortfolio, validateHoldingInput } from "./portfolio";
import { deleteHolding, listHoldings, saveHolding } from "./portfolioStore";

export function registerTradeRoutes(app: Hono<AppEnv>, injected?: TradeService): void {
  const service = () => injected ?? getTradeService();

  // Public read-only market board. Upstream calls are cached for at least 30 seconds per source.
  app.get("/api/v1/trade/health", async c => {
    allow(c, `trade-health:${clientIp(c)}`, { limit: 60, windowMs: 60_000 });
    return c.json(await service().health());
  });

  app.get("/api/v1/trade/prices", async c => {
    allow(c, `trade-prices:${clientIp(c)}`, { limit: 120, windowMs: 60_000 });
    return c.json(await service().prices());
  });

  // Personal portfolio: every route is scoped to the signed-in member and uses the member's own
  // RLS session for reads and writes, so a member can never touch another member's rows.
  app.get("/api/v1/trade/portfolio", async c => {
    const session = await requireMember(c);
    const holdings = await listHoldings(session.client, session.user.id);
    if (!holdings.ok) throw new ApiError(holdings.code === "PORTFOLIO_TABLE_MISSING" ? 503 : 502, holdings.code, {}, { message: holdings.errorFa });
    const prices = await service().prices();
    const evaluation = evaluatePortfolio(holdings.value, prices);
    return c.json({ ...evaluation, fetchedAt: prices.fetchedAt });
  });

  app.post("/api/v1/trade/portfolio", async c => {
    const session = await requireMember(c);
    allow(c, `trade-portfolio:${session.user.id}`, { limit: 60, windowMs: 60_000 });
    const body = await readBody(c);
    const parsed = validateHoldingInput(body);
    if (!parsed.ok) throw new ApiError(400, "INVALID_HOLDING", {}, { message: parsed.errorFa });
    const saved = await saveHolding(session.client, session.user.id, parsed.value);
    if (!saved.ok) throw new ApiError(saved.code === "PORTFOLIO_TABLE_MISSING" ? 503 : 502, saved.code, {}, { message: saved.errorFa });
    const prices = await service().prices();
    const evaluation = evaluatePortfolio([saved.value], prices);
    return c.json({
      holding: evaluation.holdings[0],
      summary: evaluation.summary,
      fetchedAt: prices.fetchedAt,
    }, 201);
  });

  app.delete("/api/v1/trade/portfolio/:id", async c => {
    const session = await requireMember(c);
    const id = c.req.param("id");
    if (!isUuid(id)) throw new ApiError(400, "INVALID_HOLDING_ID", {}, { message: "شناسهٔ دارایی نامعتبر است." });
    const removed = await deleteHolding(session.client, session.user.id, id);
    if (!removed.ok) throw new ApiError(removed.code === "PORTFOLIO_NOT_FOUND" ? 404 : removed.code === "PORTFOLIO_TABLE_MISSING" ? 503 : 502, removed.code, {}, { message: removed.errorFa });
    return c.json({ deleted: true, id });
  });

  // Text assistant: the model receives prices and the member's own portfolio only through tools.
  app.post("/api/v1/trade/ask", async c => {
    const session = await requireMember(c);
    allow(c, `trade-ask:${session.user.id}`, { limit: 20, windowMs: 60_000 });
    const body = await readBody(c);
    const question = typeof body?.question === "string" ? body.question.trim().slice(0, 500) : "";
    if (!question) throw new ApiError(400, "EMPTY_QUESTION", {}, { message: "سؤال خالی است." });
    const svc = createServiceRoleClient();
    if (!svc) throw new ApiError(503, "SERVER_NOT_CONFIGURED", {}, { message: "سرور برای پاسخ‌گویی تنظیم نشده است." });
    try {
      const result = await runTradeAssistant({ svc, question, service: service(), userId: session.user.id });
      return c.json(result);
    } catch (error) {
      if (error instanceof TradeAssistantError) {
        throw new ApiError(error.status, error.code, {}, { message: error.message });
      }
      throw error;
    }
  });
}
