import { Link } from "wouter";

export default function NotFound() {
  return <main className="auth-shell" dir="rtl"><section className="auth-card"><span className="eyebrow">دستیار هوشمند SK</span><h1>صفحه پیدا نشد</h1><p>نشانی واردشده معتبر نیست یا صفحه جابه‌جا شده است.</p><Link href="/">بازگشت به صفحهٔ اصلی</Link></section></main>;
}
