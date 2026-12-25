import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, ArrowUpRight, Check, HelpCircle, Languages, Menu, Smartphone, X } from "lucide-react";
import { applySeo } from "@/lib/seo";
import { APP_LANGUAGE_LABELS, directionOf, readStoredLanguage, saveStoredLanguage, type AppLanguage } from "@/lib/appLanguage";
import { DOWNLOAD_TEXT } from "@/lib/downloadContent";
import { DownloadButtons, DownloadGuides } from "@/components/system/DownloadView";
import InstallAppBar from "@/components/system/InstallAppBar";
import {
  NAV_LABELS,
  PUBLIC_NAV_ITEMS,
  PUBLIC_UI,
  publicFaqFor,
  publicPageFor,
  type PublicFaqItem,
  type PublicPage,
  type PublicPageKey,
} from "./publicI18n";

const ORIGIN = "https://ai.skteam.ir";
const LANGUAGE_STORAGE_KEY = "sk-public-language";

/** The card the owner registered in the panel. Shown on the terms page. */
export const TERMS_CARD_NUMBER = "۶۱۰۴-۳۳۷۸-۷۲۱۱-۱۱۱۵";
export const TERMS_CARD_HOLDER = "صداقت مقدم";

export const CONTACT_LINKS: Array<{ href: string; label: string }> = [
  { href: "https://skteam.ir", label: "سایت SK Team" },
  { href: "https://t.me/Siavashska", label: "تلگرام مالک" },
];

const organizationJsonLd = {
  "@context": "https://schema.org",
  "@type": "Organization",
  name: "SK Team",
  url: ORIGIN,
  logo: `${ORIGIN}/skteam-ring.png`,
  sameAs: ["https://skteam.ir", "https://t.me/Siavashska", ORIGIN],
};

const softwareJsonLd = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "دستیار هوشمند SK Team",
  applicationCategory: "BusinessApplication",
  operatingSystem: "Web, Android, Windows, macOS",
  inLanguage: "fa-IR",
  url: ORIGIN,
  description: "دستیار هوشمند فارسی برای گفت‌وگو، کدنویسی، ساخت عکس و ویدیو، موسیقی و صدا در یک پنل خصوصی.",
  offers: { "@type": "Offer", price: "0", priceCurrency: "IRR", description: "اعتبار هدیهٔ شروع" },
};

const FAQ: PublicFaqItem[] = [
  { q: "برای شروع باید ثبت‌نام کنم؟", a: "نه. می‌توانی بدون ثبت‌نام و به‌صورت مهمان چند پاسخ رایگان بگیری و پنل را ببینی. برای ادامه، ذخیرهٔ کارها و اعتبار بیشتر یک حساب رایگان بساز." },
  { q: "مهمان چقدر می‌تواند استفاده کند؟", a: "هر مهمان یک اعتبار کوچک رایگان دارد. وقتی این اعتبار تمام شد، پیام روشن می‌بینی و می‌توانی با ساخت حساب رایگان ادامه بدهی." },
  { q: "چه کارهایی می‌توانم انجام دهم؟", a: "گفت‌وگو و پرسش، کمک در نوشتن و کدنویسی، ساخت عکس، و ساخت فیلم و آهنگ. همه‌چیز در یک پنل فارسی و ساده جمع شده است." },
  { q: "اعتبار چگونه مصرف می‌شود؟", a: "هر پاسخ در بخش گفت‌وگو، کدنویسی و ساخت عکس مقدار کمی از اعتبار تو کم می‌کند. مصرف هر روز در صفحهٔ اعتبار قابل مشاهده است." },
  { q: "هزینهٔ ساخت فیلم و آهنگ چطور است؟", a: "ساخت فیلم و آهنگ از اعتبار جدا حساب می‌شود. قبل از ثبت درخواست، هزینهٔ همان کار را می‌بینی. با زدن دکمه یک فاکتور ثبت می‌شود و کار فقط بعد از پرداخت و تأیید مالک برای حساب تو شروع می‌شود." },
  { q: "کد دعوت چطور کار می‌کند؟", a: "هر عضو یک لینک دعوت دارد. وقتی دوست شما با آن لینک ثبت‌نام کند و اولین پاسخ واقعی را بگیرد، هر دو نفر اعتبار هدیه می‌گیرید." },
];

const inviteContent = {
  title: "دعوت دوستان به SK Team | اعتبار هدیه",
  description: "با لینک دعوت خود دوستانتان را به دستیار هوشمند SK Team دعوت کنید و بعد از اولین استفادهٔ واقعی، هر دو نفر اعتبار هدیه بگیرید.",
  h1: "دعوت دوستان، اعتبار هدیه برای هر دو نفر",
  lead: "لینک دعوت خود را بفرستید. وقتی دوست شما ثبت‌نام کند و اولین پاسخ واقعی را بگیرد، پاداش به حساب هر دو نفر اضافه می‌شود.",
  points: ["هر عضو یک کد یکتا دارد.", "پاداش فقط بعد از اولین استفادهٔ واقعی پرداخت می‌شود.", "آمار دعوت‌ها در صفحهٔ دعوت پنل دیده می‌شود."],
};

/** Real Persian content for the pages that search engines may index. */
export default function PublicSite({ path }: { path: string }) {
  const clean = path.replace(/^\//, "").split("?")[0];
  const key = (clean || "home") as PublicPageKey;
  const [language, setLanguage] = useState<AppLanguage>(() =>
    typeof window === "undefined" ? "fa" : readStoredLanguage(LANGUAGE_STORAGE_KEY),
  );
  const [menuOpen, setMenuOpen] = useState(false);

  const dir = directionOf(language);
  const ui = PUBLIC_UI[language] ?? PUBLIC_UI.fa;
  const page = publicPageFor(language, key, PAGES);
  const faq = publicFaqFor(language, FAQ);
  const download = DOWNLOAD_TEXT[language] ?? DOWNLOAD_TEXT.fa;
  const navLabel = (item: PublicPageKey) => NAV_LABELS[language]?.[item] ?? NAV_LABELS.fa[item];
  const startGuestLabel = ui.startGuest || "شروع مهمان";
  const canonicalPath = key === "home" ? "/" : `/${key}`;
  const isActive = (itemPath: string) => (key === "home" ? itemPath === "/" : itemPath === `/${key}`);
  const Arrow = dir === "rtl" ? ArrowLeft : ArrowRight;

  const faqJsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faq.map(item => ({ "@type": "Question", name: item.q, acceptedAnswer: { "@type": "Answer", text: item.a } })),
  };

  useEffect(() => {
    applySeo({
      title: page.title,
      description: page.description,
      path: canonicalPath,
      jsonLd: key === "faq"
        ? [faqJsonLd, organizationJsonLd]
        : key === "home"
          ? [organizationJsonLd, softwareJsonLd, faqJsonLd]
          : [softwareJsonLd, organizationJsonLd],
    });
    // The page language wins over the Persian SEO defaults, including the Turkish direction.
    document.documentElement.lang = language;
    document.documentElement.dir = dir;
  }, [key, canonicalPath, page.title, page.description, language, dir]);

  useEffect(() => {
    saveStoredLanguage(LANGUAGE_STORAGE_KEY, language);
  }, [language]);

  useEffect(() => {
    return () => {
      document.documentElement.lang = "fa";
      document.documentElement.dir = "rtl";
    };
  }, []);

  useEffect(() => {
    setMenuOpen(false);
  }, [key]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [menuOpen]);

  const handleLanguage = (value: string) => {
    if (value === "fa" || value === "en" || value === "tr") setLanguage(value);
  };

  return (
    <div className={`public-site${menuOpen ? " menu-open" : ""}`} dir={dir} lang={language}>
      <header className="public-header">
        <div className="public-header-start">
          <button
            type="button"
            className="public-menu-toggle"
            aria-expanded={menuOpen}
            aria-controls="public-mobile-menu"
            aria-label={menuOpen ? ui.closeMenu : ui.menu}
            onClick={() => setMenuOpen(value => !value)}
          >
            {menuOpen ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}
          </button>
          <nav className="public-nav" aria-label={ui.navLabel}>
            {PUBLIC_NAV_ITEMS.map(item => (
              <a key={item.path} href={item.path} className={isActive(item.path) ? "active" : ""} aria-current={isActive(item.path) ? "page" : undefined}>
                {navLabel(item.key)}
              </a>
            ))}
          </nav>
        </div>
        <a className="public-logo" href="/" aria-label="SK Team">
          <img src="/skteam-ring.png" alt="SK Team" width={52} height={52} />
        </a>
        <div className="public-header-end">
          <label className="public-language">
            <Languages size={15} aria-hidden="true" />
            <select value={language} onChange={event => handleLanguage(event.target.value)} aria-label={ui.language} title={ui.language}>
              {(["fa", "en", "tr"] as AppLanguage[]).map(code => (
                <option key={code} value={code}>{APP_LANGUAGE_LABELS[code]}</option>
              ))}
            </select>
          </label>
          <a className="public-button public-login" href="/login">{ui.login}</a>
        </div>
      </header>

      {menuOpen && (
        <div id="public-mobile-menu" className="public-mobile-menu">
          <nav aria-label={ui.navLabel}>
            {PUBLIC_NAV_ITEMS.map(item => (
              <a key={item.path} href={item.path} className={isActive(item.path) ? "active" : ""} onClick={() => setMenuOpen(false)}>
                {navLabel(item.key)}
              </a>
            ))}
            <a href="/download" onClick={() => setMenuOpen(false)}>{navLabel("download")}</a>
          </nav>
          <div className="public-mobile-cta">
            <a className="public-link" href="/chat">{startGuestLabel}</a>
            <a className="public-link" href="/invite">{ui.inviteFriends}</a>
          </div>
        </div>
      )}

      {key === "home" && <InstallAppBar language={language} href="/download" />}

      <main>
        <section className={`public-hero${key === "download" ? " public-hero-download" : ""}`}>
          <span className="eyebrow">{page.eyebrow}</span>
          <h1>{page.h1}</h1>
          <p>{page.lead}</p>
          {key === "download" ? (
            <>
              <div className="public-actions">
                <DownloadButtons language={language} />
                <a className="public-link" href="/chat">{startGuestLabel} <Arrow size={14} aria-hidden="true" /></a>
              </div>
              <small className="download-apk-note">{download.apkNote} {download.desktopNote}</small>
            </>
          ) : (
            <>
              <div className="public-actions">
                <a className="public-button" href="/login">{page.cta}</a>
                <a className="public-link" href="/chat">{ui.trialLink} <Arrow size={14} aria-hidden="true" /></a>
                <a className="public-link" href="/download"><Smartphone size={15} aria-hidden="true" /> {ui.downloadApp}</a>
              </div>
              {key === "home" && <DownloadButtons language={language} compact className="public-home-downloads" />}
            </>
          )}
        </section>

        {key === "download" && <DownloadGuides language={language} className="public-download-guides" />}

        {page.sections.map(section => (
          <section className="public-section" key={section.title}>
            <h2>{section.title}</h2>
            <p>{section.text}</p>
            {section.items.length > 0 && (
              <ul className="public-list">
                {section.items.map(item => <li key={item}><Check size={15} />{item}</li>)}
              </ul>
            )}
            {section.links && section.links.length > 0 && (
              <div className="public-link-grid">
                {section.links.map(link => <a key={link.href} href={link.href} {...(link.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}>{link.label} <ArrowUpRight size={14} /></a>)}
              </div>
            )}
          </section>
        ))}

        {(key === "faq" || key === "home") && (
          <section className="public-section">
            <h2>{ui.faqTitle}</h2>
            <div className="public-faq">
              {faq.map(item => (
                <details key={item.q}>
                  <summary><HelpCircle size={15} /> {item.q}</summary>
                  <p>{item.a}</p>
                </details>
              ))}
            </div>
          </section>
        )}

        <section className="public-section public-links">
          <h2>{ui.startTitle}</h2>
          <div className="public-link-grid">
            {PUBLIC_NAV_ITEMS.map(item => <a key={item.path} href={item.path}>{navLabel(item.key)} <ArrowUpRight size={14} /></a>)}
            <a href="/download">{navLabel("download")} <ArrowUpRight size={14} /></a>
          </div>
        </section>
      </main>

      <footer className="public-footer">
        <span>© {new Date().getFullYear()} SK Team</span>
        <nav aria-label={ui.footerNavLabel}>
          {PUBLIC_NAV_ITEMS.map(item => <a key={item.path} href={item.path}>{navLabel(item.key)}</a>)}
          <a href="/download">{ui.downloadApp}</a>
          <a href="/invite">{ui.footerInvite}</a>
          <a href="/login">{ui.footerLogin}</a>
          <a href="/signup">{ui.footerSignup}</a>
          {(language === "fa" ? CONTACT_LINKS : page.sections.find(section => section.links?.some(link => link.href === "https://skteam.ir"))?.links ?? []).map(link => (
            <a key={link.href} href={link.href} target="_blank" rel="noopener noreferrer">{link.label}</a>
          ))}
        </nav>
      </footer>
    </div>
  );
}

const PAGES: Record<PublicPageKey, PublicPage> = {
  home: {
    title: "دستیار هوشمند SK Team | چت، کدنویسی و ساخت عکس با هوش مصنوعی فارسی",
    description: "دستیار هوشمند فارسی SK Team برای گفت‌وگو، کدنویسی، ساخت عکس و ویدیو، موسیقی و صدا. بدون ثبت‌نام امتحان کن و چند پاسخ رایگان بگیر.",
    eyebrow: "SK TEAM · دستیار هوشمند فارسی",
    h1: "دستیار هوشمند فارسی برای گفت‌وگو، کدنویسی و ساخت محتوا",
    lead: "SK Team یک پنل هوش مصنوعی فارسی است: چت هوشمند، کدنویسی، ساخت عکس و ویدیو، موسیقی و صدا در یک فضای کاری خصوصی. بدون ثبت‌نام شروع کن و چند پاسخ رایگان بگیر.",
    cta: "ورود یا ساخت حساب رایگان",
    sections: [
      { title: "درباره ما", text: "SK Team یک فضای کار خصوصی هوش مصنوعی فارسی است. هدف ما ساده است: کار روزمره با هوش مصنوعی راحت، شفاف و قابل اعتماد باشد.", items: ["رابط کامل فارسی و راست‌به‌چپ", "مصرف و اعتبار شفاف", "کارهای شما در فضای خصوصی حساب خودتان می‌ماند"] },
      { title: "امکانات پنل", text: "همهٔ ابزارهای لازم برای کار روزمره در یک جا: گفت‌وگوی هوشمند، کدنویسی، تصویر، ویدیو، موسیقی و صدا. خروجی هر کار در حساب شما ذخیره می‌شود.", items: ["گفت‌وگو و پرسش فارسی", "کمک در نوشتن و کدنویسی", "ساخت عکس از توضیح متنی", "ساخت فیلم و آهنگ با هزینهٔ جدا"] },
      { title: "هزینه‌ها", text: "شروع با اعتبار هدیه رایگان است. بعد از آن اعتبار را شارژ می‌کنید و هر پاسخ مقدار کمی از آن کم می‌شود. ساخت فیلم و آهنگ هزینهٔ جدا دارد و قبل از ثبت درخواست، مبلغ آن را می‌بینید.", items: ["اعتبار هدیهٔ شروع برای هر حساب", "هزینهٔ هر تصویر و پاسخ پیش از انجام روشن است", "ساخت فیلم و آهنگ جدا از اعتبار گفت‌وگو حساب می‌شود"] },
      { title: "قوانین و مقررات", text: "استفاده از پنل با حساب شخصی و رعایت قوانین محتوا انجام می‌شود. محتوای غیرقانونی، تهدیدآمیز یا آسیب‌زا مجاز نیست. متن کامل شرایط استفاده، حریم خصوصی و قوانین محتوا در صفحهٔ قوانین آمده است.", items: ["حساب شخصی را با دیگران به اشتراک نگذار", "محتوای غیرقانونی یا آسیب‌زا نساز", "خرابی یا سوءاستفاده را به پشتیبانی اطلاع بده"], links: [{ href: "/terms", label: "مطالعهٔ کامل قوانین و مقررات" }] },
      { title: "تماس با ما", text: "برای ارتباط با تیم SK Team از راه‌های زیر در دسترس هستیم.", items: [], links: [{ href: "https://skteam.ir", label: "سایت SK Team", external: true }, { href: "https://t.me/Siavashska", label: "تلگرام Siavashska", external: true }] },
    ],
  },
  features: {
    title: "امکانات دستیار هوشمند SK Team",
    description: "گفت‌وگوی فارسی، کدنویسی، ساخت عکس و ویدیو، موسیقی و صدا در یک پنل خصوصی با مصرف شفاف و شروع رایگان.",
    eyebrow: "امکانات",
    h1: "یک پنل، همهٔ کارهای هوش مصنوعی",
    lead: "گفت‌وگو، کدنویسی، تصویر، ویدیو، موسیقی و صدا از یک فضای کار خصوصی. هر کار مصرف و گزارش خودش را دارد و هیچ چیز ساختگی نمایش داده نمی‌شود.",
    cta: "شروع رایگان",
    sections: [
      { title: "گفت‌وگو با دستیار", text: "پاسخ فارسی با لحن دوستانه و روشن. تاریخچهٔ گفت‌وگو ذخیره می‌شود و می‌توانید ادامه دهید یا گفت‌گوی تازه بسازید.", items: ["پاسخ فارسی و روان", "پیوست فایل و پیام صوتی", "ذخیرهٔ گفت‌وگوها در حساب شما"] },
      { title: "کدنویسی", text: "درخواست کد، توضیح کد و کار روی فایل‌ها در بخش کدنویسی. پاسخ‌ها به زبان خودتان می‌آید و می‌توانید ادامه دهید.", items: ["کمک در نوشتن و اصلاح کد", "توضیح خطاها به زبان ساده", "ادامهٔ گفت‌وگو در همان بخش"] },
      { title: "تصویر، ویدیو، موسیقی و صدا", text: "ساخت عکس با نوشتن توضیح، و ساخت فیلم و آهنگ با ثبت درخواست جدا. اگر بخشی آماده نباشد، پنل پیام روشن می‌دهد و اعتباری کم نمی‌شود.", items: ["ساخت عکس از توضیح متنی", "ساخت فیلم و آهنگ با فاکتور و هزینهٔ جدا", "ذخیرهٔ خروجی در فضای خصوصی حساب"] },
      { title: "امنیت و شفافیت", text: "داده‌های شما در فضای خصوصی حساب شما می‌ماند. مصرف اعتبار شفاف است و می‌توانید تاریخچهٔ آن را ببینید.", items: ["دفترکل اعتبار برای هر تراکنش", "پیام روشن به‌جای خطای خام", "دعوت دوستان با پاداش"] },
    ],
  },
  pricing: {
    title: "تعرفه و اعتبار | دستیار هوشمند SK Team",
    description: "اعتبار هدیهٔ شروع، بسته‌های اعتبار و مصرف شفاف. ساخت فیلم و آهنگ هزینهٔ جدا دارد و قبل از ثبت درخواست نمایش داده می‌شود.",
    eyebrow: "تعرفه",
    h1: "اعتبار شفاف، بدون هزینهٔ پنهان",
    lead: "هر عضو با اعتبار هدیهٔ شروع کار می‌کند. مهمان هم می‌تواند بدون ثبت‌نام چند پاسخ رایگان بگیرد. بعد از آن بسته‌های اعتبار را از پنل می‌خرید و مصرف هر پاسخ در دفترکل ثبت می‌شود.",
    cta: "ساخت حساب و دریافت هدیه",
    sections: [
      { title: "چطور حساب می‌شود؟", text: "هزینهٔ هر پاسخ گفت‌وگو، کدنویسی و ساخت عکس پیش از انجام روشن است و از اعتبار کم می‌شود. برای فیلم و آهنگ، هزینهٔ همان کار جدا محاسبه می‌شود و قبل از ثبت درخواست نمایش داده می‌شود.", items: ["هزینهٔ هر بخش پیش از شروع نمایش داده می‌شود.", "مصرف امروز و هفت روز اخیر قابل مشاهده است.", "موجودی همیشه از دفترکل خوانده می‌شود."] },
      { title: "ساخت فیلم و آهنگ", text: "ساخت فیلم و آهنگ با اعتبار گفت‌وگو پرداخت نمی‌شود. با زدن دکمه، فاکتور همان کار ثبت می‌شود و بعد از پرداخت و تأیید مالک، ساخت برای حساب شما شروع می‌شود.", items: ["مبلغ پیش از ثبت فاکتور نمایش داده می‌شود.", "کار فقط بعد از تأیید پرداخت اجرا می‌شود.", "وضعیت فاکتورها همیشه در پنل قابل مشاهده است."] },
      { title: "بسته‌ها", text: "بسته‌های اعتبار با مبلغ و تعداد اعتبار مشخص در پنل نمایش داده می‌شوند. پرداخت با کارت به کارت انجام می‌شود و بعد از تأیید، اعتبار به حساب شما اضافه می‌شود.", items: ["سفارش تا تأیید مالک در انتظار می‌ماند.", "بعد از تأیید، اعتبار به حساب اضافه می‌شود.", "تاریخچهٔ سفارش‌ها همیشه در دسترس است."] },
      { title: "اعتبار کم", text: "اگر موجودی برای ادامهٔ کار کافی نباشد، پنل در جای درست پیام روشن نشان می‌دهد و لینک خرید می‌گذارد.", items: ["پیام روشن به‌جای خطای خام.", "امکان شارژ اعتبار بعد از تأیید مالک."] },
    ],
  },
  faq: {
    title: "پرسش‌های پرتکرار | SK Team",
    description: "پاسخ کوتاه به پرسش‌های رایج دربارهٔ ثبت‌نام، استفادهٔ مهمان، اعتبار، ساخت عکس و هزینهٔ جداگانهٔ فیلم و آهنگ.",
    eyebrow: "پرسش‌ها",
    h1: "پرسش‌های پرتکرار",
    lead: "کوتاه و روشن. اگر پاسخ پرسش شما اینجا نبود، از پنل پیام بفرستید.",
    cta: "ورود به پنل",
    sections: [],
  },
  about: {
    title: "دربارهٔ SK Team",
    description: "SK Team یک پنل خصوصی هوش مصنوعی فارسی است: گفت‌وگو، کدنویسی، رسانه و اعتبار شفاف برای کار روزمره.",
    eyebrow: "درباره ما",
    h1: "دستیار فارسی، ساخته‌شده برای کار روزمره",
    lead: "SK Team یک فضای کار خصوصی هوش مصنوعی فارسی است. هدف ساده است: کار انجام شود، هزینه روشن باشد و داده شما جای اشتباه نرود.",
    cta: "دیدن امکانات",
    sections: [
      { title: "اصول کار ما", text: "هیچ عدد ساختگی نمایش نمی‌دهیم. اگر چیزی آماده نیست، همان را می‌گوییم.", items: ["پیام روشن به‌جای خطای خام.", "هزینهٔ هر کار پیش از انجام روشن است.", "کارهای شما در فضای خصوصی حساب می‌ماند."] },
      { title: "برای چه کسانی؟", text: "برای کسانی که به یک دستیار فارسی قابل اعتماد برای نوشتن، کد زدن و ساختن محتوا نیاز دارند.", items: ["افراد و تیم‌ها برای کار روزمره", "شروع رایگان و بدون ثبت‌نام برای امتحان", "دعوت دوستان با پاداش"] },
    ],
  },
  coding: {
    title: "دستیار کدنویسی فارسی | SK Team",
    description: "کدنویسی با هوش مصنوعی: نوشتن کد، توضیح خطا و بازبینی فایل، با پاسخ فارسی و مصرف شفاف.",
    eyebrow: "کدنویسی",
    h1: "کدنویسی با پاسخ فارسی",
    lead: "بخش کدنویسی برای کار روی کد ساخته شده است: نوشتن تابع، توضیح خطا، بازبینی فایل و پیشنهاد تست. پاسخ‌ها به زبان خودتان می‌آید و می‌توانید ادامه دهید.",
    cta: "شروع کدنویسی",
    sections: [
      { title: "در عمل", text: "کد را بفرستید یا فایل را پیوست کنید. پاسخ با همان زبان شما می‌آید و می‌توانید در همان گفت‌وگو ادامه دهید.", items: ["پیوست فایل متنی", "تاریخچهٔ گفت‌وگو", "مصرف اعتبار در همان پیام"] },
      { title: "برای شروع", text: "بدون ثبت‌نام هم می‌توانید بخش کدنویسی را امتحان کنید و چند پاسخ رایگان بگیرید. برای ذخیرهٔ کارها یک حساب رایگان بسازید.", items: ["شروع مهمان بدون ثبت‌نام", "ذخیرهٔ گفت‌وگوها بعد از ساخت حساب", "پیام روشن وقتی اعتبار مهمان تمام شود"] },
    ],
  },
  media: {
    title: "ساخت عکس، ویدیو، موسیقی و صدا | SK Team",
    description: "ساخت تصویر، ویدیو، موسیقی و صدا در یک پنل فارسی. ساخت فیلم و آهنگ هزینهٔ جدا از اعتبار دارد و بعد از تأیید مالک اجرا می‌شود.",
    eyebrow: "رسانه",
    h1: "عکس، ویدیو، موسیقی و صدا در یک جا",
    lead: "عکس را با نوشتن توضیح بسازید. فیلم و آهنگ هزینهٔ جدا از اعتبار دارند؛ مبلغ همان کار را قبل از ثبت می‌بینید و ساخت بعد از پرداخت و تأیید مالک شروع می‌شود.",
    cta: "ورود به استودیو",
    sections: [
      { title: "ساخت عکس", text: "توضیح عکس را بنویسید و عکس تازه بسازید. نتیجه مستقیم در فضای خصوصی حساب شما ذخیره می‌شود و می‌توانید دانلود کنید.", items: ["هزینهٔ ثابت برای هر تصویر", "دانلود و ذخیره در فایل‌های شما"] },
      { title: "ساخت فیلم", text: "صحنه، مدت و سبک فیلم را مشخص کنید. هزینهٔ ساخت فیلم جدا از اعتبار گفت‌وگو است و پیش از ثبت فاکتور نمایش داده می‌شود. ساخت فقط بعد از پرداخت و تأیید مالک برای حساب شما اجرا می‌شود.", items: ["فاکتور جدا با مبلغ روشن", "وضعیت «در انتظار تأیید مالک» تا تأیید پرداخت", "اجرا فقط برای حساب همان عضو"] },
      { title: "ساخت آهنگ", text: "سبک، حس و ترانه را وارد کنید. هزینهٔ ساخت آهنگ جدا از اعتبار است و با ثبت فاکتور و تأیید مالک، آهنگ برای حساب شما ساخته می‌شود.", items: ["هزینهٔ جدا از اعتبار", "تأیید مالک قبل از ساخت", "دانلود خروجی بعد از آماده شدن"] },
    ],
  },
  terms: {
    title: "تعرفه، شرایط استفاده، حریم خصوصی و قوانین محتوا | SK Team",
    description: "تعرفهٔ سطح‌ها و سهمیه‌ها، شمارهٔ کارت واریز، شرایط استفاده، حریم خصوصی و قوانین محتوای دستیار هوشمند SK Team.",
    eyebrow: "تعرفه و قوانین",
    h1: "تعرفه، شرایط استفاده و قوانین",
    lead: "همه‌چیز کوتاه و روشن: چطور حساب می‌شود، چطور پرداخت می‌کنید، چه داده‌ای نگه می‌داریم و چه محتوایی مجاز نیست.",
    cta: "ساخت حساب",
    sections: [
      {
        title: "تعرفه و سهمیه‌ها",
        text: "هر عضو با اعتبار هدیهٔ شروع کار می‌کند. مهمان هم بدون ثبت‌نام یک اعتبار کوچک رایگان دارد. بعد از آن، مصرف هر پاسخ از دفترکل اعتبار کم می‌شود. سقف روزانهٔ پیام و مصرف برای هر عضو جدا تنظیم می‌شود؛ وقتی سقف پر شود، پیام روشن می‌بینید و فردا دوباره می‌توانید ادامه بدهید.",
        items: [
          "گفت‌وگو و کدنویسی: بر اساس مقدار استفاده محاسبه می‌شود.",
          "عکس: هزینهٔ ثابت برای هر تصویر.",
          "ساخت فیلم و آهنگ: هزینهٔ جدا از اعتبار، با فاکتور و تأیید مالک.",
          "مصرف امروز و هفت روز اخیر همیشه در صفحهٔ اعتبار دیده می‌شود.",
        ],
      },
      {
        title: "پرداخت و شمارهٔ کارت",
        text: "پرداخت با کارت به کارت انجام می‌شود. مبلغ را به شمارهٔ کارت زیر واریز کنید و شمارهٔ پیگیری را از صندوق پیام برای مالک بفرستید. بعد از تأیید، اعتبار یا سفارش شما فعال می‌شود.",
        items: [
          `شمارهٔ کارت: ${TERMS_CARD_NUMBER}`,
          `نام صاحب حساب: ${TERMS_CARD_HOLDER}`,
          "بعد از واریز، شمارهٔ پیگیری را بفرستید.",
          "تا تأیید مالک، سفارش در وضعیت «در انتظار» می‌ماند.",
        ],
      },
      {
        title: "شرایط استفاده",
        text: "استفاده از پنل با حساب شخصی خودتان است. مسئولیت محتوایی که می‌فرستید با شماست. تلاش برای دور زدن سقف‌ها یا آسیب به سرویس باعث محدود شدن حساب می‌شود.",
        items: [
          "حساب خود را با دیگران به اشتراک نگذارید.",
          "سقف مصرف و قواعد پنل را رعایت کنید.",
          "خرابی یا سوءاستفاده را به پشتیبانی اطلاع بدهید.",
          "حساب متخلف ممکن است موقتاً محدود شود.",
        ],
      },
      {
        title: "حریم خصوصی",
        text: "گفتگوها و فایل‌ها در فضای خصوصی حساب شما ذخیره می‌شوند و لینک عمومی ندارند. اطلاعات داخلی سرویس فقط در سرور نگه‌داری می‌شود و در اختیار دیگران قرار نمی‌گیرد.",
        items: [
          "فایل‌ها در فضای خصوصی حساب ذخیره می‌شوند.",
          "لینک اشتراک گفتگو فقط خواندنی است و هر وقت بخواهید لغو می‌شود.",
          "اطلاعات داخلی سرویس محرمانه می‌ماند.",
          "گزارش رویدادهای لازم برای پیگیری نگه‌داری می‌شود.",
        ],
      },
      {
        title: "قوانین محتوا",
        text: "محتوای زیان‌آور، غیرقانونی، تهدیدآمیز، آزارگرانه یا نقض حق دیگران مجاز نیست. محتوای مربوط به آسیب به کودکان، بدافزار و جعل هویت جایی در این پنل ندارد.",
        items: [
          "محتوای غیرقانونی یا تهدیدآمیز ممنوع است.",
          "نقض حق نشر و حق دیگران مجاز نیست.",
          "ساخت بدافزار و محتوای آسیب‌زا ممنوع است.",
          "محتوای متخلف ممکن است حذف و حساب محدود شود.",
        ],
      },
    ],
  },
  invite: {
    title: inviteContent.title,
    description: inviteContent.description,
    eyebrow: "دعوت",
    h1: inviteContent.h1,
    lead: inviteContent.lead,
    cta: "ساخت حساب",
    sections: [{ title: "قاعدهٔ پاداش", text: "پاداش بعد از اولین پاسخ واقعی پرداخت می‌شود، نه فقط با ثبت‌نام.", items: inviteContent.points }],
  },
  download: {
    title: "دانلود اپلیکیشن SK Team",
    description: "اپ SK Team را برای ویندوز، مک، اندروید (APK) یا نسخهٔ وب (PWA) نصب کن و دستیار هوشمندت را سریع‌تر باز کن.",
    eyebrow: "اپلیکیشن SK Team",
    h1: "اپ SK Team را روی گوشی یا کامپیوتر نصب کن",
    lead: "نسخهٔ ویندوز، مک، اندروید (APK) یا نسخهٔ وب (PWA) را انتخاب کن. همه همین پنل ai.skteam.ir را باز می‌کنند.",
    cta: "دانلود اپلیکیشن اندروید",
    sections: [],
  },
};

export const PUBLIC_PATHS = ["/", "/features", "/pricing", "/faq", "/about", "/coding", "/media", "/invite", "/terms", "/download"];

/** The sign-in and sign-up pages are public and indexable too. */
export const INDEXABLE_AUTH_PATHS = ["/login", "/signup"] as const;
