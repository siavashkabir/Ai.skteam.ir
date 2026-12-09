import { describe, expect, it } from "vitest";
import { getPaymentGateway, publicGatewayStatus } from "./gateways";

describe("payment gateways", () => {
  it("returns supported gateways", () => {
    expect(getPaymentGateway("zarinpal")?.name).toBe("zarinpal");
    expect(getPaymentGateway("manual")?.name).toBe("manual");
  });

  it("rejects unknown gateway", () => {
    expect(getPaymentGateway("unknown")).toBeNull();
  });

  it("does not expose credentials", () => {
    const payload = JSON.stringify(publicGatewayStatus());
    expect(payload).not.toContain("merchant");
    expect(payload).not.toContain("secret");
  });
});
