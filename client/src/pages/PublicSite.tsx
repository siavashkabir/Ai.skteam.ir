import { useEffect } from "react";
import { ArrowLeft, ArrowUpRight, Check, Code2, Film, HelpCircle, Layers, Sparkles, Wallet } from "lucide-react";
import { applySeo } from "@/lib/seo";

type PageKey = "home" | "features" | "pricing" | "faq" | "about" | "coding" | "media" | "invite" | "terms";
type Language = "fa" | "en" | "tr";

const ORIGIN = "https://ai.skteam.ir";

/** The card the owner registered in the panel. Shown on the terms page. */
export const TERMS_CARD_NUMBER = "۶۱۰۴-۳۳۷۸-۷۲۱۱-۱۱۱۵";
export const TERMS_CARD_HOLDER = "صداقت مقدم";

const NAV: Array<{ path: string; label: string }> = [
  { path: "/", label: "خانه" },
  { path: "/features", label: "امکانات" },
  { path: "/coding", label: "کدنویسی" },
  { path: "/media", label: "رسانه" },
  { path: "/pricing", label: "تعرفه" },
  { path: "/terms", label: "تعرفه و قوانین" },
  { path: "/faq", label: "پرسش‌ها" },
  { path: "/about", label: "درباره ما" },
];

export const CONTACT_LINKS = [
  { href: "https://skteam.ir", label: "سایت SK Team" },
  { href: "https://t.me/Siavashska", label: "تلگرام مالک" },
] as const;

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
  operatingSystem: "Web, Android",
  inLanguage: "fa-IR",
  url: ORIGIN,
  description: "دستیار هوشمند فارسی برای گفت‌وگو، کدنویسی، ساخت عکس و ویدیو، موسیقی و صدا در یک پنل خصوصی.",
  offers: { "@type": "Offer", price: "0", priceCurrency: "IRR", description: "اعتبار هدیهٔ شروع" },
};

const FAQ: Array<{ q: string; a: string }> = [
  { q: "برای استفاده باید ثبت‌نام کنم؟", a: "بله. با ایمیل ثبت‌نام می‌کنید و بلافاصله اعتبار هدیهٔ شروع به حساب شما اضافه می‌شود." },
  { q: "آیا نام مدل‌ها را می‌بینم؟", a: "نه. در پنل عضو فقط «دستیار هوشمند SK» دیده می‌شود؛ انتخاب مدل و کلیدها کار مدیر است." },
  { q: "اعتبار چگونه مصرف می‌شود؟", a: "هر پاسخ بر اساس تعداد توکن مصرفی و قیمتی که مدیر تعیین کرده از دفترکل اعتبار کم می‌شود. ریز مصرف در صفحهٔ اعتبار قابل مشاهده است." },
  { q: "عکس و ویدیو هم ساخته می‌شود؟", a: "بله، اگر مدیر برای آن گروه مدل و کلید فعال کرده باشد. اگر فعال نباشد، پیام روشن می‌بینید و هیچ خروجی ساختگی نمایش داده نمی‌شود." },
  { q: "کد دعوت چطور کار می‌کند؟", a: "هر عضو یک لینک دعوت دارد. وقتی دوست شما با آن لینک ثبت‌نام کند و اولین پاسخ واقعی را بگیرد، هر دو نفر اعتبار هدیه می‌گیرید." },
  { q: "مدل روی دستگاه چیست؟", a: "یک مدل کوچک که فقط در مرورگر کروم با WebGPU اجرا می‌شود. بدون کلید و بدون اعتبار کار می‌کند و متن شما به سرور نمی‌رود." },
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
  const key = (clean || "home") as PageKey;
  const page = PAGES[key] ?? PAGES.home;
  const canonicalPath = key === "home" ? "/" : `/${key}`;
  const faqJsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: FAQ.map(item => ({ "@type": "Question", name: item.q, acceptedAnswer: { "@type": "Answer", text: item.a } })),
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
  }, [key, canonicalPath, page.title, page.description]);

  return (
    <div className="public-site" dir="rtl">
      <header className="public-header">
        <a className="public-brand" href="/"><img src="/skteam-ring.png" alt="نشان SK Team" width={36} height={36} /><span><strong>Ai.Skteam</strong><small>دستیار هوشمند SK Team</small></span></a>
        <nav className="public-nav" aria-label="صفحه‌های عمومی">
          {NAV.map(item => <a key={item.path} href={item.path} className={(key === "home" ? item.path === "/" : item.path === `/${key}`) ? "active" : ""}>{item.label}</a>)}
        </nav>
        <div className="public-cta">
          <a className="public-link" href="/invite">دعوت دوستان</a>
          <a className="public-button" href="/login">ورود</a>
        </div>
      </header>

      <main>
        <section className="public-hero">
          <span className="eyebrow">{page.eyebrow}</span>
          <h1>{page.h1}</h1>
          <p>{page.lead}</p>
          <div className="public-actions">
            <a className="public-button" href="/login">{page.cta}</a>
            <a className="public-link" href="/features">همهٔ امکانات <ArrowLeft size={14} /></a>
          </div>
        </section>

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
            <h2>پرسش‌های پرتکرار</h2>
            <div className="public-faq">
              {FAQ.map(item => (
                <details key={item.q}>
                  <summary><HelpCircle size={15} /> {item.q}</summary>
                  <p>{item.a}</p>
                </details>
              ))}
            </div>
          </section>
        )}

        <section className="public-section public-links">
          <h2>از کجا شروع کنم؟</h2>
          <div className="public-link-grid">
            {NAV.map(item => <a key={item.path} href={item.path}>{item.label} <ArrowUpRight size={14} /></a>)}
          </div>
        </section>
      </main>

      <footer className="public-footer">
        <span>© {new Date().getFullYear()} SK Team</span>
        <nav aria-label="پیوندهای پایین صفحه">
          {NAV.map(item => <a key={item.path} href={item.path}>{item.label}</a>)}
          <a href="/invite">دعوت</a>
          <a href="/login">ورود</a>
          <a href="/signup">ثبت‌نام</a>
          {CONTACT_LINKS.map(link => <a key={link.href} href={link.href} target="_blank" rel="noopener noreferrer">{link.label}</a>)}
        </nav>
      </footer>
    </div>
  );
}

type Page = {
  title: string;
  description: string;
  eyebrow: string;
  h1: string;
  lead: string;
  cta: string;
  sections: Array<{ title: string; text: string; items: string[]; links?: Array<{ href: string; label: string; external?: boolean }> }>;
};

const PAGES: Record<PageKey, Page> = {
  home: {
    title: "دستیار هوشمند SK Team | چت، کدنویسی و ساخت عکس با هوش مصنوعی فارسی",
    description: "دستیار هوشمند فارسی SK Team برای گفت‌وگو، کدنویسی، ساخت عکس و ویدیو، موسیقی و صدا. با اعتبار هدیهٔ شروع، رایگان امتحان کن.",
    eyebrow: "SK TEAM · دستیار هوشمند فارسی",
    h1: "دستیار هوشمند فارسی برای گفت‌وگو، کدنویسی و ساخت محتوا",
    lead: "SK Team یک پنل هوش مصنوعی فارسی است: چت هوشمند، کدنویسی، ساخت عکس و ویدیو، موسیقی و صدا در یک فضای کاری خصوصی. با اعتبار هدیهٔ شروع رایگان امتحان کن.",
    cta: "ورود یا ساخت حساب رایگان",
    sections: [
      { title: "درباره ما", text: "SK Team یک فضای کار خصوصی هوش مصنوعی فارسی است که چند ارائه‌دهندهٔ هوش مصنوعی را زیر یک رابط ساده جمع می‌کند. هدف ما ساده است: کار روزمره با هوش مصنوعی راحت، شفاف و قابل اعتماد باشد.", items: ["رابط کامل فارسی و راست‌به‌چپ", "مصرف و اعتبار شفاف", "کلیدها و داده‌ها در فضای خصوصی حساب"] },
      { title: "امکانات پنل", text: "همهٔ ابزارهای لازم برای کار با هوش مصنوعی در یک جا: گفت‌وگوی هوشمند، کدنویسی، تصویر، ویدیو، موسیقی و صدا. خروجی هر کار در حساب شما ذخیره می‌شود.", items: ["گفت‌وگو با پیوست فایل و صوت", "کدنویسی و بازبینی کد", "ساخت عکس و ویدیو از توضیح متنی", "ساخت موسیقی و رونویسی صدا"] },
      { title: "قوانین و مقررات", text: "استفاده از پنل با حساب شخصی و رعایت قوانین محتوا انجام می‌شود. محتوای غیرقانونی، تهدیدآمیز یا آسیب‌زا مجاز نیست. متن کامل شرایط استفاده، حریم خصوصی و قوانین محتوا در صفحهٔ قوانین آمده است.", items: ["حساب شخصی را با دیگران به اشتراک نگذار", "محتوای غیرقانونی یا آسیب‌زا نساز", "خرابی یا سوءاستفاده را به مدیر اطلاع بده"], links: [{ href: "/terms", label: "مطالعهٔ کامل قوانین و مقررات" }] },
      { title: "تماس با ما", text: "برای ارتباط با تیم SK Team از راه‌های زیر در دسترس هستیم.", items: [], links: [{ href: "https://skteam.ir", label: "سایت SK Team", external: true }, { href: "https://t.me/Siavashska", label: "تلگرام Siavashska", external: true }] },
    ],
  },
  features: {
    title: "امکانات دستیار هوشمند SK Team",
    description: "گفت‌وگوی فارسی، کدنویسی، ساخت عکس و ویدیو، موسیقی و صدا در یک پنل خصوصی با کلیدهای امن و مصرف شفاف.",
    eyebrow: "امکانات",
    h1: "یک پنل، همهٔ کارهای هوش مصنوعی",
    lead: "گفت‌وگو، کدنویسی، تصویر، ویدیو، موسیقی و صدا از یک فضای کار خصوصی. هر کار مصرف و گزارش خودش را دارد و هیچ چیز ساختگی نمایش داده نمی‌شود.",
    cta: "شروع رایگان",
    sections: [
      { title: "گفت‌وگو با دستیار", text: "پاسخ فارسی با لحنی که مدیر تعیین می‌کند. تاریخچهٔ گفت‌وگو ذخیره می‌شود و می‌توانید ادامه دهید یا گفت‌گوی تازه بسازید.", items: ["زبان پاسخ در سرور بررسی می‌شود.", "پیوست فایل و رونویسی صدا.", "نوار هشدار وقتی مدل پیش‌فرض عوض شود."] },
      { title: "کدنویسی", text: "درخواست کد، توضیح کد و کار روی فایل‌ها در بخش کدنویسی. مدل‌های مخصوص کد در گروه جداگانه انتخاب می‌شوند.", items: ["گروه کدنویسی جدا از گفت‌وگو.", "نمایش تعداد مدل آماده در پنل مدیر.", "پاسخ در زبان شما."] },
      { title: "تصویر، ویدیو، موسیقی و صدا", text: "هر گروه کلید و مدل خودش را دارد. اگر کلیدی فعال نباشد، پنل پیام روشن می‌دهد و هزینه‌ای کم نمی‌شود.", items: ["جانشینی خودکار بین ارائه‌دهنده‌ها.", "قیمت ثابت برای هر تصویر، ثانیه، آهنگ یا دقیقه.", "ذخیرهٔ خروجی در فضای خصوصی حساب."] },
      { title: "امنیت و شفافیت", text: "کلیدها رمزنگاری‌شده ذخیره می‌شوند و هیچ‌وقت به مرورگر نمی‌رسند. نام مدل هم به اعضا نشان داده نمی‌شود.", items: ["دفترکل اعتبار برای هر تراکنش.", "گزارش رویدادهای مدیریتی.", "دعوت دوستان با پاداش."] },
    ],
  },
  pricing: {
    title: "تعرفه و اعتبار | دستیار هوشمند SK Team",
    description: "اعتبار هدیهٔ شروع، بسته‌های اعتبار و مصرف شفاف. قیمت هر پاسخ بر اساس توکن مصرفی و تنظیم مدیر محاسبه می‌شود.",
    eyebrow: "تعرفه",
    h1: "اعتبار شفاف، بدون هزینهٔ پنهان",
    lead: "هر عضو با اعتبار هدیهٔ شروع کار می‌کند. بعد از آن بسته‌های اعتبار را از پنل می‌خرید و مصرف هر پاسخ در دفترکل ثبت می‌شود.",
    cta: "ساخت حساب و دریافت هدیه",
    sections: [
      { title: "چطور حساب می‌شود؟", text: "هزینهٔ هر پاسخ از تعداد توکن مصرفی و قیمت هر ۱۰۰۰ توکن محاسبه می‌شود. برای تصویر و ویدیو و آهنگ، قیمت ثابت هر واحد اعمال می‌شود.", items: ["قیمت را مدیر پنل تعیین می‌کند.", "مصرف امروز و هفت روز اخیر قابل مشاهده است.", "موجودی همیشه از دفترکل خوانده می‌شود."] },
      { title: "بسته‌ها", text: "بسته‌های اعتبار با مبلغ و تعداد اعتبار مشخص در پنل نمایش داده می‌شوند. پرداخت با رسید دستی یا درگاه، بسته به تنظیم مدیر.", items: ["سفارش تا تأیید مدیر در انتظار می‌ماند.", "بعد از تأیید، اعتبار به دفترکل اضافه می‌شود.", "تاریخچهٔ سفارش‌ها همیشه در دسترس است."] },
      { title: "اعتبار کم", text: "اگر موجودی برای ادامهٔ کار کافی نباشد، پنل در جای درست پیام «اعتبار کم است، شارژ کن» نشان می‌دهد و لینک خرید می‌گذارد.", items: ["پیام روشن به‌جای خطای خام.", "شارژ دستی توسط مدیر هم ممکن است."] },
    ],
  },
  faq: {
    title: "پرسش‌های پرتکرار | SK Team",
    description: "پاسخ کوتاه به پرسش‌های رایج دربارهٔ ثبت‌نام، اعتبار، مدل‌ها، ساخت عکس و ویدیو و مدل روی دستگاه.",
    eyebrow: "پرسش‌ها",
    h1: "پرسش‌های پرتکرار",
    lead: "کوتاه و روشن. اگر پاسخ پرسش شما اینجا نبود، از پنل تیکت بفرستید.",
    cta: "ورود به پنل",
    sections: [],
  },
  about: {
    title: "دربارهٔ SK Team",
    description: "SK Team یک پنل خصوصی هوش مصنوعی فارسی است: گفت‌وگو، کدنویسی، رسانه و اعتبار شفاف با کلیدهای امن.",
    eyebrow: "درباره ما",
    h1: "دستیار فارسی، ساخته‌شده برای کار روزمره",
    lead: "SK Team یک فضای کار خصوصی است که چند ارائه‌دهندهٔ هوش مصنوعی را زیر یک رابط فارسی جمع می‌کند. هدف ساده است: کار انجام شود، هزینه روشن باشد و داده جای اشتباه نرود.",
    cta: "دیدن امکانات",
    sections: [
      { title: "اصول کار ما", text: "هیچ عدد ساختگی نمایش نمی‌دهیم. اگر چیزی وصل نیست، همان را می‌گوییم.", items: ["کلید فقط در سرور.", "نام مدل از چشم عضو پنهان است.", "هر خرابی یک هشدار و یک تست دارد."] },
      { title: "برای چه کسانی؟", text: "برای کسانی که به یک دستیار فارسی قابل اعتماد برای نوشتن، کد زدن و ساختن محتوا نیاز دارند.", items: ["اعضای تیم با سهمیهٔ مشخص.", "مدیر با پنل کامل کنترل.", "دعوت دوستان با پاداش."] },
    ],
  },
  coding: {
    title: "دستیار کدنویسی فارسی | SK Team",
    description: "کدنویسی با هوش مصنوعی در گروه جداگانه: نوشتن کد، توضیح خطا و بازبینی فایل، با پاسخ فارسی و مصرف شفاف.",
    eyebrow: "کدنویسی",
    h1: "کدنویسی با پاسخ فارسی",
    lead: "بخش کدنویسی برای کار روی کد ساخته شده است: نوشتن تابع، توضیح خطا، بازبینی فایل و پیشنهاد تست. مدل‌های کد در گروه خودشان انتخاب می‌شوند.",
    cta: "شروع کدنویسی",
    sections: [
      { title: "چرا گروه جدا؟", text: "مدل خوب برای گفت‌وگو همیشه بهترین مدل برای کد نیست. گروه کدنویسی زنجیرهٔ جانشینی خودش را دارد و پنل مدیر تعداد مدل آمادهٔ آن را نشان می‌دهد.", items: ["زنجیرهٔ جدا از گفت‌وگو.", "نمایش «چند مدل آماده» از سرور.", "خطای روشن وقتی مدلی آماده نیست."] },
      { title: "در عمل", text: "کد را بفرستید یا فایل را پیوست کنید. پاسخ با همان زبان شما می‌آید و می‌توانید ادامه دهید.", items: ["پیوست فایل متنی.", "تاریخچهٔ گفت‌وگو.", "مصرف توکن در همان پیام."] },
    ],
  },
  media: {
    title: "ساخت عکس، ویدیو، موسیقی و صدا | SK Team",
    description: "ساخت تصویر و ویدیو، موسیقی و صدا با ارائه‌دهنده‌های واقعی و جانشینی خودکار. خروجی در فضای خصوصی حساب ذخیره می‌شود.",
    eyebrow: "رسانه",
    h1: "عکس، ویدیو، موسیقی و صدا در یک جا",
    lead: "هر گروه رسانه ارائه‌دهنده و کلید خودش را دارد. اگر یکی از کار بیفتد، مسیریاب خودکار سراغ بعدی می‌رود و هزینه فقط برای خروجی واقعی کم می‌شود.",
    cta: "ورود به استودیو",
    sections: [
      { title: "تصویر با Workers AI", text: "تصویر با مدل‌های Workers AI ساخته می‌شود. خروجی مستقیم در فضای خصوصی حساب ذخیره می‌شود.", items: ["ثبت هزینهٔ ثابت هر تصویر.", "دانلود و ذخیره در فایل‌ها."] },
      { title: "ویدیو با Everypixel", text: "جست‌وجو و ساخت ویدیو از طریق Everypixel. اگر پاسخ فقط پیوند بدهد، کار به‌عنوان «نیازمند دانلود» ثبت می‌شود، نه خروجی آماده.", items: ["جانشینی خودکار بین ارائه‌دهنده‌ها.", "وضعیت روشن برای هر کار."] },
      { title: "موسیقی با MusicAPI", text: "تولید قطعه از توضیح متنی. کلید و ترتیب ارائه‌دهنده‌ها را مدیر از پنل اضافه می‌کند، بدون تغییر کد.", items: ["افزودن ارائه‌دهنده فقط با کلید.", "ترتیب جانشینی قابل تنظیم."] },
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
        text: "هر عضو با اعتبار هدیهٔ شروع کار می‌کند. بعد از آن، مصرف هر پاسخ از دفترکل اعتبار کم می‌شود. مدیر پنل می‌تواند برای هر عضو سقف روزانهٔ پیام و توکن بگذارد؛ وقتی سقف پر شود، پیام روشن می‌بینید و فردا دوباره می‌توانید ادامه بدهید.",
        items: [
          "گفت‌وگو: هزینه بر اساس توکن مصرفی و قیمت هر ۱۰۰۰ توکن.",
          "عکس: هزینهٔ ثابت برای هر تصویر.",
          "ویدیو، موسیقی و صدا: هزینهٔ ثابت برای هر واحد.",
          "سقف روزانهٔ پیام و توکن برای هر عضو جدا تنظیم می‌شود.",
          "مصرف امروز و هفت روز اخیر همیشه در صفحهٔ اعتبار دیده می‌شود.",
        ],
      },
      {
        title: "پرداخت و شمارهٔ کارت",
        text: "پرداخت با کارت به کارت انجام می‌شود. مبلغ را به شمارهٔ کارت زیر واریز کنید و شمارهٔ پیگیری را از صندوق پیام برای مدیر بفرستید. بعد از تأیید مدیر، اعتبار به حساب شما اضافه می‌شود.",
        items: [
          `شمارهٔ کارت: ${TERMS_CARD_NUMBER}`,
          `نام صاحب حساب: ${TERMS_CARD_HOLDER}`,
          "بعد از واریز، شمارهٔ پیگیری را بفرستید.",
          "تا تأیید مدیر، سفارش در وضعیت «در انتظار» می‌ماند.",
        ],
      },
      {
        title: "شرایط استفاده",
        text: "استفاده از پنل با حساب شخصی خودتان است. مسئولیت محتوایی که می‌فرستید با شماست. تلاش برای دور زدن سقف‌ها، سوءاستفاده از کلیدها یا آسیب به سرویس باعث محدود شدن حساب می‌شود.",
        items: [
          "حساب خود را با دیگران به اشتراک نگذارید.",
          "سقف مصرف و قواعد پنل را رعایت کنید.",
          "خرابی یا سوءاستفاده را به مدیر اطلاع بدهید.",
          "مدیر می‌تواند حساب متخلف را موقتاً محدود کند.",
        ],
      },
      {
        title: "حریم خصوصی",
        text: "گفتگوها و فایل‌ها در فضای خصوصی حساب شما ذخیره می‌شوند و لینک عمومی ندارند. کلید ارائه‌دهنده‌ها فقط در سرور و رمزنگاری‌شده نگه‌داری می‌شود و هیچ‌وقت به مرورگر نمی‌رسد. نام مدل و ارائه‌دهنده به عضو نشان داده نمی‌شود.",
        items: [
          "فایل‌ها در فضای خصوصی حساب ذخیره می‌شوند.",
          "لینک اشتراک گفتگو فقط خواندنی است و هر وقت بخواهید لغو می‌شود.",
          "نام مدل و درگاه برای عضو پنهان است.",
          "گزارش رویدادهای مدیریتی برای پیگیری نگه‌داری می‌شود.",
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
};

export const PUBLIC_PATHS = ["/", "/features", "/pricing", "/faq", "/about", "/coding", "/media", "/invite", "/terms"];

/** The sign-in and sign-up pages are public and indexable too. */
export const INDEXABLE_AUTH_PATHS = ["/login", "/signup"] as const;
