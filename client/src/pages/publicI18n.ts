import type { AppLanguage } from "@/lib/appLanguage";

export type PublicPageKey =
  | "home" | "features" | "pricing" | "faq" | "about" | "coding" | "media" | "invite" | "terms" | "download";

export type PublicLink = { href: string; label: string; external?: boolean };

export type PublicSection = {
  title: string;
  text: string;
  items: string[];
  links?: PublicLink[];
};

export type PublicPage = {
  title: string;
  description: string;
  eyebrow: string;
  h1: string;
  lead: string;
  cta: string;
  sections: PublicSection[];
};

export type PublicFaqItem = { q: string; a: string };

export type PublicUiText = {
  navLabel: string;
  menu: string;
  closeMenu: string;
  language: string;
  startGuest: string;
  inviteFriends: string;
  login: string;
  faqTitle: string;
  startTitle: string;
  footerNavLabel: string;
  footerInvite: string;
  footerLogin: string;
  footerSignup: string;
  downloadApp: string;
  trialLink: string;
};

/** The top navigation order; labels come from each language. */
export const PUBLIC_NAV_ITEMS: Array<{ path: string; key: PublicPageKey }> = [
  { path: "/", key: "home" },
  { path: "/features", key: "features" },
  { path: "/coding", key: "coding" },
  { path: "/media", key: "media" },
  { path: "/pricing", key: "pricing" },
  { path: "/terms", key: "terms" },
  { path: "/faq", key: "faq" },
  { path: "/about", key: "about" },
];

export const NAV_LABELS: Record<AppLanguage, Record<PublicPageKey, string>> = {
  fa: {
    home: "خانه", features: "امکانات", coding: "کدنویسی", media: "رسانه", pricing: "تعرفه",
    terms: "تعرفه و قوانین", faq: "پرسش‌ها", about: "درباره ما", invite: "دعوت دوستان", download: "دانلود اپلیکیشن",
  },
  en: {
    home: "Home", features: "Features", coding: "Coding", media: "Media", pricing: "Pricing",
    terms: "Terms", faq: "FAQ", about: "About", invite: "Invite", download: "Download app",
  },
  tr: {
    home: "Ana sayfa", features: "Özellikler", coding: "Kodlama", media: "Medya", pricing: "Ücretler",
    terms: "Kurallar", faq: "Sorular", about: "Hakkımızda", invite: "Davet", download: "Uygulamayı indir",
  },
};

export const PUBLIC_UI: Record<AppLanguage, PublicUiText> = {
  fa: {
    navLabel: "صفحه‌های عمومی",
    menu: "منو",
    closeMenu: "بستن منو",
    language: "زبان",
    startGuest: "شروع مهمان",
    inviteFriends: "دعوت دوستان",
    login: "ورود",
    faqTitle: "پرسش‌های پرتکرار",
    startTitle: "از کجا شروع کنم؟",
    footerNavLabel: "پیوندهای پایین صفحه",
    footerInvite: "دعوت",
    footerLogin: "ورود",
    footerSignup: "ثبت‌نام",
    downloadApp: "دانلود اپلیکیشن",
    trialLink: "امتحان بدون ثبت‌نام",
  },
  en: {
    navLabel: "Public pages",
    menu: "Menu",
    closeMenu: "Close menu",
    language: "Language",
    startGuest: "Start as guest",
    inviteFriends: "Invite friends",
    login: "Sign in",
    faqTitle: "Frequently asked questions",
    startTitle: "Where should I start?",
    footerNavLabel: "Footer links",
    footerInvite: "Invite",
    footerLogin: "Sign in",
    footerSignup: "Sign up",
    downloadApp: "Download app",
    trialLink: "Try without signing up",
  },
  tr: {
    navLabel: "Genel sayfalar",
    menu: "Menü",
    closeMenu: "Menüyü kapat",
    language: "Dil",
    startGuest: "Misafir olarak başla",
    inviteFriends: "Arkadaş davet et",
    login: "Giriş",
    faqTitle: "Sık sorulan sorular",
    startTitle: "Nereden başlamalıyım?",
    footerNavLabel: "Alt sayfa bağlantıları",
    footerInvite: "Davet",
    footerLogin: "Giriş",
    footerSignup: "Kayıt",
    downloadApp: "Uygulamayı indir",
    trialLink: "Kayıt olmadan dene",
  },
};

const CONTACT_LINKS_EN: PublicLink[] = [
  { href: "https://skteam.ir", label: "SK Team website", external: true },
  { href: "https://t.me/Siavashska", label: "Owner on Telegram", external: true },
];

const CONTACT_LINKS_TR: PublicLink[] = [
  { href: "https://skteam.ir", label: "SK Team web sitesi", external: true },
  { href: "https://t.me/Siavashska", label: "Telegram'da sahip", external: true },
];

export const FAQ_EN: PublicFaqItem[] = [
  { q: "Do I need to sign up to start?", a: "No. You can try the panel as a guest without signing up and get a few free answers. To save your work and get more credit, create a free account." },
  { q: "How much can a guest use?", a: "Every guest gets a small free credit. When it runs out, you see a clear message and can continue with a free account." },
  { q: "What can I do here?", a: "Chat and questions, help with writing and coding, image creation, and video and music creation. Everything is in one simple Persian panel." },
  { q: "How is credit used?", a: "Every answer in chat, coding and image creation uses a small amount of credit. Your daily usage is visible on the credit page." },
  { q: "How much do video and music cost?", a: "Video and music creation are charged separately from credit. You see the cost before ordering. When you press the button, an invoice is created and the work starts for your account only after payment and owner approval." },
  { q: "How does the invite code work?", a: "Every member has an invite link. When your friend signs up with that link and gets their first real answer, both of you get gift credit." },
];

export const FAQ_TR: PublicFaqItem[] = [
  { q: "Başlamak için kayıt olmam gerekir mi?", a: "Hayır. Kayıt olmadan misafir olarak paneli deneyebilir ve birkaç ücretsiz yanıt alabilirsin. Çalışmalarını kaydetmek ve daha fazla kredi almak için ücretsiz bir hesap aç." },
  { q: "Misafir ne kadar kullanabilir?", a: "Her misafirin küçük bir ücretsiz kredisi vardır. Bu kredi bitince net bir mesaj görürsün ve ücretsiz hesap açarak devam edebilirsin." },
  { q: "Neler yapabilirim?", a: "Sohbet ve soru sorma, yazma ve kodlamada yardım, görsel oluşturma, video ve müzik oluşturma. Hepsi tek ve sade bir Farsça panelde." },
  { q: "Kredi nasıl kullanılır?", a: "Sohbet, kodlama ve görsel oluşturmadaki her yanıt az miktarda kredi kullanır. Günlük kullanımını kredi sayfasında görebilirsin." },
  { q: "Video ve müzik maliyeti nasıl?", a: "Video ve müzik oluşturma krediden ayrı hesaplanır. Sipariş vermeden önce maliyeti görürsün. Düğmeye bastığında fatura oluşur ve iş ancak ödeme ve sahip onayından sonra hesabın için başlar." },
  { q: "Davet kodu nasıl çalışır?", a: "Her üyenin bir davet bağlantısı vardır. Arkadaşın bu bağlantıyla kayıt olup ilk gerçek yanıtını aldığında ikinize de hediye kredi eklenir." },
];

export const PAGES_EN: Record<PublicPageKey, PublicPage> = {
  home: {
    title: "SK Team Smart Assistant | Persian AI chat, coding and image creation",
    description: "SK Team is a Persian AI workspace for chat, coding, image and video creation, music and voice. Try it without signing up and get a few free answers.",
    eyebrow: "SK TEAM · PERSIAN SMART ASSISTANT",
    h1: "A Persian smart assistant for chat, coding and content creation",
    lead: "SK Team is a Persian AI panel: smart chat, coding, image and video creation, music and voice in one private workspace. Start without signing up and get a few free answers.",
    cta: "Sign in or create a free account",
    sections: [
      { title: "About us", text: "SK Team is a private Persian AI workspace. Our goal is simple: make everyday work with AI easy, clear and trustworthy.", items: ["Fully Persian, right-to-left interface", "Clear usage and credit", "Your work stays in your own private account"] },
      { title: "Panel features", text: "All the tools you need for everyday work in one place: smart chat, coding, image, video, music and voice. The output of every job is saved in your account.", items: ["Persian chat and questions", "Help with writing and coding", "Create images from a text description", "Create video and music with a separate cost"] },
      { title: "Costs", text: "You start with free gift credit. After that you top up credit and every answer uses a small amount. Video and music creation cost separately and you see the price before ordering.", items: ["Gift credit to start for every account", "The cost of each image and answer is clear before it runs", "Video and music are charged separately from chat credit"] },
      { title: "Rules and terms", text: "Use the panel with your own account and follow the content rules. Illegal, threatening or harmful content is not allowed. The full terms of use, privacy policy and content rules are on the terms page.", items: ["Do not share your account with others", "Do not create illegal or harmful content", "Report failures or abuse to support"], links: [{ href: "/terms", label: "Read the full rules and terms" }] },
      { title: "Contact us", text: "You can reach the SK Team team through the links below.", items: [], links: CONTACT_LINKS_EN },
    ],
  },
  features: {
    title: "SK Team Smart Assistant features",
    description: "Persian chat, coding, image and video creation, music and voice in one private panel with clear usage and a free start.",
    eyebrow: "Features",
    h1: "One panel for all your AI work",
    lead: "Chat, coding, image, video, music and voice from one private workspace. Every job has its own usage and report, and nothing fake is shown.",
    cta: "Start free",
    sections: [
      { title: "Chat with the assistant", text: "Persian answers in a friendly, clear tone. Conversation history is saved, so you can continue or start a new chat.", items: ["Fluent Persian answers", "Attach files and voice messages", "Conversations saved in your account"] },
      { title: "Coding", text: "Ask for code, explain code and work on files in the coding section. Answers come in your language and you can continue the same conversation.", items: ["Help writing and fixing code", "Plain-language error explanations", "Continue in the same conversation"] },
      { title: "Image, video, music and voice", text: "Create an image by writing a description, and create video or music with a separate order. If a part is not ready, the panel says so clearly and no credit is used.", items: ["Create images from a text description", "Create video and music with a separate invoice and cost", "Output saved in your private account"] },
      { title: "Security and clarity", text: "Your data stays in your own private account space. Credit usage is clear and you can see its history.", items: ["A credit ledger for every transaction", "Clear messages instead of raw errors", "Invite friends and earn rewards"] },
    ],
  },
  pricing: {
    title: "Pricing and credit | SK Team Smart Assistant",
    description: "Starter gift credit, credit packs and clear usage. Video and music cost separately and the price is shown before you order.",
    eyebrow: "Pricing",
    h1: "Clear credit, no hidden costs",
    lead: "Every member starts with gift credit. Guests can also get a few free answers without signing up. After that you buy credit packs in the panel and every answer is recorded in the ledger.",
    cta: "Create an account and get the gift",
    sections: [
      { title: "How is it charged?", text: "The cost of every chat, coding and image answer is clear before it runs and is taken from your credit. Video and music are charged separately for each job and the cost is shown before you place the order.", items: ["The cost of each section is shown before it starts.", "Today's usage and the last seven days are visible.", "Your balance is always read from the ledger."] },
      { title: "Video and music creation", text: "Video and music creation is not paid with chat credit. Pressing the button creates an invoice for that job, and after payment and owner approval, creation starts for your account.", items: ["The amount is shown before the invoice is created.", "Work runs only after payment approval.", "Invoice status is always visible in the panel."] },
      { title: "Packs", text: "Credit packs with clear amounts and credit numbers are shown in the panel. Payment is by card transfer, and after confirmation the credit is added to your account.", items: ["An order stays pending until the owner confirms it.", "After confirmation, credit is added to your account.", "Order history is always available."] },
      { title: "Low credit", text: "If your balance is not enough to continue, the panel shows a clear message in the right place and provides a top-up link.", items: ["Clear messages instead of raw errors.", "Top up credit after owner confirmation."] },
    ],
  },
  faq: {
    title: "Frequently asked questions | SK Team",
    description: "Short answers about sign-up, guest use, credit, image creation and the separate cost of video and music.",
    eyebrow: "Questions",
    h1: "Frequently asked questions",
    lead: "Short and clear. If your question is not answered here, send us a message from the panel.",
    cta: "Sign in to the panel",
    sections: [],
  },
  about: {
    title: "About SK Team",
    description: "SK Team is a private Persian AI panel: chat, coding, media and clear credit for everyday work.",
    eyebrow: "About us",
    h1: "A Persian assistant built for everyday work",
    lead: "SK Team is a private Persian AI workspace. The goal is simple: get the work done, keep the cost clear and keep your data in the right place.",
    cta: "See the features",
    sections: [
      { title: "How we work", text: "We never show fake numbers. If something is not ready, we say so.", items: ["Clear messages instead of raw errors.", "The cost of every job is clear before it starts.", "Your work stays in your own private account."] },
      { title: "Who is it for?", text: "For anyone who needs a reliable Persian assistant for writing, coding and creating content.", items: ["Individuals and teams for everyday work", "Free start without sign-up to try it", "Invite friends and earn rewards"] },
    ],
  },
  coding: {
    title: "Persian coding assistant | SK Team",
    description: "Coding with AI: write code, explain errors and review files, with Persian answers and clear usage.",
    eyebrow: "Coding",
    h1: "Coding with Persian answers",
    lead: "The coding section is built for work on code: write a function, explain an error, review a file and suggest tests. Answers come in your language and you can continue the same conversation.",
    cta: "Start coding",
    sections: [
      { title: "In practice", text: "Send the code or attach a file. The answer comes in your language and you can continue in the same conversation.", items: ["Attach text files", "Conversation history", "Credit usage shown in the same message"] },
      { title: "To start", text: "You can try the coding section without signing up and get a few free answers. Create a free account to save your work.", items: ["Start as a guest without signing up", "Save conversations after creating an account", "A clear message when the guest credit ends"] },
    ],
  },
  media: {
    title: "Create images, video, music and voice | SK Team",
    description: "Create images, video, music and voice in one Persian panel. Video and music cost separately from credit and run after the owner approves.",
    eyebrow: "Media",
    h1: "Images, video, music and voice in one place",
    lead: "Create an image by describing it. Video and music have a separate cost from credit; you see the price before ordering and creation starts after payment and owner approval.",
    cta: "Open the studio",
    sections: [
      { title: "Image creation", text: "Describe the image and create a new one. The result is saved straight to your private account space and you can download it.", items: ["A fixed cost for each image", "Download and keep it in your files"] },
      { title: "Video creation", text: "Choose the scene, length and style. Video creation is charged separately from chat credit and the price is shown before the invoice. It runs only for your account after payment and owner approval.", items: ["A separate invoice with a clear amount", "Status “waiting for owner approval” until payment is confirmed", "Runs only for that member's account"] },
      { title: "Music creation", text: "Enter the style, mood and lyrics. Music creation is charged separately from credit, and after the invoice and owner approval the music is made for your account.", items: ["A separate cost from credit", "Owner approval before creation", "Download the output when it is ready"] },
    ],
  },
  terms: {
    title: "Pricing, terms of use, privacy and content rules | SK Team",
    description: "Plan pricing and quotas, the card number for payment, terms of use, privacy policy and content rules of the SK Team Smart Assistant.",
    eyebrow: "Pricing and rules",
    h1: "Pricing, terms of use and rules",
    lead: "Everything short and clear: how it is charged, how you pay, what data we keep and what content is not allowed.",
    cta: "Create an account",
    sections: [
      {
        title: "Pricing and quotas",
        text: "Every member starts with gift credit. A guest also has a small free credit without signing up. After that, the usage of every answer is taken from the credit ledger. Daily message and usage limits are set separately for each member; when a limit is reached you see a clear message and can continue tomorrow.",
        items: ["Chat and coding: charged by the amount used.", "Image: a fixed cost per image.", "Video and music creation: a separate cost from credit, with an invoice and owner approval.", "Today's usage and the last seven days are always visible on the credit page."],
      },
      {
        title: "Payment and card number",
        text: "Payment is by card transfer. Transfer the amount to the card number below and send the tracking number from the inbox to the owner. After confirmation, your credit or order becomes active.",
        items: ["Card number: ۶۱۰۴-۳۳۷۸-۷۲۱۱-۱۱۱۵", "Account holder: صداقت مقدم", "After the transfer, send the tracking number.", "Until the owner confirms, the order stays “pending”."],
      },
      {
        title: "Terms of use",
        text: "Use the panel with your own account. You are responsible for the content you send. Trying to bypass limits or harm the service leads to account limits.",
        items: ["Do not share your account with others.", "Follow the usage limits and panel rules.", "Report failures or abuse to support.", "A violating account may be limited temporarily."],
      },
      {
        title: "Privacy",
        text: "Conversations and files are saved in your private account space and have no public link. Internal service information stays on the server and is not shared with others.",
        items: ["Files are saved in your private account space.", "A conversation share link is read-only and can be cancelled at any time.", "Internal service information stays confidential.", "Records needed for follow-up are kept."],
      },
      {
        title: "Content rules",
        text: "Harmful, illegal, threatening, abusive content or content violating the rights of others is not allowed. Content about harming children, malware and impersonation has no place in this panel.",
        items: ["Illegal or threatening content is forbidden.", "Copyright and other rights violations are not allowed.", "Malware and harmful content creation is forbidden.", "Violating content may be removed and the account limited."],
      },
    ],
  },
  invite: {
    title: "Invite friends to SK Team | Gift credit",
    description: "Invite your friends to the SK Team smart assistant with your invite link and both of you get gift credit after their first real use.",
    eyebrow: "Invite",
    h1: "Invite friends, gift credit for both",
    lead: "Send your invite link. When your friend signs up and gets their first real answer, a reward is added to both accounts.",
    cta: "Create an account",
    sections: [{ title: "Reward rule", text: "The reward is paid after the first real answer, not just after signing up.", items: ["Every member has a unique code.", "The reward is paid only after the first real use.", "Invite statistics are visible on the invite page in the panel."] }],
  },
  download: {
    title: "Download the SK Team app",
    description: "Install the SK Team Android app (APK) or web app (PWA) and open your smart assistant faster.",
    eyebrow: "SK Team app",
    h1: "Install the SK Team app on your phone",
    lead: "Use the Android APK or add the web app to your home screen. Both open the same panel at ai.skteam.ir.",
    cta: "Download Android app",
    sections: [],
  },
};

export const PAGES_TR: Record<PublicPageKey, PublicPage> = {
  home: {
    title: "SK Team Akıllı Asistan | Farsça yapay zeka ile sohbet, kodlama ve görsel",
    description: "SK Team; sohbet, kodlama, görsel ve video oluşturma, müzik ve ses için Farsça bir yapay zeka çalışma alanıdır. Kayıt olmadan dene ve birkaç ücretsiz yanıt al.",
    eyebrow: "SK TEAM · FARSÇA AKILLI ASİSTAN",
    h1: "Sohbet, kodlama ve içerik üretimi için Farsça akıllı asistan",
    lead: "SK Team Farsça bir yapay zeka panelidir: akıllı sohbet, kodlama, görsel ve video oluşturma, müzik ve ses tek bir özel çalışma alanında. Kayıt olmadan başla ve birkaç ücretsiz yanıt al.",
    cta: "Giriş yap veya ücretsiz hesap aç",
    sections: [
      { title: "Hakkımızda", text: "SK Team özel bir Farsça yapay zeka çalışma alanıdır. Amacımız basit: yapay zeka ile günlük işleri kolay, şeffaf ve güvenilir hale getirmek.", items: ["Tamamen Farsça, sağdan sola arayüz", "Şeffaf kullanım ve kredi", "Çalışmaların kendi özel hesabında kalır"] },
      { title: "Panel özellikleri", text: "Günlük işler için gereken tüm araçlar tek yerde: akıllı sohbet, kodlama, görsel, video, müzik ve ses. Her işin çıktısı hesabında kaydedilir.", items: ["Farsça sohbet ve sorular", "Yazma ve kodlamada yardım", "Metin açıklamasından görsel oluşturma", "Ayrı maliyetle video ve müzik oluşturma"] },
      { title: "Maliyetler", text: "Ücretsiz hediye krediyle başlarsın. Sonrasında kredi yüklersin ve her yanıt az miktarda kredi kullanır. Video ve müzik oluşturma ayrı ücretlidir ve siparişten önce fiyatı görürsün.", items: ["Her hesap için başlangıç hediye kredisi", "Her görsel ve yanıtın maliyeti başlamadan önce belli", "Video ve müzik, sohbet kredisinden ayrı hesaplanır"] },
      { title: "Kurallar ve şartlar", text: "Paneli kendi hesabınla kullan ve içerik kurallarına uy. Yasa dışı, tehditkar veya zararlı içerik yasaktır. Tam kullanım şartları, gizlilik politikası ve içerik kuralları kurallar sayfasındadır.", items: ["Hesabını başkalarıyla paylaşma", "Yasa dışı veya zararlı içerik oluşturma", "Hata veya kötüye kullanımı desteğe bildir"], links: [{ href: "/terms", label: "Tüm kural ve şartları oku" }] },
      { title: "Bize ulaşın", text: "SK Team ekibine aşağıdaki bağlantılardan ulaşabilirsin.", items: [], links: CONTACT_LINKS_TR },
    ],
  },
  features: {
    title: "SK Team Akıllı Asistan özellikleri",
    description: "Farsça sohbet, kodlama, görsel ve video oluşturma, müzik ve ses tek bir özel panelde; şeffaf kullanım ve ücretsiz başlangıç.",
    eyebrow: "Özellikler",
    h1: "Tüm yapay zeka işlerin için tek panel",
    lead: "Sohbet, kodlama, görsel, video, müzik ve ses tek bir özel çalışma alanından. Her işin kendi kullanımı ve raporu var; hiçbir şey sahte gösterilmez.",
    cta: "Ücretsiz başla",
    sections: [
      { title: "Asistanla sohbet", text: "Samimi ve net bir tonla Farsça yanıtlar. Sohbet geçmişi kaydedilir; devam edebilir veya yeni bir sohbet başlatabilirsin.", items: ["Akıcı Farsça yanıtlar", "Dosya ve sesli mesaj ekleme", "Sohbetler hesabında kayıtlı"] },
      { title: "Kodlama", text: "Kodlama bölümünde kod iste, kodu açıkla ve dosyalar üzerinde çalış. Yanıtlar senin dilinde gelir ve aynı sohbette devam edebilirsin.", items: ["Kod yazma ve düzeltmede yardım", "Hataları sade dille açıklama", "Aynı sohbette devam etme"] },
      { title: "Görsel, video, müzik ve ses", text: "Açıklama yazarak görsel oluştur; video veya müziği ayrı siparişle oluştur. Bir bölüm hazır değilse panel bunu açıkça söyler ve kredi kullanılmaz.", items: ["Metin açıklamasından görsel oluşturma", "Ayrı fatura ve maliyetle video ve müzik oluşturma", "Çıktıyı özel hesabına kaydetme"] },
      { title: "Güvenlik ve şeffaflık", text: "Verilerin kendi özel hesap alanında kalır. Kredi kullanımı şeffaftır ve geçmişini görebilirsin.", items: ["Her işlem için kredi defteri", "Ham hata yerine net mesajlar", "Arkadaş davet et ve ödül kazan"] },
    ],
  },
  pricing: {
    title: "Ücretler ve kredi | SK Team Akıllı Asistan",
    description: "Başlangıç hediye kredisi, kredi paketleri ve şeffaf kullanım. Video ve müzik ayrı ücretlidir ve fiyat siparişten önce gösterilir.",
    eyebrow: "Ücretler",
    h1: "Şeffaf kredi, gizli maliyet yok",
    lead: "Her üye hediye krediyle başlar. Misafir de kayıt olmadan birkaç ücretsiz yanıt alabilir. Sonrasında kredi paketlerini panelden alırsın ve her yanıt deftere kaydedilir.",
    cta: "Hesap aç ve hediyeyi al",
    sections: [
      { title: "Nasıl hesaplanır?", text: "Her sohbet, kodlama ve görsel yanıtının maliyeti başlamadan önce bellidir ve krediden düşülür. Video ve müzik her iş için ayrı hesaplanır ve maliyet siparişten önce gösterilir.", items: ["Her bölümün maliyeti başlamadan önce gösterilir.", "Bugünkü kullanım ve son yedi gün görünür.", "Bakiye her zaman defterden okunur."] },
      { title: "Video ve müzik oluşturma", text: "Video ve müzik oluşturma sohbet kredisiyle ödenmez. Düğmeye basınca o iş için fatura oluşur; ödeme ve sahip onayından sonra oluşturma hesabın için başlar.", items: ["Tutar fatura oluşmadan önce gösterilir.", "İş ancak ödeme onayından sonra çalışır.", "Fatura durumu her zaman panelde görünür."] },
      { title: "Paketler", text: "Tutarı ve kredi miktarı belli kredi paketleri panelde gösterilir. Ödeme kart havalesiyle yapılır ve onaydan sonra kredi hesabına eklenir.", items: ["Sipariş, sahip onaylayana kadar bekler.", "Onaydan sonra kredi hesabına eklenir.", "Sipariş geçmişi her zaman erişilebilir."] },
      { title: "Düşük kredi", text: "Devam etmek için bakiye yetmezse panel doğru yerde net bir mesaj gösterir ve kredi yükleme bağlantısı verir.", items: ["Ham hata yerine net mesaj.", "Sahip onayından sonra kredi yükle."] },
    ],
  },
  faq: {
    title: "Sık sorulan sorular | SK Team",
    description: "Kayıt, misafir kullanımı, kredi, görsel oluşturma ve video ile müziğin ayrı maliyeti hakkında kısa yanıtlar.",
    eyebrow: "Sorular",
    h1: "Sık sorulan sorular",
    lead: "Kısa ve net. Sorunun yanıtı burada yoksa panelden bize mesaj gönder.",
    cta: "Panele giriş yap",
    sections: [],
  },
  about: {
    title: "SK Team hakkında",
    description: "SK Team özel bir Farsça yapay zeka panelidir: günlük işler için sohbet, kodlama, medya ve şeffaf kredi.",
    eyebrow: "Hakkımızda",
    h1: "Günlük işler için yapılmış Farsça asistan",
    lead: "SK Team özel bir Farsça yapay zeka çalışma alanıdır. Amaç basit: iş yapılsın, maliyet şeffaf olsun ve verin yanlış yere gitmesin.",
    cta: "Özellikleri gör",
    sections: [
      { title: "Çalışma ilkelerimiz", text: "Asla sahte sayı göstermeyiz. Bir şey hazır değilse aynen söyleriz.", items: ["Ham hata yerine net mesaj.", "Her işin maliyeti başlamadan önce belli.", "Çalışmaların kendi özel hesabında kalır."] },
      { title: "Kimler için?", text: "Yazma, kodlama ve içerik üretimi için güvenilir bir Farsça asistana ihtiyaç duyan herkes için.", items: ["Günlük işler için bireyler ve ekipler", "Denemek için kayıt olmadan ücretsiz başlangıç", "Arkadaş davet et ve ödül kazan"] },
    ],
  },
  coding: {
    title: "Farsça kodlama asistanı | SK Team",
    description: "Yapay zeka ile kodlama: kod yaz, hataları açıkla ve dosyaları incele; Farsça yanıtlar ve şeffaf kullanım.",
    eyebrow: "Kodlama",
    h1: "Farsça yanıtlarla kodlama",
    lead: "Kodlama bölümü kod üzerinde çalışmak için yapıldı: fonksiyon yaz, hatayı açıkla, dosyayı incele ve test öner. Yanıtlar senin dilinde gelir ve aynı sohbete devam edebilirsin.",
    cta: "Kodlamaya başla",
    sections: [
      { title: "Pratikte", text: "Kodu gönder veya dosya ekle. Yanıt senin dilinde gelir ve aynı sohbette devam edebilirsin.", items: ["Metin dosyası ekleme", "Sohbet geçmişi", "Kredi kullanımı aynı mesajda"] },
      { title: "Başlamak için", text: "Kayıt olmadan kodlama bölümünü deneyebilir ve birkaç ücretsiz yanıt alabilirsin. Çalışmalarını kaydetmek için ücretsiz hesap aç.", items: ["Kayıt olmadan misafir başlangıcı", "Hesap açtıktan sonra sohbetleri kaydetme", "Misafir kredisi bitince net mesaj"] },
    ],
  },
  media: {
    title: "Görsel, video, müzik ve ses oluştur | SK Team",
    description: "Tek Farsça panelde görsel, video, müzik ve ses oluştur. Video ve müzik krediden ayrı ücretlidir ve sahip onayından sonra çalışır.",
    eyebrow: "Medya",
    h1: "Görsel, video, müzik ve ses tek yerde",
    lead: "Açıklama yazarak görsel oluştur. Video ve müziğin krediden ayrı maliyeti vardır; tutarı siparişten önce görürsün ve oluşturma ödeme ile sahip onayından sonra başlar.",
    cta: "Stüdyoyu aç",
    sections: [
      { title: "Görsel oluşturma", text: "Görselin açıklamasını yaz ve yeni bir görsel oluştur. Sonuç doğrudan özel hesap alanına kaydedilir ve indirebilirsin.", items: ["Her görsel için sabit maliyet", "İndir ve dosyalarında sakla"] },
      { title: "Video oluşturma", text: "Sahneyi, süreyi ve stili belirle. Video oluşturma sohbet kredisinden ayrı ücretlidir ve fiyat fatura öncesi gösterilir. Ödeme ve sahip onayından sonra yalnızca senin hesabın için çalışır.", items: ["Net tutarlı ayrı fatura", "Ödeme onaylanana kadar “sahip onayı bekleniyor” durumu", "Yalnızca o üyenin hesabı için çalışır"] },
      { title: "Müzik oluşturma", text: "Stili, duyguyu ve sözleri gir. Müzik oluşturma krediden ayrı ücretlidir ve fatura ile sahip onayından sonra müzik hesabın için yapılır.", items: ["Krediden ayrı maliyet", "Oluşturmadan önce sahip onayı", "Hazır olunca çıktıyı indir"] },
    ],
  },
  terms: {
    title: "Ücretler, kullanım şartları, gizlilik ve içerik kuralları | SK Team",
    description: "Plan ücretleri ve kotaları, ödeme kart numarası, kullanım şartları, gizlilik politikası ve SK Team Akıllı Asistan içerik kuralları.",
    eyebrow: "Ücretler ve kurallar",
    h1: "Ücretler, kullanım şartları ve kurallar",
    lead: "Her şey kısa ve net: nasıl hesaplanır, nasıl ödenir, hangi verileri saklarız ve hangi içerik yasaktır.",
    cta: "Hesap aç",
    sections: [
      {
        title: "Ücretler ve kotalar",
        text: "Her üye hediye krediyle başlar. Misafirin de kayıt olmadan küçük bir ücretsiz kredisi vardır. Sonrasında her yanıtın kullanımı kredi defterinden düşülür. Günlük mesaj ve kullanım sınırları her üye için ayrı belirlenir; sınır dolunca net bir mesaj görürsün ve yarın devam edebilirsin.",
        items: ["Sohbet ve kodlama: kullanılan miktara göre hesaplanır.", "Görsel: her görsel için sabit maliyet.", "Video ve müzik oluşturma: krediden ayrı maliyet, fatura ve sahip onayı ile.", "Bugünkü kullanım ve son yedi gün her zaman kredi sayfasında görünür."],
      },
      {
        title: "Ödeme ve kart numarası",
        text: "Ödeme kart havalesiyle yapılır. Tutarı aşağıdaki kart numarasına yatır ve takip numarasını gelen kutusundan sahibe gönder. Onaydan sonra kredin veya siparişin aktif olur.",
        items: ["Kart numarası: ۶۱۰۴-۳۳۷۸-۷۲۱۱-۱۱۱۵", "Hesap sahibi: صداقت مقدم", "Havaleden sonra takip numarasını gönder.", "Sahip onaylayana kadar sipariş “bekliyor” durumunda kalır."],
      },
      {
        title: "Kullanım şartları",
        text: "Paneli kendi hesabınla kullan. Gönderdiğin içerikten sen sorumlusun. Sınırları aşmaya veya hizmete zarar vermeye çalışmak hesabın kısıtlanmasına yol açar.",
        items: ["Hesabını başkalarıyla paylaşma.", "Kullanım sınırlarına ve panel kurallarına uy.", "Hata veya kötüye kullanımı desteğe bildir.", "İhlal eden hesap geçici olarak kısıtlanabilir."],
      },
      {
        title: "Gizlilik",
        text: "Sohbetler ve dosyalar özel hesap alanında saklanır ve genel bağlantısı yoktur. Hizmetin iç bilgileri yalnızca sunucuda tutulur ve başkalarıyla paylaşılmaz.",
        items: ["Dosyalar özel hesap alanında saklanır.", "Sohbet paylaşım bağlantısı salt okunurdur ve istediğin zaman iptal edilir.", "Hizmetin iç bilgileri gizli kalır.", "Takip için gerekli kayıtlar tutulur."],
      },
      {
        title: "İçerik kuralları",
        text: "Zararlı, yasa dışı, tehditkar, taciz edici veya başkalarının haklarını ihlal eden içerik yasaktır. Çocuklara zarar, kötü amaçlı yazılım ve kimlik taklidi bu panelde yeri yoktur.",
        items: ["Yasa dışı veya tehditkar içerik yasaktır.", "Telif hakkı ve diğer hak ihlalleri yasaktır.", "Kötü amaçlı yazılım ve zararlı içerik oluşturma yasaktır.", "İhlal eden içerik kaldırılabilir ve hesap kısıtlanabilir."],
      },
    ],
  },
  invite: {
    title: "Arkadaşlarını SK Team'e davet et | Hediye kredi",
    description: "Davet bağlantınla arkadaşlarını SK Team akıllı asistanına davet et; ilk gerçek kullanımdan sonra ikiniz de hediye kredi alın.",
    eyebrow: "Davet",
    h1: "Arkadaş davet et, ikinize hediye kredi",
    lead: "Davet bağlantını gönder. Arkadaşın kayıt olup ilk gerçek yanıtını aldığında iki hesaba da ödül eklenir.",
    cta: "Hesap aç",
    sections: [{ title: "Ödül kuralı", text: "Ödül yalnızca kayıttan sonra değil, ilk gerçek yanıttan sonra ödenir.", items: ["Her üyenin benzersiz bir kodu vardır.", "Ödül yalnızca ilk gerçek kullanımdan sonra ödenir.", "Davet istatistikleri paneldeki davet sayfasında görünür."] }],
  },
  download: {
    title: "SK Team uygulamasını indir",
    description: "SK Team Android uygulamasını (APK) veya web uygulamasını (PWA) yükle ve akıllı asistanını daha hızlı aç.",
    eyebrow: "SK Team uygulaması",
    h1: "SK Team uygulamasını telefonuna yükle",
    lead: "Android APK'yı kullan veya web uygulamasını ana ekranına ekle. İkisi de aynı ai.skteam.ir panelini açar.",
    cta: "Android uygulamasını indir",
    sections: [],
  },
};

/** Picks the page content for a language; Persian pages still live in PublicSite.tsx. */
export function publicPageFor(language: AppLanguage, key: PublicPageKey, faPages: Record<PublicPageKey, PublicPage>): PublicPage {
  if (language === "fa") return faPages[key] ?? faPages.home;
  const pages = language === "tr" ? PAGES_TR : PAGES_EN;
  return pages[key] ?? pages.home;
}

export function publicFaqFor(language: AppLanguage, faFaq: PublicFaqItem[]): PublicFaqItem[] {
  if (language === "tr") return FAQ_TR;
  if (language === "en") return FAQ_EN;
  return faFaq;
}
