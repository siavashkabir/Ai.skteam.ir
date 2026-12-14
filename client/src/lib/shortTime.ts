/**
 * A short time for one event row: "الان", "۵ دقیقه پیش", "دیروز ۱۴:۳۰" or a short date.
 * The panel shows one line per event, so the time must stay small and Persian.
 */
export function formatShortTime(iso: string, now: Date = new Date()): string {
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return "";
  const diff = Math.max(now.getTime() - time, 0);
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return "الان";
  if (minutes < 60) return `${minutes.toLocaleString("fa-IR")} دقیقه پیش`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours.toLocaleString("fa-IR")} ساعت پیش`;
  const days = Math.floor(hours / 24);
  if (days === 1) return `دیروز ${new Date(time).toLocaleTimeString("fa-IR", { hour: "2-digit", minute: "2-digit" })}`;
  if (days < 30) return `${days.toLocaleString("fa-IR")} روز پیش`;
  return new Date(time).toLocaleDateString("fa-IR", { month: "short", day: "numeric" });
}

/** A short Persian name for an audit action, so the overview row is readable at a glance. */
export function shortAction(action: string): string {
  const map: Record<string, string> = {
    "chat.route_failed": "شکست مسیریابی مدل",
    "admin.provider.create": "ارائه‌دهندهٔ تازه",
    "admin.provider.update": "تغییر ارائه‌دهنده",
    "admin.provider.delete": "حذف ارائه‌دهنده",
    "admin.provider_key.create": "کلید تازه",
    "admin.provider_key.update": "تغییر کلید",
    "admin.provider_key.delete": "حذف کلید",
    "admin.model_test.batch": "تست مدل‌ها",
    "admin.model_test.select": "انتخاب مدل",
    "admin.member.suspend": "تعلیق عضو",
    "admin.member.unsuspend": "رفع تعلیق عضو",
    "admin.credits.adjust": "تغییر اعتبار",
    "admin.order.reject": "رد سفارش",
    "admin.settings.backup.create": "پشتیبان تنظیمات",
    "admin.settings.backup.restore": "بازیابی تنظیمات",
  };
  return map[action] ?? action;
}
