import type { Hono } from "hono";
import type { AppEnv } from "../env";
import { isUuid, readBody, requireAdmin, requireUser } from "../lib/api";
import { CREDIT_PACKAGES, getCreditPackage } from "./catalog";
import { writeAuditEvent } from "../audit/audit";

function text(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const result = value.trim();
  return result ? result.slice(0, max) : null;
}

function randomToken(): string {
  return crypto.randomUUID().replaceAll("-", "") + crypto.randomUUID().replaceAll("-", "");
}

export function registerBillingRoutes(app: Hono<AppEnv>): void {
  app.get("/api/billing/packages", async (c) => {
    return c.json({ packages: CREDIT_PACKAGES.filter((item) => item.enabled) });
  });

  app.get("/api/billing/account", async (c) => {
    const auth = await requireUser(c);
    const [{ data: account }, { data: ledger }] = await Promise.all([
      auth.client.from("credit_accounts").select("*").eq("owner_id", auth.user.id).maybeSingle(),
      auth.client
        .from("credit_ledger")
        .select("*")
        .eq("owner_id", auth.user.id)
        .order("created_at", { ascending: false })
        .limit(50),
    ]);

    return c.json({
      account: account ?? {
        owner_id: auth.user.id,
        balance: 0,
        reserved: 0,
        lifetime_purchased: 0,
        lifetime_consumed: 0,
        currency: "CREDIT",
      },
      ledger: ledger ?? [],
    });
  });

  app.get("/api/billing/orders", async (c) => {
    const auth = await requireUser(c);
    const { data, error } = await auth.client
      .from("payment_orders")
      .select("*")
      .eq("owner_id", auth.user.id)
      .order("created_at", { ascending: false })
      .limit(50);

    if (error) {
      return c.json({ error: "ORDERS_READ_FAILED" }, 502);
    }

    return c.json({ orders: data ?? [] });
  });

  app.post("/api/billing/orders", async (c) => {
    const auth = await requireUser(c);
    const body = await readBody(c);
    const packageCode = text(body.packageCode, 80);
    const idempotencyKey = text(body.idempotencyKey, 200);

    if (!packageCode || !idempotencyKey) {
      return c.json({ error: "PACKAGE_AND_IDEMPOTENCY_REQUIRED" }, 400);
    }

    const selected = getCreditPackage(packageCode);
    if (!selected) {
      return c.json({ error: "PACKAGE_NOT_FOUND" }, 404);
    }

    const callbackToken = randomToken();
    const { data: order, error } = await auth.client
      .from("payment_orders")
      .upsert(
        {
          owner_id: auth.user.id,
          package_code: selected.code,
          credits: selected.credits,
          amount_minor: selected.amountMinor,
          currency: selected.currency,
          gateway: "manual",
          status: "pending",
          callback_token: callbackToken,
          idempotency_key: idempotencyKey,
          metadata: { gatewayConfigured: false },
        },
        { onConflict: "owner_id,idempotency_key", ignoreDuplicates: true },
      )
      .select("*")
      .maybeSingle();

    if (error) {
      return c.json({ error: "ORDER_CREATE_FAILED" }, 502);
    }

    let finalOrder = order;
    if (!finalOrder) {
      const { data: existing } = await auth.client
        .from("payment_orders")
        .select("*")
        .eq("owner_id", auth.user.id)
        .eq("idempotency_key", idempotencyKey)
        .maybeSingle();
      finalOrder = existing;
    }

    if (!finalOrder) {
      return c.json({ error: "ORDER_CREATE_FAILED" }, 502);
    }

    await writeAuditEvent(auth.client, {
      actorId: auth.user.id,
      ownerId: auth.user.id,
      eventType: "billing.order.created",
      resourceType: "payment_order",
      resourceId: finalOrder.id,
      metadata: {
        packageCode: selected.code,
        credits: selected.credits,
        amountMinor: selected.amountMinor,
        gateway: "manual",
      },
    });

    return c.json(
      { order: finalOrder, payment: { configured: false, redirectUrl: null } },
      201,
    );
  });

  app.post("/api/admin/billing/orders/:id/mark-paid", async (c) => {
    const auth = await requireAdmin(c);
    const orderId = c.req.param("id");
    if (!isUuid(orderId)) {
      return c.json({ error: "INVALID_ORDER" }, 400);
    }

    const body = await readBody(c);
    const referenceId = text(body.referenceId, 200) ?? `manual-${crypto.randomUUID()}`;

    const { data, error } = await auth.client.rpc("credit_payment_order", {
      p_order_id: orderId,
      p_reference_id: referenceId,
    });

    if (error) {
      await writeAuditEvent(auth.client, {
        actorId: auth.user.id,
        eventType: "billing.order.mark_paid",
        resourceType: "payment_order",
        resourceId: orderId,
        outcome: "failure",
        metadata: { error: error.message },
      });
      return c.json({ error: "ORDER_CREDIT_FAILED" }, 502);
    }

    await writeAuditEvent(auth.client, {
      actorId: auth.user.id,
      ownerId: data?.owner_id ?? null,
      eventType: "billing.order.mark_paid",
      resourceType: "payment_order",
      resourceId: orderId,
      metadata: { referenceId },
    });

    return c.json({ order: data });
  });

  app.get("/api/admin/audit", async (c) => {
    const auth = await requireAdmin(c);
    const limit = Math.min(200, Math.max(1, Number(c.req.query("limit") ?? 100)));

    let query = auth.client
      .from("audit_events")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(limit);

    const eventType = text(c.req.query("eventType"), 120);
    const actorId = text(c.req.query("actorId"), 64);

    if (eventType) query = query.eq("event_type", eventType);
    if (actorId && isUuid(actorId)) query = query.eq("actor_id", actorId);

    const { data, error } = await query;

    if (error) {
      return c.json({ error: "AUDIT_READ_FAILED" }, 502);
    }

    return c.json({ events: data ?? [] });
  });
}
