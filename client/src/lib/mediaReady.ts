/** The Persian sentence a member sees when image work is not ready. Never a blank page. */
export function mediaReadyMessage(reason: string | null | undefined): string {
  if (reason === "NO_MEDIA_PROVIDER") return "سرویس ساخت عکس هنوز وصل نشده است. به مدیر اطلاع بده.";
  if (reason === "NO_MEDIA_KEY") return "سرویس ساخت عکس کلید سالم ندارد. به مدیر اطلاع بده تا کلید را بررسی کند.";
  if (reason === "SERVER_NOT_CONFIGURED") return "سرور رسانه تنظیم نشده است. به مدیر اطلاع بده.";
  return "سرویس ساخت عکس الان آماده نیست. کمی بعد دوباره امتحان کن.";
}
