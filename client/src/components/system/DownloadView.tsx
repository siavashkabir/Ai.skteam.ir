import { Download, Globe, Laptop, Monitor, Smartphone } from "lucide-react";
import type { AppLanguage } from "@/lib/appLanguage";
import { APK_DOWNLOAD_URL, DOWNLOAD_TEXT, MAC_DOWNLOAD_URL, WINDOWS_DOWNLOAD_URL } from "@/lib/downloadContent";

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

/** The Android three-step guide and the PWA guide, shared by the panel page and the public page. */
export function DownloadGuides({ language = "fa", className = "" }: { language?: AppLanguage; className?: string }) {
  const t = DOWNLOAD_TEXT[language] ?? DOWNLOAD_TEXT.fa;
  return (
    <div className={`download-guides${className ? ` ${className}` : ""}`} dir={language === "fa" ? "rtl" : "ltr"}>
      <section className="download-guide" aria-labelledby="download-android-title">
        <h2 id="download-android-title"><Smartphone size={18} aria-hidden="true" /> {t.androidTitle}</h2>
        <ol className="download-steps">
          {t.androidSteps.map(step => <li key={step}>{step}</li>)}
        </ol>
      </section>
      <section className="download-guide" aria-labelledby="download-pwa-title">
        <h2 id="download-pwa-title"><Globe size={18} aria-hidden="true" /> {t.pwaTitle}</h2>
        <p>{t.pwaLead}</p>
        <ol className="download-steps">
          {t.pwaSteps.map(step => <li key={step}>{step}</li>)}
        </ol>
      </section>
    </div>
  );
}

/** The «دانلود اپلیکیشن» panel page: Android, Windows and mac buttons, the install guides and the PWA guide. */
export default function DownloadView({ language = "fa" }: { language?: AppLanguage }) {
  const t = DOWNLOAD_TEXT[language] ?? DOWNLOAD_TEXT.fa;
  return (
    <div className="page-view download-page" dir={language === "fa" ? "rtl" : "ltr"}>
      <section className="download-hero">
        <span className="eyebrow">{t.eyebrow}</span>
        <h2>{t.title}</h2>
        <p>{t.lead}</p>
        <DownloadButtons language={language} />
        <small className="download-apk-note">{t.apkNote} {t.desktopNote}</small>
      </section>
      <DownloadGuides language={language} />
    </div>
  );
}
