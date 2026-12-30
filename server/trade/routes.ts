import type { Hono } from "hono";
import type { AppEnv } from "../env";
import { ApiError, allow, clientIp, readBody, requireMember } from "../lib/api";
import { createServiceRoleClient } from "../supabase";
import { getTradeService, type TradeService } from "./service";
import { TradeAssistantError, runTradeAssistant } from "./assistant";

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

  // Text assistant: the model receives prices only through the get_trade_prices tool.
  app.post("/api/v1/trade/ask", async c => {
    const session = await requireMember(c);
    allow(c, `trade-ask:${session.user.id}`, { limit: 20, windowMs: 60_000 });
    const body = await readBody(c);
    const question = typeof body?.question === "string" ? body.question.trim().slice(0, 500) : "";
    if (!question) throw new ApiError(400, "EMPTY_QUESTION", {}, { message: "سؤال خالی است." });
    const svc = createServiceRoleClient();
    if (!svc) throw new ApiError(503, "SERVER_NOT_CONFIGURED", {}, { message: "سرور برای پاسخ‌گویی تنظیم نشده است." });
    try {
      const result = await runTradeAssistant({ svc, question, service: service() });
      return c.json(result);
    } catch (error) {
      if (error instanceof TradeAssistantError) {
        throw new ApiError(error.status, error.code, {}, { message: error.message });
      }
      throw error;
    }
  });
}
