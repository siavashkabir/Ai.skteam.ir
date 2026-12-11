/** Prices are stored in Rial. Show them with a thousands separator and the unit. */
export function formatRial(amount: number | null | undefined, locale = "fa-IR"): string {
  const value = Number.isFinite(Number(amount)) ? Math.round(Number(amount)) : 0;
  const number = value.toLocaleString(locale);
  return locale === "en-US" ? `${number} IRR` : `${number} ریال`;
}

/** A plain integer with a separator, for credits and token counts. */
export function formatCount(value: number | null | undefined, locale = "fa-IR"): string {
  const number = Number.isFinite(Number(value)) ? Math.round(Number(value)) : 0;
  return number.toLocaleString(locale);
}

export const localeOf = (language: string): string => (language === "en" ? "en-US" : language === "tr" ? "tr-TR" : "fa-IR");

/** Puts Rial back into the numeric input, without separators. */
export function toRialInput(text: string): number {
  const digitsOnly = text.replace(/[^\d]/g, "");
  return digitsOnly ? Number(digitsOnly) : 0;
}
