import { useState } from "react";
import { Smartphone, X } from "lucide-react";
import type { AppLanguage } from "@/lib/appLanguage";
import { INSTALL_BAR_TEXT } from "@/lib/downloadContent";

const DISMISS_KEY = "sk-install-bar-dismissed";

export function isInstallBarDismissed(): boolean {
  try { return localStorage.getItem(DISMISS_KEY) === "1"; } catch { return false; }
}

export function dismissInstallBar(): void {
  try { localStorage.setItem(DISMISS_KEY, "1"); } catch { /* private mode */ }
}

/** The slim top bar, kept pure so tests can render it without a browser. */
export function InstallAppBarView({
  language = "fa",
  href,
  onAction,
  onClose,
}: {
  language?: AppLanguage;
  href?: string;
  onAction?: () => void;
  onClose: () => void;
}) {
  const t = INSTALL_BAR_TEXT[language] ?? INSTALL_BAR_TEXT.fa;
  return (
    <div className="install-app-bar" role="region" aria-label={t.bar} dir={language === "fa" ? "rtl" : "ltr"}>
      <Smartphone size={16} aria-hidden="true" />
      <span className="install-app-bar-text">{t.bar}</span>
      {onAction ? (
        <button type="button" className="install-app-bar-action" onClick={onAction}>{t.cta}</button>
      ) : (
        <a className="install-app-bar-action" href={href ?? "/download"}>{t.cta}</a>
      )}
      <button type="button" className="install-app-bar-close" onClick={onClose} aria-label={t.dismiss} title={t.dismiss}>
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}

/** A closable «اپ SK Team را نصب کن» bar. A closed bar stays closed on this device. */
export default function InstallAppBar({
  language = "fa",
  href,
  onAction,
}: {
  language?: AppLanguage;
  href?: string;
  onAction?: () => void;
}) {
  const [hidden, setHidden] = useState(() => (typeof window === "undefined" ? false : isInstallBarDismissed()));
  if (hidden) return null;
  return (
    <InstallAppBarView
      language={language}
      href={href}
      onAction={onAction}
      onClose={() => { dismissInstallBar(); setHidden(true); }}
    />
  );
}
