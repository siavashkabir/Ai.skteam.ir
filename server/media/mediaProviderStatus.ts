import { adapterFor, type MediaConnection } from "./mediaProviders";

export type MediaProviderStatus = {
  media: boolean;
  ineffective: boolean;
  ineffectiveReason: string | null;
};

/**
 * A media provider is only useful when it really makes a file. Everypixel is analysis-only, so it
 * never enters the media chain. A provider whose media model is not switched on is marked
 * ineffective so the owner panel does not show a green state it cannot deliver.
 */
export function mediaProviderStatus(row: MediaConnection, options: { hasReadyModel?: boolean } = {}): MediaProviderStatus {
  const metadata = row.metadata ?? {};
  const adapter = adapterFor(row);
  const media = metadata.media === true || adapter.id !== "generic";
  if (!media) return { media: false, ineffective: false, ineffectiveReason: null };
  if (adapter.generation === false) {
    return {
      media: true,
      ineffective: true,
      ineffectiveReason: "این ارائه‌دهنده فقط تحلیل تصویر انجام می‌دهد و خروجی تصویر/ویدیو نمی‌سازد؛ از زنجیرهٔ رسانه بیرون است.",
    };
  }
  if (metadata.ineffective === true) {
    const reason = typeof metadata.ineffectiveReason === "string" && metadata.ineffectiveReason.trim()
      ? metadata.ineffectiveReason.trim()
      : (typeof row.last_error === "string" && row.last_error.trim() ? row.last_error.trim() : "تست واقعی این ارائه‌دهنده ناموفق بود.");
    return { media: true, ineffective: true, ineffectiveReason: reason };
  }
  if (options.hasReadyModel === false) {
    return {
      media: true,
      ineffective: true,
      ineffectiveReason: "مدل آماده‌ای برای این ارائه‌دهنده روشن نیست؛ در کاتالوگ مدل‌ها یک مدل همین دسته را روشن کن.",
    };
  }
  if (row.enabled === false) {
    return { media: true, ineffective: true, ineffectiveReason: row.last_error?.trim() || "این ارائه‌دهنده در پنل غیرفعال است." };
  }
  return { media: true, ineffective: false, ineffectiveReason: null };
}
