import type { AppLanguage } from "@/lib/appLanguage";

/** The fixed APK that every Android build publishes. */
export const APK_DOWNLOAD_URL = "https://github.com/siavashkabir/Ai.skteam.ir/releases/download/android-latest/sk-team-android.apk";

/** The fixed desktop release that every Windows and macOS build publishes. */
export const DESKTOP_RELEASE_URL = "https://github.com/siavashkabir/Ai.skteam.ir/releases/download/desktop-latest";
export const WINDOWS_DOWNLOAD_URL = `${DESKTOP_RELEASE_URL}/sk-team-setup.exe`;
export const MAC_DOWNLOAD_URL = `${DESKTOP_RELEASE_URL}/sk-team-mac.dmg`;

export type DownloadText = {
  eyebrow: string;
  title: string;
  lead: string;
  apkButton: string;
  apkNote: string;
  windowsButton: string;
  macButton: string;
  desktopNote: string;
  androidTitle: string;
  androidSteps: [string, string, string];
  pwaTitle: string;
  pwaLead: string;
  pwaSteps: [string, string, string];
};

export type InstallBarText = {
  bar: string;
  cta: string;
  dismiss: string;
};

export const DOWNLOAD_TEXT: Record<AppLanguage, DownloadText> = {
  fa: {
    eyebrow: "اپلیکیشن SK Team",
    title: "دانلود اپلیکیشن SK Team",
    lead: "اپ SK Team را روی گوشی یا کامپیوتر نصب کن و سریع‌تر وارد پنل شو. نسخه‌های ویندوز، مک، اندروید (APK) و وب (PWA) همه همین پنل ai.skteam.ir را باز می‌کنند.",
    apkButton: "دانلود اپلیکیشن اندروید (APK)",
    apkNote: "فایل APK مستقیم از نسخهٔ رسمی SK Team دانلود می‌شود.",
    windowsButton: "دانلود نسخهٔ ویندوز (Setup)",
    macButton: "دانلود نسخهٔ مک (DMG)",
    desktopNote: "نسخه‌های ویندوز و مک همان سایت زندهٔ ai.skteam.ir را باز می‌کنند و با هر دیپلوی خودشان نسخهٔ تازه را نشان می‌دهند. فایل مک بدون امضای اپل است؛ بار اول روی آیکون برنامه کلیک راست کن و Open را بزن.",
    androidTitle: "نصب نسخهٔ اندروید در سه مرحله",
    androidSteps: [
      "روی دکمهٔ «دانلود اپلیکیشن اندروید (APK)» بزن و فایل را در گوشی ذخیره کن.",
      "فایل دانلودشده را باز کن؛ اگر پیام «نصب از منبع ناشناس» یا اجازهٔ نصب از این منبع آمد، اجازه بده.",
      "روی «نصب» بزن و بعد از پایان نصب، اپ SK Team را از صفحهٔ اصلی گوشی باز کن.",
    ],
    pwaTitle: "نصب نسخهٔ وب (PWA)",
    pwaLead: "اگر نمی‌خواهی فایل APK نصب کنی، نسخهٔ وب را مثل یک اپ روی صفحهٔ اصلی گوشی اضافه کن.",
    pwaSteps: [
      "سایت ai.skteam.ir را در کروم یا سافاری گوشی باز کن.",
      "در کروم از منوی سه‌نقطه گزینهٔ «نصب برنامه» یا «افزودن به صفحهٔ اصلی» را بزن. در سافاری از دکمهٔ اشتراک‌گذاری، «افزودن به صفحهٔ اصلی» را انتخاب کن.",
      "نام SK Team را ببین و «افزودن» را بزن؛ اپ از همان صفحهٔ اصلی باز می‌شود.",
    ],
  },
  en: {
    eyebrow: "SK Team app",
    title: "Download the SK Team app",
    lead: "Install the SK Team app on your phone or computer and open the panel faster. The Windows, macOS, Android (APK) and web (PWA) versions all open this same panel at ai.skteam.ir.",
    apkButton: "Download the Android app (APK)",
    apkNote: "The APK downloads directly from the official SK Team release.",
    windowsButton: "Download for Windows (Setup)",
    macButton: "Download for macOS (DMG)",
    desktopNote: "The Windows and macOS apps load the live site ai.skteam.ir and show the latest version after every deploy. The macOS file is not signed by Apple; on first open, right-click the app and choose Open.",
    androidTitle: "Install Android in three steps",
    androidSteps: [
      "Tap the “Download the Android app (APK)” button above and save the file on your phone.",
      "Open the downloaded file; if you see “Install from unknown sources” or a request to allow installs from this source, allow it.",
      "Tap “Install” and, when it finishes, open SK Team from your home screen.",
    ],
    pwaTitle: "Install the web app (PWA)",
    pwaLead: "If you do not want to install the APK, add the web app to your phone home screen like an app.",
    pwaSteps: [
      "Open ai.skteam.ir in Chrome or Safari on your phone.",
      "In Chrome tap the three-dot menu and choose “Install app” or “Add to Home screen”. In Safari tap Share and choose “Add to Home Screen”.",
      "Check the name SK Team and tap “Add”; the app opens from your home screen.",
    ],
  },
  tr: {
    eyebrow: "SK Team uygulaması",
    title: "SK Team uygulamasını indir",
    lead: "SK Team uygulamasını telefonuna veya bilgisayarına yükle ve panele daha hızlı gir. Windows, macOS, Android (APK) ve web (PWA) sürümlerinin hepsi aynı ai.skteam.ir panelini açar.",
    apkButton: "Android uygulamasını indir (APK)",
    apkNote: "APK dosyası doğrudan resmi SK Team sürümünden indirilir.",
    windowsButton: "Windows sürümünü indir (Setup)",
    macButton: "macOS sürümünü indir (DMG)",
    desktopNote: "Windows ve macOS uygulamaları canlı ai.skteam.ir sitesini açar ve her yayından sonra en son sürümü gösterir. macOS dosyası Apple tarafından imzalı değildir; ilk açılışta uygulamaya sağ tıklayıp Open'ı seç.",
    androidTitle: "Android kurulumu üç adımda",
    androidSteps: [
      "Yukarıdaki “Android uygulamasını indir (APK)” düğmesine bas ve dosyayı telefonuna kaydet.",
      "İndirilen dosyayı aç; “Bilinmeyen kaynaklardan yükleme” veya bu kaynaktan yüklemeye izin isteği görürsen izin ver.",
      "“Yükle”ye bas ve kurulum bitince SK Team uygulamasını ana ekranından aç.",
    ],
    pwaTitle: "Web uygulamasını yükle (PWA)",
    pwaLead: "APK dosyası yüklemek istemiyorsan web uygulamasını telefonun ana ekranına bir uygulama gibi ekle.",
    pwaSteps: [
      "ai.skteam.ir sitesini telefonunda Chrome veya Safari ile aç.",
      "Chrome'da üç nokta menüsünden “Uygulamayı yükle” veya “Ana ekrana ekle” seçeneğine bas. Safari'de Paylaş düğmesinden “Ana Ekrana Ekle”yi seç.",
      "SK Team adını gör ve “Ekle”ye bas; uygulama ana ekranından açılır.",
    ],
  },
};

export const INSTALL_BAR_TEXT: Record<AppLanguage, InstallBarText> = {
  fa: { bar: "اپ SK Team را نصب کن", cta: "نصب", dismiss: "بستن" },
  en: { bar: "Install the SK Team app", cta: "Install", dismiss: "Close" },
  tr: { bar: "SK Team uygulamasını yükle", cta: "Yükle", dismiss: "Kapat" },
};

/** Exactly three lines, kept in a tuple so the panel and the public page always show all three. */
export const ANDROID_INSTALL_STEPS_FA = DOWNLOAD_TEXT.fa.androidSteps;
