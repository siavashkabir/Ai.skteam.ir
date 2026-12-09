export type PaymentCurrency = "IRR";

export type PaymentStartInput = {
  orderId: string;
  amountMinor: number;
  currency: PaymentCurrency;
  callbackUrl: string;
  description: string;
  metadata?: Record<string, unknown>;
};

export type PaymentStartResult = {
  ok: boolean;
  authority?: string;
  redirectUrl?: string;
  error?: string;
  raw?: Record<string, unknown>;
};

export type PaymentVerifyInput = {
  authority: string;
  amountMinor: number;
  currency: PaymentCurrency;
};

export type PaymentVerifyResult = {
  ok: boolean;
  referenceId?: string;
  error?: string;
  raw?: Record<string, unknown>;
};

export interface PaymentGateway {
  readonly name: string;
  configured(): boolean;
  start(input: PaymentStartInput): Promise<PaymentStartResult>;
  verify(input: PaymentVerifyInput): Promise<PaymentVerifyResult>;
}
