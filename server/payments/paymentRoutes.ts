import type { Hono } from "hono";
import type { AppEnv } from "../env";
import { env } from "../env";
import { ApiError, isUuid, readBody, requireUser } from "../lib/api";
import { createServiceRoleClient } from "../supabase";
import { writeAuditEvent } from "../audit/audit";
import { getPaymentGateway, publicGatewayStatus } from "./gateways";

function text(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const result = value.trim();
  return result ? result.slice(0, max) : null;
}

function appOrigin(requestUrl: string): string {
  const configured = env.SK_PUBLIC_APP_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");
  return new URL(requestUrl).origin;
}

export function registerPaymentRoutes(app: Hono<AppEnv>): void {
  app.get("/api/payments/gateways", async (c) => {
    await requireUser(c);
    return c.json({ gateways: publicGatewayStatus() });
  });

  app.post("/api/payments/orders/:id/start", async (c) => {
    const auth = await requireUser(c);
    const orderId = c.req.param("id");
    if (!isUuid(orderId)) throw new ApiError(400, "INVALID_ORDER");

    const body = await readBody(c);
    const gatewayName = text(body.gateway, 40) ?? "zarinpal";
    const gateway = getPaymentGateway(gatewayName);
    if (!gateway) throw new ApiError(400, "UNSUPPORTED_GATEWAY");
    if (!gateway.configured()) throw new ApiError(503, "GATEWAY_NOT_CONFIGURED");

    const { data: order, error: orderError } = await auth.client
      .from("payment_orders")
      .select("*")
      .eq("id", orderId)
      .eq("owner_id", auth.user.id)
      .maybeSingle();

    if (orderError) throw new ApiError(502, "ORDER_READ_FAILED");
    if (!order) throw new ApiError(404, "ORDER_NOT_FOUND");
    if (order.status === "paid") return c.json({ order, alreadyPaid: true });
    if (!["pending", "redirected"].includes(order.status)) {
      throw new ApiError(409, "ORDER_NOT_PAYABLE");
    }

    const callbackUrl =
      `${appOrigin(c.req.url)}/api/payments/callback/${gatewayName}` +
      `?token=${encodeURIComponent(order.callback_token)}`;

    const { data: attempt, error: attemptError } = await auth.client
      .from("payment_attempts")
      .insert({
        order_id: order.id,
        owner_id: auth.user.id,
        gateway: gatewayName,
        status: "created",
        amount_minor: order.amount_minor,
        currency: order.currency,
        request_payload: { callbackUrl, packageCode: order.package_code },
      })
      .select("*")
      .single();

    if (attemptError || !attempt) throw new ApiError(502, "PAYMENT_ATTEMPT_CREATE_FAILED");

    const result = await gateway.start({
      orderId: order.id,
      amountMinor: Number(order.amount_minor),
      currency: "IRR",
      callbackUrl,
      description: `SK Team credit package: ${order.package_code}`,
      metadata: { orderId: order.id, mobile: auth.user.phone ?? "", email: auth.user.email ?? "" },
    });

    if (!result.ok || !result.authority || !result.redirectUrl) {
      const { error: attemptUpdateError } = await auth.client
        .from("payment_attempts")
        .update({
          status: "failed",
          error_code: result.error ?? "PAYMENT_START_FAILED",
          response_payload: result.raw ?? {},
          updated_at: new Date().toISOString(),
        })
        .eq("id", attempt.id)
        .eq("owner_id", auth.user.id);

      if (attemptUpdateError) throw new ApiError(502, "PAYMENT_ATTEMPT_UPDATE_FAILED");
      throw new ApiError(502, result.error ?? "PAYMENT_START_FAILED");
    }

    const [attemptUpdate, orderUpdate] = await Promise.all([
      auth.client
        .from("payment_attempts")
        .update({
          status: "redirected",
          authority: result.authority,
          response_payload: result.raw ?? {},
          updated_at: new Date().toISOString(),
        })
        .eq("id", attempt.id)
        .eq("owner_id", auth.user.id),
      auth.client
        .from("payment_orders")
        .update({
          status: "redirected",
          gateway: gatewayName,
          authority: result.authority,
          updated_at: new Date().toISOString(),
        })
        .eq("id", order.id)
        .eq("owner_id", auth.user.id),
    ]);
    if (attemptUpdate.error || orderUpdate.error) {
      throw new ApiError(502, "PAYMENT_STATE_SAVE_FAILED");
    }

    await writeAuditEvent(auth.client, {
      actorId: auth.user.id,
      ownerId: auth.user.id,
      eventType: "payment.redirect.created",
      resourceType: "payment_order",
      resourceId: order.id,
      metadata: { gateway: gatewayName, attemptId: attempt.id },
    });

    return c.json({
      payment: { attemptId: attempt.id, gateway: gatewayName, redirectUrl: result.redirectUrl },
    });
  });

  app.get("/api/payments/callback/:gateway", async (c) => {
    const gatewayName = c.req.param("gateway");
    const gateway = getPaymentGateway(gatewayName);
    if (!gateway) return c.redirect(`${appOrigin(c.req.url)}/?payment=unsupported`, 302);

    const next = (status: string) => c.redirect(`${appOrigin(c.req.url)}/?payment=${status}`, 302);
    const token = text(c.req.query("token"), 200);
    const authority = text(c.req.query("Authority"), 200) ?? text(c.req.query("authority"), 200);
    const status = text(c.req.query("Status"), 40) ?? text(c.req.query("status"), 40);

    if (!token || !authority) return next("invalid");

    const service = createServiceRoleClient();
    const { data: order } = await service
      .from("payment_orders")
      .select("*")
      .eq("callback_token", token)
      .eq("authority", authority)
      .maybeSingle();

    if (!order) return next("not-found");
    if (order.status === "paid") return next("success");

    if (status && !["OK", "ok", "success"].includes(status)) {
      await service
        .from("payment_orders")
        .update({ status: "cancelled", updated_at: new Date().toISOString() })
        .eq("id", order.id);
      return next("cancelled");
    }

    const result = await gateway.verify({
      authority,
      amountMinor: Number(order.amount_minor),
      currency: "IRR",
    });

    if (!result.ok || !result.referenceId) {
      await service
        .from("payment_attempts")
        .update({
          status: "failed",
          error_code: result.error ?? "VERIFY_FAILED",
          response_payload: result.raw ?? {},
          updated_at: new Date().toISOString(),
        })
        .eq("order_id", order.id)
        .eq("authority", authority);

      return next("failed");
    }

    const { error: creditError } = await service.rpc("credit_payment_order", {
      p_order_id: order.id,
      p_reference_id: result.referenceId,
    });

    if (creditError) return next("credit-failed");

    await service
      .from("payment_attempts")
      .update({
        status: "succeeded",
        reference_id: result.referenceId,
        response_payload: result.raw ?? {},
        verified_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("order_id", order.id)
      .eq("authority", authority);

    await writeAuditEvent(service, {
      ownerId: order.owner_id,
      eventType: "payment.verified",
      resourceType: "payment_order",
      resourceId: order.id,
      metadata: { gateway: gatewayName, referenceId: result.referenceId },
    });

    return next("success");
  });
}
