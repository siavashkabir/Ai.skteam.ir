import { env } from "../env";
import type {
  PaymentGateway,
  PaymentStartInput,
  PaymentStartResult,
  PaymentVerifyInput,
  PaymentVerifyResult,
} from "./types";

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

class ZarinpalGateway implements PaymentGateway {
  readonly name = "zarinpal";

  configured(): boolean {
    return Boolean(env.SK_ZARINPAL_MERCHANT_ID?.trim());
  }

  async start(input: PaymentStartInput): Promise<PaymentStartResult> {
    const merchantId = env.SK_ZARINPAL_MERCHANT_ID?.trim();
    if (!merchantId) return { ok: false, error: "GATEWAY_NOT_CONFIGURED" };

    const sandbox = env.SK_ZARINPAL_SANDBOX === "true";
    const apiBase = sandbox ? "https://sandbox.zarinpal.com" : "https://payment.zarinpal.com";

    const response = await fetch(`${apiBase}/pg/v4/payment/request.json`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        merchant_id: merchantId,
        amount: input.amountMinor,
        callback_url: input.callbackUrl,
        description: input.description,
        metadata: input.metadata ?? {},
      }),
    });

    const payload = asRecord(await response.json().catch(() => ({})));
    const data = asRecord(payload.data);
    const errors = asRecord(payload.errors);
    const authority = stringValue(data.authority);

    if (!response.ok || !authority) {
      return {
        ok: false,
        error: stringValue(errors.message) ?? `ZARINPAL_REQUEST_${response.status}`,
        raw: payload,
      };
    }

    const redirectBase = sandbox
      ? "https://sandbox.zarinpal.com/pg/StartPay"
      : "https://www.zarinpal.com/pg/StartPay";

    return {
      ok: true,
      authority,
      redirectUrl: `${redirectBase}/${encodeURIComponent(authority)}`,
      raw: payload,
    };
  }

  async verify(input: PaymentVerifyInput): Promise<PaymentVerifyResult> {
    const merchantId = env.SK_ZARINPAL_MERCHANT_ID?.trim();
    if (!merchantId) return { ok: false, error: "GATEWAY_NOT_CONFIGURED" };

    const sandbox = env.SK_ZARINPAL_SANDBOX === "true";
    const apiBase = sandbox ? "https://sandbox.zarinpal.com" : "https://payment.zarinpal.com";

    const response = await fetch(`${apiBase}/pg/v4/payment/verify.json`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        merchant_id: merchantId,
        amount: input.amountMinor,
        authority: input.authority,
      }),
    });

    const payload = asRecord(await response.json().catch(() => ({})));
    const data = asRecord(payload.data);
    const code = Number(data.code ?? 0);
    const referenceId = String(data.ref_id ?? "").trim() || undefined;

    if (!response.ok || ![100, 101].includes(code)) {
      return { ok: false, error: `ZARINPAL_VERIFY_${code || response.status}`, raw: payload };
    }

    return { ok: true, referenceId: referenceId ?? `zarinpal-${input.authority}`, raw: payload };
  }
}

class ManualGateway implements PaymentGateway {
  readonly name = "manual";

  configured(): boolean {
    return env.SK_MANUAL_PAYMENT_ENABLED === "true";
  }

  async start(): Promise<PaymentStartResult> {
    return { ok: false, error: "MANUAL_PAYMENT_REQUIRES_ADMIN_APPROVAL" };
  }

  async verify(): Promise<PaymentVerifyResult> {
    return { ok: false, error: "MANUAL_PAYMENT_REQUIRES_ADMIN_APPROVAL" };
  }
}

const gateways: Record<string, PaymentGateway> = {
  zarinpal: new ZarinpalGateway(),
  manual: new ManualGateway(),
};

export function getPaymentGateway(name: string): PaymentGateway | null {
  return gateways[name] ?? null;
}

export function publicGatewayStatus() {
  return Object.values(gateways).map((gateway) => ({
    name: gateway.name,
    configured: gateway.configured(),
  }));
}
