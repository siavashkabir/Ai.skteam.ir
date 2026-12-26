import { ChevronDown, Download, Globe, Laptop, Monitor, Smartphone, TabletSmartphone } from "lucide-react";
import type { AppLanguage } from "@/lib/appLanguage";
import {
  APK_DOWNLOAD_URL,
  DOWNLOAD_TEXT,
  MAC_DOWNLOAD_URL,
  WINDOWS_DOWNLOAD_URL,
  type DownloadPlatformKey,
} from "@/lib/downloadContent";

/** The Windows, mac and Android download buttons, shared by the home page, the public page and the panel. */
export function DownloadButtons({
  language = "fa",
  className = "",
  compact = false,
}: {
  language?: AppLanguage;
  className?: string;
  compact?: boolean;
}) {
  const t = DOWNLOAD_TEXT[language] ?? DOWNLOAD_TEXT.fa;
  return (
    <div
      className={`download-buttons${compact ? " compact" : ""}${className ? ` ${className}` : ""}`}
      dir={language === "fa" ? "rtl" : "ltr"}
    >
      <a className="download-apk-button" href={APK_DOWNLOAD_URL} download>
        <Download size={compact ? 18 : 22} aria-hidden="true" /> {t.apkButton}
      </a>
      <a className="download-platform-button download-windows-button" href={WINDOWS_DOWNLOAD_URL} download>
        <Monitor size={compact ? 18 : 20} aria-hidden="true" /> {t.windowsButton}
      </a>
      <a className="download-platform-button download-mac-button" href={MAC_DOWNLOAD_URL} download>
        <Laptop size={compact ? 18 : 20} aria-hidden="true" /> {t.macButton}
      </a>
    </div>
  );
}

const PLATFORM_ORDER: DownloadPlatformKey[] = ["android", "windows", "mac", "web", "iphone"];

const PLATFORM_ICONS = {
  android: Smartphone,
  windows: Monitor,
  mac: Laptop,
  web: Globe,
  iphone: TabletSmartphone,
};

const PLATFORM_ACTIONS: Partial<Record<DownloadPlatformKey, { href: string; className: string }>> = {
  android: { href: APK_DOWNLOAD_URL, className: "download-apk-button" },
  windows: { href: WINDOWS_DOWNLOAD_URL, className: "download-platform-button download-windows-button" },
  mac: { href: MAC_DOWNLOAD_URL, className: "download-platform-button download-mac-button" },
};

/** Install cards for Android, Windows, macOS, web and iPhone, shared by the panel and the public page. */
export function DownloadGuides({ language = "fa", className = "" }: { language?: AppLanguage; className?: string }) {
  const t = DOWNLOAD_TEXT[language] ?? DOWNLOAD_TEXT.fa;
  return (
    <div className={`download-guides${className ? ` ${className}` : ""}`} dir={language === "fa" ? "rtl" : "ltr"}>
      {PLATFORM_ORDER.map(key => {
        const guide = t.guides[key];
        const Icon = PLATFORM_ICONS[key];
        const action = PLATFORM_ACTIONS[key];
        const buttonLabel = key === "android" ? t.apkButton : key === "windows" ? t.windowsButton : key === "mac" ? t.macButton : "";
        return (
          <article
            key={key}
            className={`download-guide download-card download-card-${key}`}
            aria-labelledby={`download-${key}-title`}
          >
            <div className="download-card-head">
              <span className="download-card-icon"><Icon size={20} aria-hidden="true" /></span>
              <div className="download-card-info">
                <h2 id={`download-${key}-title`}>{guide.title}</h2>
                <small className="download-card-size">{guide.size}</small>
              </div>
            </div>
            {action && (
              <a className={action.className} href={action.href} download>
                <Download size={18} aria-hidden="true" /> {buttonLabel}
              </a>
            )}
            {(key === "windows" || key === "mac") && <p className="download-card-note">{t.desktopNote}</p>}
            <details className="download-guide-details">
              <summary><ChevronDown size={16} aria-hidden="true" /> {t.guideLabel}</summary>
              <ol className="download-steps">
                {guide.steps.map(step => <li key={step}>{step}</li>)}
              </ol>
            </details>
          </article>
        );
      })}
    </div>
  );
}

/** The «دانلود اپلیکیشن» panel page: five platform cards with download buttons and install guides. */
export default function DownloadView({ language = "fa" }: { language?: AppLanguage }) {
  const t = DOWNLOAD_TEXT[language] ?? DOWNLOAD_TEXT.fa;
  return (
    <div className="page-view download-page" dir={language === "fa" ? "rtl" : "ltr"}>
      <section className="download-hero">
        <span className="eyebrow">{t.eyebrow}</span>
        <h2>{t.title}</h2>
        <p>{t.lead}</p>
        <small className="download-apk-note">{t.apkNote} {t.desktopNote}</small>
      </section>
      <DownloadGuides language={language} />
    </div>
  );
}
