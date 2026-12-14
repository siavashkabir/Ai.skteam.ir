/**
 * Is a model free to call right now with the keys this panel already has?
 *
 * The panel shows a small "free" or "paid" tag with a short reason, and the model test page can
 * hide every model that would spend money. The rule reads only facts the panel already stores:
 * a paid price, a free daily quota, today's usage and an active key.
 */
export type BillingKind = "free" | "paid";
export type Billing = { kind: BillingKind; reason: string; testable: boolean };

export type BillingInput = {
  /** Price per 1000 tokens set by the owner. 0 means "no price". */
  costPer1kTokens: number;
  /** Free units per day the provider gives. 0 means "no free quota". */
  freeDailyUnits: number;
  /** Free units left today (freeDailyUnits minus today's use). */
  freeRemaining: number;
  /** At least one healthy key exists for the provider. */
  hasActiveKey: boolean;
  /** The owner marked this provider as a free tier (`metadata.free_tier === true`). */
  providerFree?: boolean;
};

/** A short Persian reason for the tag. No model name, no provider name. */
export function modelBilling(input: BillingInput): Billing {
  const cost = Number(input.costPer1kTokens) || 0;
  const freeQuota = Math.max(Number(input.freeDailyUnits) || 0, 0);
  const remaining = Math.max(Number(input.freeRemaining) || 0, 0);
  const testable = input.hasActiveKey === true;

  if (!testable) return { kind: "paid", reason: "کلید فعال ندارد", testable };
  if (cost > 0) return { kind: "paid", reason: "کلید پولی لازم دارد", testable };
  if (freeQuota > 0 && remaining > 0) return { kind: "free", reason: "سهمیهٔ رایگان امروز باقی مانده", testable };
  if (freeQuota > 0) return { kind: "paid", reason: "سهمیهٔ رایگان امروز تمام شده", testable };
  if (input.providerFree === true) return { kind: "free", reason: "ارائه‌دهنده رایگان است", testable };
  return { kind: "free", reason: "قیمتی ثبت نشده", testable };
}
