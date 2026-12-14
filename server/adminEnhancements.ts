import type { Hono } from "hono";
import type { AppEnv } from "./env";
import { isUuid, readBody, requireAdmin } from "./lib/api";
import {
  discoverProviderModels,
  testProviderConnection,
} from "./providerDiscovery";

function nullableNonNegativeInteger(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= 0 ? number : null;
}

function nullableNonNegativeNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

function validTimezone(value: unknown): string {
  const candidate =
    typeof value === "string" && value.trim()
      ? value.trim().slice(0, 64)
      : "Asia/Tehran";
  try {
    Intl.DateTimeFormat("en-US", { timeZone: candidate });
    return candidate;
  } catch {
    return "Asia/Tehran";
  }
}

export function registerAdminEnhancementRoutes(app: Hono<AppEnv>): void {
  app.post("/api/admin/providers/:id/test", async (c) => {
    const auth = await requireAdmin(c);
    const id = c.req.param("id");
    if (!isUuid(id)) {
      return c.json({ error: "INVALID_PROVIDER" }, 400);
    }

    const result = await testProviderConnection(id);
    await auth.client.from("audit_logs").insert({
      actor_id: auth.user.id,
      action: "admin.provider.test",
      metadata: {
        provider_id: id,
        ok: result.ok,
        status: result.status,
        error: result.error,
      },
    });

    return c.json(
      result,
      result.ok
        ? 200
        : result.error === "PROVIDER_NOT_FOUND"
          ? 404
          : result.error === "NO_READABLE_KEY"
            ? 409
            : 502,
    );
  });

  app.post("/api/admin/providers/:id/discover", async (c) => {
    const auth = await requireAdmin(c);
    const id = c.req.param("id");
    if (!isUuid(id)) {
      return c.json({ error: "INVALID_PROVIDER" }, 400);
    }

    const result = await discoverProviderModels(id);
    await auth.client.from("audit_logs").insert({
      actor_id: auth.user.id,
      action: "admin.provider.discover",
      metadata: {
        provider_id: id,
        discovered: result.discovered,
        auto_chat_model: result.autoChatModel,
        error: result.error,
      },
    });

    return c.json(result, result.error ? 502 : 200);
  });

  app.get("/api/admin/members/:id/quota", async (c) => {
    const auth = await requireAdmin(c);
    const id = c.req.param("id");
    if (!isUuid(id)) {
      return c.json({ error: "INVALID_MEMBER" }, 400);
    }

    const { data, error } = await auth.client
      .from("user_quotas")
      .select("*")
      .eq("owner_id", id)
      .maybeSingle();

    if (error) {
      return c.json({ error: "QUOTA_READ_FAILED", detail: error.message }, 502);
    }

    return c.json({ quota: data ?? null });
  });

  app.put("/api/admin/members/:id/quota", async (c) => {
    const auth = await requireAdmin(c);
    const id = c.req.param("id");
    if (!isUuid(id)) {
      return c.json({ error: "INVALID_MEMBER" }, 400);
    }

    const body = await readBody(c);
    const resetHour = Number(body.resetHour ?? 0);
    if (!Number.isInteger(resetHour) || resetHour < 0 || resetHour > 23) {
      return c.json({ error: "INVALID_RESET_HOUR" }, 400);
    }

    const row = {
      owner_id: id,
      daily_message_limit: nullableNonNegativeInteger(body.dailyMessageLimit),
      daily_token_limit: nullableNonNegativeInteger(body.dailyTokenLimit),
      monthly_token_limit: nullableNonNegativeInteger(body.monthlyTokenLimit),
      daily_credit_limit: nullableNonNegativeNumber(body.dailyCreditLimit),
      monthly_credit_limit: nullableNonNegativeNumber(body.monthlyCreditLimit),
      reset_hour: resetHour,
      timezone: validTimezone(body.timezone),
      bypass: body.bypass === true,
      updated_by: auth.user.id,
      updated_at: new Date().toISOString(),
    };

    const { error } = await auth.client
      .from("user_quotas")
      .upsert(row, { onConflict: "owner_id" });

    if (error) {
      // The database message helps the owner fix a missing table or policy.
      return c.json({ error: "QUOTA_SAVE_FAILED", detail: error.message }, 502);
    }

    await auth.client.from("audit_logs").insert({
      actor_id: auth.user.id,
      subject_user_id: id,
      action: "admin.quota.update",
      metadata: {
        daily_token_limit: row.daily_token_limit,
        monthly_token_limit: row.monthly_token_limit,
        daily_credit_limit: row.daily_credit_limit,
        monthly_credit_limit: row.monthly_credit_limit,
        reset_hour: row.reset_hour,
        timezone: row.timezone,
        bypass: row.bypass,
      },
    });

    return c.json({ ok: true, quota: row });
  });
}
