import type { AppLanguage } from "@/lib/appLanguage";

/** The fixed APK that every Android build publishes. */
export const APK_DOWNLOAD_URL = "https://github.com/siavashkabir/Ai.skteam.ir/releases/download/android-latest/sk-team-android.apk";

/** The fixed desktop release that every Windows and macOS build publishes. */
export const DESKTOP_RELEASE_URL = "https://github.com/siavashkabir/Ai.skteam.ir/releases/download/desktop-latest";
export const WINDOWS_DOWNLOAD_URL = `${DESKTOP_RELEASE_URL}/sk-team-setup.exe`;
export const MAC_DOWNLOAD_URL = `${DESKTOP_RELEASE_URL}/sk-team-mac.dmg`;

export type DownloadPlatformKey = "android" | "windows" | "mac" | "web" | "iphone";

export type DownloadPlatformGuide = {
  title: string;
  size: string;
  steps: string[];
};

export type DownloadText = {
  eyebrow: string;
  title: string;
  lead: string;
  apkButton: string;
  apkNote: string;
  windowsButton: string;
  macButton: string;
  desktopNote: string;
  guideLabel: string;
  guides: Record<DownloadPlatformKey, DownloadPlatformGuide>;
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
    lead: "اپ SK Team را روی گوشی یا کامپیوتر نصب کن و سریع‌تر وارد پنل شو. نسخه‌های اندروید، آیفون، ویندوز، مک و وب همه همین پنل ai.skteam.ir را باز می‌کنند.",
    apkButton: "دانلود اپلیکیشن اندروید (APK)",
    apkNote: "فایل APK مستقیم از نسخهٔ رسمی SK Team دانلود می‌شود.",
    windowsButton: "دانلود نسخهٔ ویندوز (Setup)",
    macButton: "دانلود نسخهٔ مک (DMG)",
    desktopNote: "نسخه‌های ویندوز و مک همان سایت زندهٔ ai.skteam.ir را باز می‌کنند و با هر آپدیت خودکار به‌روز می‌شوند.",
    guideLabel: "راهنمای نصب",
    guides: {
      android: {
        title: "اندروید (APK)",
        size: "حجم تقریبی: ۰٫۲ مگابایت",
        steps: [
          "فایل APK را دانلود کن.",
          "فایل را باز کن و اگر اجازهٔ نصب از منبع ناشناس خواست، بده.",
          "نصب را بزن و اپ SK Team را باز کن.",
        ],
      },
      windows: {
        title: "ویندوز (Setup)",
        size: "حجم تقریبی: ۱۱۶ مگابایت",
        steps: [
          "فایل Setup را دانلود کن.",
          "فایل را اجرا کن.",
          "اگر هشدار SmartScreen آمد، More info و بعد Run anyway را بزن.",
          "نصب را تمام کن و برنامه را باز کن.",
        ],
      },
      mac: {
        title: "مک (DMG)",
        size: "حجم تقریبی: ۲۱۵ مگابایت",
        steps: [
          "فایل DMG را دانلود کن و باز کن.",
          "آیکون برنامه را به پوشهٔ Applications بکش.",
          "چون فایل بدون امضای اپل است، بار اول روی برنامه کلیک راست کن و Open را بزن.",
          "برنامه را باز کن.",
        ],
      },
      web: {
        title: "وب (PWA)",
        size: "بدون فایل دانلودی",
        steps: [
          "سایت ai.skteam.ir را در کروم یا سافاری باز کن.",
          "در کروم منوی سه‌نقطه و بعد Install app یا Add to Home screen؛ در سافاری Share و بعد Add to Home Screen را بزن.",
          "نام SK Team را ببین و افزودن را بزن.",
        ],
      },
      iphone: {
        title: "آیفون",
        size: "بدون فایل دانلودی",
        steps: [
          "سایت را در سافاری آیفون باز کن.",
          "دکمهٔ Share (مربع با فلش) را بزن.",
          "Add to Home Screen را انتخاب کن و Add را بزن.",
        ],
      },
    },
  },
  en: {
    eyebrow: "SK Team app",
    title: "Download the SK Team app",
    lead: "Install the SK Team app on your phone or computer and open the panel faster. The Android, iPhone, Windows, macOS and web versions all open this same panel at ai.skteam.ir.",
    apkButton: "Download the Android app (APK)",
    apkNote: "The APK downloads directly from the official SK Team release.",
    windowsButton: "Download for Windows (Setup)",
    macButton: "Download for macOS (DMG)",
    desktopNote: "The Windows and macOS apps load the live site ai.skteam.ir and update automatically with every release.",
    guideLabel: "Install guide",
    guides: {
      android: {
        title: "Android (APK)",
        size: "Approx. size: 0.2 MB",
        steps: [
          "Download the APK file.",
          "Open the file and allow install from unknown sources if asked.",
          "Tap Install and open SK Team.",
        ],
      },
      windows: {
        title: "Windows (Setup)",
        size: "Approx. size: 116 MB",
        steps: [
          "Download the Setup file.",
          "Run the file.",
          "If SmartScreen appears, click More info and then Run anyway.",
          "Finish the install and open the app.",
        ],
      },
      mac: {
        title: "macOS (DMG)",
        size: "Approx. size: 215 MB",
        steps: [
          "Download the DMG file and open it.",
          "Drag the app icon to the Applications folder.",
          "The file is not signed by Apple; on first open, right-click the app and choose Open.",
          "Open the app.",
        ],
      },
      web: {
        title: "Web (PWA)",
        size: "No download file",
        steps: [
          "Open ai.skteam.ir in Chrome or Safari.",
          "In Chrome choose Install app or Add to Home screen from the menu; in Safari choose Share then Add to Home Screen.",
          "Check the name SK Team and tap Add.",
        ],
      },
      iphone: {
        title: "iPhone",
        size: "No download file",
        steps: [
          "Open the site in Safari on iPhone.",
          "Tap the Share button (square with arrow).",
          "Choose Add to Home Screen and tap Add.",
        ],
      },
    },
  },
  tr: {
    eyebrow: "SK Team uygulaması",
    title: "SK Team uygulamasını indir",
    lead: "SK Team uygulamasını telefonuna veya bilgisayarına yükle ve panele daha hızlı gir. Android, iPhone, Windows, macOS ve web sürümlerinin hepsi aynı ai.skteam.ir panelini açar.",
    apkButton: "Android uygulamasını indir (APK)",
    apkNote: "APK dosyası doğrudan resmi SK Team sürümünden indirilir.",
    windowsButton: "Windows sürümünü indir (Setup)",
    macButton: "macOS sürümünü indir (DMG)",
    desktopNote: "Windows ve macOS uygulamaları canlı ai.skteam.ir sitesini açar ve her sürümde otomatik güncellenir.",
    guideLabel: "Kurulum rehberi",
    guides: {
      android: {
        title: "Android (APK)",
        size: "Yaklaşık boyut: 0,2 MB",
        steps: [
          "APK dosyasını indir.",
          "Dosyayı aç ve sorulursa bilinmeyen kaynaklardan yüklemeye izin ver.",
          "Yükle'ye bas ve SK Team'i aç.",
        ],
      },
      windows: {
        title: "Windows (Setup)",
        size: "Yaklaşık boyut: 116 MB",
        steps: [
          "Setup dosyasını indir.",
          "Dosyayı çalıştır.",
          "SmartScreen uyarısı gelirse More info ve ardından Run anyway'e bas.",
          "Kurulumu bitir ve uygulamayı aç.",
        ],
      },
      mac: {
        title: "macOS (DMG)",
        size: "Yaklaşık boyut: 215 MB",
        steps: [
          "DMG dosyasını indir ve aç.",
          "Uygulama simgesini Applications klasörüne sürükle.",
          "Dosya Apple tarafından imzalı değil; ilk açılışta uygulamaya sağ tıkla ve Open'ı seç.",
          "Uygulamayı aç.",
        ],
      },
      web: {
        title: "Web (PWA)",
        size: "İndirme dosyası yok",
        steps: [
          "ai.skteam.ir sitesini Chrome veya Safari'de aç.",
          "Chrome'da üç nokta menüsünden Uygulamayı yükle veya Ana ekrana ekle'yi seç; Safari'de Paylaş ve ardından Ana Ekrana Ekle'yi seç.",
          "SK Team adını gör ve Ekle'ye bas.",
        ],
      },
      iphone: {
        title: "iPhone",
        size: "İndirme dosyası yok",
        steps: [
          "Siteyi iPhone'da Safari ile aç.",
          "Paylaş düğmesine (oklu kare) bas.",
          "Ana Ekrana Ekle'yi seç ve Ekle'ye bas.",
        ],
      },
    },
  },
};

export const INSTALL_BAR_TEXT: Record<AppLanguage, InstallBarText> = {
  fa: { bar: "اپ SK Team را نصب کن", cta: "نصب", dismiss: "بستن" },
  en: { bar: "Install the SK Team app", cta: "Install", dismiss: "Close" },
  tr: { bar: "SK Team uygulamasını yükle", cta: "Yükle", dismiss: "Kapat" },
};

/** Exactly three lines, kept in a tuple so the panel and the public page always show all three. */
export const ANDROID_INSTALL_STEPS_FA = DOWNLOAD_TEXT.fa.guides.android.steps;
