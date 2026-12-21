import { Download, Globe, Smartphone } from "lucide-react";
import type { AppLanguage } from "@/lib/appLanguage";
import { APK_DOWNLOAD_URL, DOWNLOAD_TEXT } from "@/lib/downloadContent";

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

/** The «دانلود اپلیکیشن» panel page: one big APK button, the three Android lines and the PWA guide. */
export default function DownloadView({ language = "fa" }: { language?: AppLanguage }) {
  const t = DOWNLOAD_TEXT[language] ?? DOWNLOAD_TEXT.fa;
  return (
    <div className="page-view download-page" dir={language === "fa" ? "rtl" : "ltr"}>
      <section className="download-hero">
        <span className="eyebrow">{t.eyebrow}</span>
        <h2>{t.title}</h2>
        <p>{t.lead}</p>
        <a className="download-apk-button" href={APK_DOWNLOAD_URL} download>
          <Download size={22} aria-hidden="true" /> {t.apkButton}
        </a>
        <small className="download-apk-note">{t.apkNote}</small>
      </section>
      <DownloadGuides language={language} />
    </div>
  );
}
