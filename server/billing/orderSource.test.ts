import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const source = readFileSync(path.join(import.meta.dirname, "billingRoutes.ts"), "utf8");

describe("member orders", () => {
  it("writes and reads the same table the admin and the usage page read", () => {
    expect(source).toContain('.from("orders")');
    expect(source).not.toContain('.from("payment_orders")');
  });

  it("takes the balance from the ledger the chat charges", () => {
    expect(source).toContain('rpc("credit_balance"');
    expect(source).toContain('.from("credits_ledger")');
  });
});
