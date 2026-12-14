import { useEffect, useState, type ReactNode } from "react";

/**
 * The offline page: a simple card with the logo and one clear sentence. It appears when the
 * browser says the connection is gone, and goes away by itself when the connection returns.
 */
export default function OfflineGate({ children }: { children: ReactNode }) {
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine));

  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => { window.removeEventListener("online", up); window.removeEventListener("offline", down); };
  }, []);

  if (online) return <>{children}</>;
  return (
    <main className="auth-shell offline-shell" dir="rtl">
      <section className="auth-card offline-card">
        <img className="auth-brand-logo" src="/skteam-ring.png" alt="نشان Ai.Skteam" />
        <span className="eyebrow">دستیار هوشمند SK Team</span>
        <h1>اتصال قطع شد</h1>
        <p>اینترنت را بررسی کن و دوباره امتحان کن. پیام‌های قبلی بعد از وصل شدن برمی‌گردند.</p>
        <button className="offline-retry" onClick={() => window.location.reload()}>دوباره امتحان کن</button>
      </section>
    </main>
  );
}
