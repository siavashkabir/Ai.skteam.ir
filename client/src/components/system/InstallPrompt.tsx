import { useEffect, useState } from "react";

type InstallEvent = Event & {
  prompt: () => Promise<void>;
  userChoice?: Promise<{ outcome: "accepted" | "dismissed"; platform?: string }>;
};

const DISMISS_KEY = "sk-install-guide-dismissed";

/** On Android WebView APK builds the install event never fires; this only matters in browsers. */
function isStandaloneOrWebView(): boolean {
  if (typeof window === "undefined") return true;
  if ((navigator as Navigator & { standalone?: boolean }).standalone === true) return true;
  if (/SKTeamAndroid\//.test(navigator.userAgent || "")) return true;
  try {
    return window.matchMedia?.("(display-mode: standalone)")?.matches === true;
  } catch {
    return false;
  }
}

/** The Persian install card. Kept pure so it can be rendered and checked without a browser event. */
export function InstallGuide({ onInstall, onDismiss }: { onInstall: () => void; onDismiss: () => void }) {
  return (
    <aside className="install-guide" role="dialog" aria-label="نصب روی گوشی" dir="rtl">
      <img className="install-guide-icon" src="/icons/icon-192.png" alt="نشان SK Team" width={48} height={48} />
      <div className="install-guide-copy">
        <strong>نصب روی گوشی</strong>
        <p>SK Team را مثل یک اپ روی صفحهٔ اصلی گوشی‌ات نصب کن و سریع‌تر بازش کن.</p>
      </div>
      <div className="install-guide-actions">
        <button type="button" className="install-guide-accept" onClick={onInstall}>نصب</button>
        <button type="button" className="install-guide-dismiss" onClick={onDismiss}>بعداً</button>
      </div>
    </aside>
  );
}

/**
 * Listens for beforeinstallprompt, prevents the browser's own mini-banner, and shows the Persian
 * «نصب روی گوشی» guide with one clear install button. Dismissal lasts for the current session.
 */
export default function InstallPrompt() {
  const [installEvent, setInstallEvent] = useState<InstallEvent | null>(null);
  const [hidden, setHidden] = useState(() => {
    if (typeof window === "undefined") return true;
    try { return sessionStorage.getItem(DISMISS_KEY) === "1"; } catch { return false; }
  });

  useEffect(() => {
    if (isStandaloneOrWebView()) return;
    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setInstallEvent(event as InstallEvent);
      setHidden(false);
    };
    const onInstalled = () => {
      setInstallEvent(null);
      setHidden(true);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (!installEvent || hidden) return null;

  const install = async () => {
    const event = installEvent;
    setInstallEvent(null);
    try {
      await event.prompt();
      await event.userChoice;
    } catch { /* the browser refused to show the prompt; the guide simply closes */ }
  };

  const dismiss = () => {
    setInstallEvent(null);
    setHidden(true);
    try { sessionStorage.setItem(DISMISS_KEY, "1"); } catch { /* private mode */ }
  };

  return <InstallGuide onInstall={() => { void install(); }} onDismiss={dismiss} />;
}
