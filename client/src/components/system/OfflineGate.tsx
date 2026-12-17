import { useEffect, useState, type ReactNode } from "react";
import { onAppResume } from "@/lib/resume";

/**
 * The offline page: a simple card with the logo and one clear sentence. It sits on top of the
 * panel and goes away by itself when the connection returns. The panel stays mounted behind it,
 * so chat, scroll, draft and the loaded local model are never thrown away by a short network drop.
 */
export default function OfflineGate({ children }: { children: ReactNode }) {
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine !== false));

  useEffect(() => {
    const sync = () => setOnline(navigator.onLine !== false);
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    window.addEventListener("pageshow", sync);
    window.addEventListener("focus", sync);
    const offResume = onAppResume(sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
      window.removeEventListener("pageshow", sync);
      window.removeEventListener("focus", sync);
      offResume();
    };
  }, []);

  return (
    <>
      {children}
      {!online && (
        <main className="auth-shell offline-shell offline-gate-overlay" dir="rtl">
          <section className="auth-card offline-card">
            <img className="auth-brand-logo" src="/skteam-ring.png" alt="نشان Ai.Skteam" />
            <span className="eyebrow">دستیار هوشمند SK Team</span>
            <h1>اتصال قطع شد</h1>
            <p>اینترنت را بررسی کن و دوباره امتحان کن. پیام‌های قبلی بعد از وصل شدن برمی‌گردند.</p>
            <button className="offline-retry" onClick={() => setOnline(navigator.onLine !== false)}>دوباره امتحان کن</button>
          </section>
        </main>
      )}
    </>
  );
}
