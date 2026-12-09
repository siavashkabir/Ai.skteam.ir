export type CreditPackage = {
  code: string;
  title: string;
  credits: number;
  amountMinor: number;
  currency: "IRR";
  enabled: boolean;
};

export const CREDIT_PACKAGES: CreditPackage[] = [
  { code: "starter", title: "Starter", credits: 100_000, amountMinor: 1_000_000, currency: "IRR", enabled: true },
  { code: "growth", title: "Growth", credits: 500_000, amountMinor: 4_500_000, currency: "IRR", enabled: true },
  {
    code: "business",
    title: "Business",
    credits: 1_500_000,
    amountMinor: 12_000_000,
    currency: "IRR",
    enabled: true,
  },
];

export function getCreditPackage(code: string): CreditPackage | null {
  return CREDIT_PACKAGES.find((item) => item.enabled && item.code === code) ?? null;
}
