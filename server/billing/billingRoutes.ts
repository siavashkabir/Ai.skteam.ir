import type { Hono } from "hono";
import type { AppEnv } from "../env";
import { isUuid, readBody, requireAdmin, requireUser } from "../lib/api";
import { CREDIT_PACKAGES, getCreditPackage } from "./catalog";
import { writeAuditEvent } from "../audit/audit";
import { createServiceRoleClient } from "../supabase";

function text(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const result = value.trim();
  return result ? result.slice(0, max) : null;
}

export function registerBillingRoutes(app: Hono<AppEnv>): void {
  app.get("/api/billing/packages", async (c) => {
    return c.json({ packages: CREDIT_PACKAGES.filter((item) => item.enabled) });
  });

  // One balance for the whole panel. It comes from the same ledger the chat charges, so the
  // sidebar, the usage card and the ledger can never show three different numbers.
  app.get("/api/billing/account", async (c) => {
    const auth = await requireUser(c);
    const svc = createServiceRoleClient();
    const [{ data: balance }, { data: ledger }, { data: reserved }] = await Promise.all([
      svc ? svc.rpc("credit_balance", { p_owner: auth.user.id }) : Promise.resolve({ data: null }),
      auth.client
        .from("credits_ledger")
        .select("id,kind,amount,note,created_at")
        .eq("owner_id", auth.user.id)
        .order("created_at", { ascending: false })
        .limit(50),
      auth.client.from("credit_reservations").select("amount").eq("owner_id", auth.user.id).eq("status", "active"),
    ]);
    const total = balance === null || balance === undefined ? 0 : Number(balance);
    const held = (reserved ?? []).reduce((sum, row) => sum + Number((row as { amount: number }).amount ?? 0), 0);

    return c.json({
      account: {
        owner_id: auth.user.id,
        balance: total,
        reserved: held,
        lifetime_purchased: 0,
        lifetime_consumed: 0,
        currency: "CREDIT",
      },
      ledger: ledger ?? [],
    });
  });

  // The member order list and the admin list read the same table, so a new order is never lost.
  app.get("/api/billing/orders", async (c) => {
    const auth = await requireUser(c);
    const { data, error } = await auth.client
      .from("orders")
      .select("id,status,package_code,credits,amount_minor,currency,created_at")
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

    // One pending order per package is enough: a double tap must not create two orders.
    const { data: existing } = await auth.client
      .from("orders")
      .select("id,status,package_code,credits,amount_minor,currency,created_at")
      .eq("owner_id", auth.user.id)
      .eq("package_code", selected.code)
      .eq("status", "pending")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    let finalOrder = existing;
    if (!finalOrder) {
      const { data: order, error } = await auth.client
        .from("orders")
        .insert({
          owner_id: auth.user.id,
          package_code: selected.code,
          credits: selected.credits,
          amount_minor: selected.amountMinor,
          currency: selected.currency,
          status: "pending",
        })
        .select("id,status,package_code,credits,amount_minor,currency,created_at")
        .maybeSingle();
      if (error) {
        return c.json({ error: "ORDER_CREATE_FAILED" }, 502);
      }
      finalOrder = order;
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
