import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const source = readFileSync(path.join(import.meta.dirname, "billingRoutes.ts"), "utf8");
const dataSource = readFileSync(path.join(import.meta.dirname, "../data.ts"), "utf8");
const paymentSource = readFileSync(path.join(import.meta.dirname, "../payments/paymentRoutes.ts"), "utf8");

describe("member orders", () => {
  it("reads and creates orders through the authenticated RLS client, scoped to the owner", () => {
    expect(source).toContain('.from("payment_orders")');
    expect(source).toContain('.eq("owner_id", auth.user.id)');
    expect(source).toContain('auth.client\n        .from("payment_orders")');
    expect(source).not.toContain('service\n        .from("payment_orders")');
    expect(source).not.toContain("createServiceRoleClient");
    expect(source).toContain('auth.client.rpc("credit_balance", { p_owner: auth.user.id })');
  });

  it("takes the balance from the ledger the chat charges", () => {
    expect(source).toContain('rpc("credit_balance"');
    expect(source).toContain('.from("credits_ledger")');
  });

  it("keeps the legacy order API on the same RLS-protected payment table", () => {
    expect(dataSource).toContain('session.client.from("payment_orders").insert({');
    expect(dataSource).toContain('.eq("owner_id", session.user.id)');
    expect(dataSource).not.toContain('svc.from("orders")');
  });

  it("checks both the payment order id and owner before the service-role gateway operation", () => {
    const checkoutStart = paymentSource.split('app.get("/api/payments/callback/:gateway"')[0];
    expect(paymentSource).toContain('.eq("id", orderId)\n      .eq("owner_id", auth.user.id)');
    expect(paymentSource).toContain('auth.client\n      .from("payment_orders")');
    expect(checkoutStart).not.toContain("createServiceRoleClient()");
    expect(paymentSource).toContain('const service = createServiceRoleClient();');
    expect(paymentSource).toContain('.eq("id", order.id)\n        .eq("owner_id", auth.user.id)');
  });

  it("uses the admin session client for signed-in approve/mark-paid actions", () => {
    const adminSource = readFileSync(path.join(import.meta.dirname, "../admin.ts"), "utf8");
    expect(adminSource).toContain('auth.client.rpc("credit_payment_order"');
    expect(adminSource).toContain('auth.client.from("payment_orders").update({');
    const billingAdminPath = source.slice(source.indexOf('app.post("/api/admin/billing/orders/:id/mark-paid"'));
    expect(billingAdminPath).toContain('auth.client.rpc("credit_payment_order"');
    expect(billingAdminPath).not.toContain("createServiceRoleClient");
  });
});
