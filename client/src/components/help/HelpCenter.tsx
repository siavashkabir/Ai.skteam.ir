import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, BookOpen, CheckCircle2, X } from "lucide-react";

type Language = "fa" | "en" | "tr";
type Step = { title: string; steps: string[] };
type Section = { id: string; title: string; lead: string; items: Step[] };

const CONTENT: Record<Language, { title: string; lead: string; openHelp: string; tour: { title: string; body: string }[]; later: string; never: string; next: string; done: string; sections: Section[] }> = {
  fa: {
    title: "راهنمای استفاده",
    lead: "برای هر بخش پنل، کارهای اصلی را قدم‌به‌قدم بخوان. هر بخش کوتاه است.",
    openHelp: "باز کردن راهنما",
    later: "بعداً", never: "دیگر نشان نده", next: "بعدی", done: "شروع کار",
    tour: [
      { title: "چت", body: "پیام بنویس یا فایل و صدا پیوست کن. جواب همیشه به زبان پنل است." },
      { title: "اعتبار و مصرف", body: "اعتبار واقعی و مصرف امروز و هفت روز اخیر همین‌جاست." },
      { title: "پرونده‌ها", body: "فایل‌ها در فضای خصوصی حساب تو می‌مانند و لینک عمومی ندارند." },
      { title: "صندوق پیام", body: "تیکت بفرست و جواب مدیر را در همان گفت‌وگو ببین." },
      { title: "پروفایل", body: "از دکمهٔ عکس، تصویر گالری یا دوربین را برای حسابت بگذار." },
    ],
    sections: [
      {
        id: "chat", title: "چت و آپلود", lead: "گفت‌وگو با دستیار و فرستادن فایل.",
        items: [
          { title: "شروع گفت‌وگو", steps: ["در نوار کنار صفحه «چت» را بزن.", "پیام را در کادر پایین بنویس.", "دکمهٔ ارسال یا Enter را بزن."] },
          { title: "فرستادن عکس یا فایل", steps: ["دکمهٔ «+» را بزن.", "«پیوست فایل» یا «عکس یا دوربین» را انتخاب کن.", "فایل را انتخاب کن و ارسال را بزن.", "اگر خطای قرمز دیدی، دکمهٔ «تلاش دوباره» را بزن."] },
          { title: "پیام صوتی", steps: ["دکمهٔ «+» و بعد «میکروفون» را بزن.", "اجازهٔ میکروفون را بده.", "حرف بزن و «پایان ضبط» را بزن.", "صدا خودش فرستاده می‌شود؛ اگر مدل رونویسی فعال باشد متن هم اضافه می‌شود."] },
        ],
      },
      {
        id: "coding", title: "بخش کدنویسی", lead: "نوشتن و اجرای کد با دستیار.",
        items: [
          { title: "باز کردن کدنویسی", steps: ["در نوار کنار صفحه «کدنویسی» را بزن.", "اگر خواستی، پروژه یا مخزن GitHub را وصل کن.", "در کادر پایین بگو چه می‌خواهی؛ مثلاً «این خطا را درست کن»."] },
          { title: "میان‌برهای صفحه", steps: ["Ctrl+K جستجوی سراسری را باز می‌کند.", "Ctrl+F جستجو در گفتگوهای همین صفحه است.", "Ctrl+` ترمینال را باز و بسته می‌کند.", "Ctrl+/ فهرست همهٔ میان‌برها را نشان می‌دهد."] },
          { title: "دیدن تغییرها", steps: ["پاسخ دستیار با کد و توضیح می‌آید.", "تغییرها را بخوان و بعد تأیید کن.", "اگر کاری طول کشید، کارت «کارهای پس‌زمینه» وضعیت را نشان می‌دهد."] },
        ],
      },
      {
        id: "notifications", title: "اعلان‌ها", lead: "خبر پاسخ تازه، حتی وقتی پنل بسته است.",
        items: [
          { title: "روشن کردن اعلان", steps: ["صفحهٔ «تنظیمات» را باز کن.", "بخش «اعلان‌ها» را پیدا کن.", "«اجازهٔ اعلان» را بزن و در پنجرهٔ مرورگر Allow را انتخاب کن."] },
          { title: "صدا و پیام", steps: ["برای هر کانال، کلید روشن و خاموش دارد.", "صدای پایان کار را می‌توانی جدا خاموش کنی.", "اگر اعلان نیامد، اجازهٔ مرورگر را یک بار دیگر بررسی کن."] },
        ],
      },
      {
        id: "limits", title: "سقف روزانه و نشست‌ها", lead: "مصرف امروز و دستگاه‌های وارد‌شده.",
        items: [
          { title: "دیدن سقف امروز", steps: ["صفحهٔ «تنظیمات» را باز کن.", "کارت «سقف مصرف روزانه» پیام و توکن امروز را نشان می‌دهد.", "اگر پر شده باشد، فردا دوباره امتحان کن."] },
          { title: "بستن یک دستگاه", steps: ["بخش «دستگاه‌ها و نشست‌ها» را ببین.", "دستگاه را از نام و مرورگرش پیدا کن.", "دکمهٔ «بستن نشست» را بزن؛ آن دستگاه دیگر دسترسی ندارد."] },
          { title: "اتصال قطع شد", steps: ["اگر اینترنت قطع شود، صفحهٔ «اتصال قطع شد» می‌آید.", "اینترنت را بررسی کن.", "دکمهٔ «دوباره امتحان کن» را بزن."] },
        ],
      },
      {
        id: "usage", title: "اعتبار و مصرف", lead: "عدد واقعی اعتبار و مصرف توکن.",
        items: [
          { title: "دیدن اعتبار", steps: ["در نوار کنار صفحه مقدار اعتبار را ببین.", "برای جزئیات، صفحهٔ «اعتبار و مصرف» را باز کن."] },
          { title: "دیدن مصرف", steps: ["مصرف امروز و هفت روز اخیر را در همان صفحه ببین.", "مصرف هر دسته جدا نوشته شده است.", "تاریخچهٔ اعتبار در پایین صفحه است."] },
        ],
      },
      {
        id: "files", title: "فایل‌ها", lead: "پرونده‌های خصوصی حساب.",
        items: [
          { title: "بارگذاری فایل", steps: ["صفحهٔ «فایل‌ها» را باز کن.", "«بارگذاری فایل» را بزن و فایل را انتخاب کن.", "حجم هر فایل تا ۵۰ مگابایت است."] },
          { title: "دریافت فایل", steps: ["روی «دریافت» بزن.", "لینک دانلود کوتاه‌عمر و خصوصی است."] },
        ],
      },
      {
        id: "inbox", title: "صندوق پیام و تیکت", lead: "ارتباط با مدیر.",
        items: [
          { title: "فرستادن تیکت", steps: ["صفحهٔ «صندوق پیام» را باز کن.", "موضوع و متن را بنویس.", "تیکت را بفرست."] },
          { title: "دیدن جواب", steps: ["تیکت را باز کن تا گفت‌وگو را ببینی.", "جواب مدیر در همان تیکت می‌آید.", "می‌توانی ادامه بدهی تا وضعیت بسته شود."] },
        ],
      },
      {
        id: "settings", title: "تنظیمات", lead: "زبان، عکس پروفایل و حریم.",
        items: [
          { title: "تغییر زبان", steps: ["صفحهٔ «تنظیمات» را باز کن.", "زبان را انتخاب کن.", "زبان روی حساب ذخیره می‌شود."] },
          { title: "گذاشتن عکس پروفایل", steps: ["در پروفایل دکمهٔ عکس را بزن.", "از گالری یا دوربین عکس را انتخاب کن.", "عکس در فضای خصوصی ذخیره می‌شود؛ اگر عکس نباشد حرف اول نام دیده می‌شود."] },
        ],
      },
      {
        id: "admin-keys", title: "مدیر: کلیدها و ارائه‌دهنده‌ها", lead: "افزودن کلید و خواندن مدل‌ها.",
        items: [
          { title: "افزودن کلید", steps: ["تب «ارائه‌دهنده‌ها و کلیدها» را باز کن.", "کلید را بچسبان و «تشخیص خودکار» را بزن.", "مدل‌ها را بخوان و ذخیره کن."] },
          { title: "تست کلید", steps: ["دکمهٔ «تست کلید» را بزن.", "اگر خطا بود، آدرس یا کلید را درست کن."] },
        ],
      },
      {
        id: "admin-models", title: "مدیر: مدل‌ها و دسته‌ها", lead: "دسته‌بندی، ترتیب و قیمت هر مدل.",
        items: [
          { title: "دسته‌بندی مدل", steps: ["تب «فهرست مدل‌ها» را باز کن.", "روی چیپ دسته بزن تا مدل در آن دسته باشد.", "برای هر دسته، ترتیب را با بالا و پایین جابه‌جا کن و ذخیره بزن."] },
          { title: "قیمت و سهمیه", steps: ["در همان ردیف، قیمت هر ۱۰۰۰ توکن یا هزینهٔ ثابت را بنویس.", "سهمیهٔ رایگان روزانه را ثبت کن.", "«ذخیرهٔ قیمت» را بزن."] },
        ],
      },
      {
        id: "admin-routing", title: "مدیر: مسیریابی", lead: "ترتیب جانشینی و مدل پیش‌فرض.",
        items: [
          { title: "ترتیب جانشینی", steps: ["تب «مسیریابی» را باز کن.", "مدل‌ها را به ترتیب دلخواه بچین.", "ذخیره کن؛ سرور همین ترتیب را دنبال می‌کند."] },
          { title: "پیش‌فرض", steps: ["ستاره را روی مدل پیش‌فرض بگذار.", "اگر مدلی جواب نداد، بی‌صدا بعدی امتحان می‌شود."] },
        ],
      },
      {
        id: "admin-profiles", title: "مدیر: پروفایل‌ها", lead: "پروفایل مدیر و عضو جدا است.",
        items: [
          { title: "تنظیم پروفایل", steps: ["تب «پروفایل اعضا و مدیر» را باز کن.", "برای هر نقش پروفایل جدا بساز.", "زبان و لحن را همان‌جا انتخاب کن."] },
          { title: "قاعدهٔ هویت", steps: ["جملهٔ هویت در سرور ثابت است.", "پروفایل نمی‌تواند نام مدل یا شرکت را نشان بدهد."] },
        ],
      },
      {
        id: "admin-members", title: "مدیر: اعضا و سهمیه", lead: "دسترسی و اعتبار اعضا.",
        items: [
          { title: "اعتبار عضو", steps: ["تب «اعضا و سهمیه» را باز کن.", "عضو را انتخاب کن.", "مقدار و دلیل را بنویس و ذخیره کن."] },
          { title: "محدود کردن حساب", steps: ["همان عضو را انتخاب کن.", "تعلیق یا رفع تعلیق را بزن.", "همهٔ تغییرها در audit ثبت می‌شوند."] },
        ],
      },
    ],
  },
  en: {
    title: "How to use the panel",
    lead: "Short, numbered steps for each part of the panel.",
    openHelp: "Open the guide",
    later: "Later", never: "Do not show again", next: "Next", done: "Start",
    tour: [
      { title: "Chat", body: "Write a message or attach a file or a voice note. Answers follow the panel language." },
      { title: "Usage and credits", body: "Your real balance, today's usage and the last seven days live here." },
      { title: "Files", body: "Files stay in your private account space and have no public link." },
      { title: "Inbox", body: "Send a ticket and read the admin answer in the same thread." },
      { title: "Profile", body: "Use the picture button to pick a photo from the gallery or the camera." },
    ],
    sections: [
      { id: "chat", title: "Chat and upload", lead: "Talk to the assistant and send files.", items: [
        { title: "Start a chat", steps: ["Press Chat in the side bar.", "Write your message in the box.", "Press send or Enter."] },
        { title: "Send a photo or file", steps: ["Press the + button.", "Pick Attach or Photo.", "Choose the file and send.", "If a red bar appears, press Try again."] },
        { title: "Voice message", steps: ["Press + and then Microphone.", "Allow the microphone.", "Speak, then press Stop recording.", "The audio is sent; a transcript is added when a voice model is on."] },
      ] },
      { id: "usage", title: "Usage and credits", lead: "Real numbers, no guesses.", items: [
        { title: "See your balance", steps: ["Look at the side bar.", "Open Usage and credits for details."] },
        { title: "See your usage", steps: ["Read today and the last seven days.", "Each category is listed.", "The credit history is below."] },
      ] },
      { id: "files", title: "Files", lead: "Your private files.", items: [
        { title: "Upload", steps: ["Open Files.", "Press Upload file and choose it.", "The limit is 50 MB per file."] },
        { title: "Download", steps: ["Press Download.", "The link is private and short-lived."] },
      ] },
      { id: "inbox", title: "Inbox and tickets", lead: "Talk to the admin.", items: [
        { title: "Send a ticket", steps: ["Open Inbox.", "Write the subject and the text.", "Send it."] },
        { title: "Read the answer", steps: ["Open the ticket to see the thread.", "The admin answer arrives there.", "You can continue until it is closed."] },
      ] },
      { id: "settings", title: "Settings", lead: "Language, picture and privacy.", items: [
        { title: "Change the language", steps: ["Open Settings.", "Pick a language.", "The choice is saved on the account."] },
        { title: "Set a profile picture", steps: ["Press the picture button.", "Pick a photo from the gallery or camera.", "The picture is private; without one, the first letter of the name shows."] },
      ] },
      { id: "admin-keys", title: "Admin: keys and providers", lead: "Add a key and read models.", items: [
        { title: "Add a key", steps: ["Open Providers and keys.", "Paste the key and press Auto-detect.", "Read the models and save."] },
        { title: "Test the key", steps: ["Press Test key.", "Fix the address or key when it fails."] },
      ] },
      { id: "admin-models", title: "Admin: models and categories", lead: "Categories, order and price.", items: [
        { title: "Categorise a model", steps: ["Open Model catalog.", "Press a category chip.", "Move the order with up and down, then save."] },
        { title: "Price and quota", steps: ["Write the price per 1000 tokens or a fixed price.", "Set the free daily quota.", "Press Save price."] },
      ] },
      { id: "admin-routing", title: "Admin: routing", lead: "Fallback order and default model.", items: [
        { title: "Set the order", steps: ["Open Capability routing.", "Arrange the models.", "Save; the server follows this order."] },
        { title: "Set the default", steps: ["Star the default model.", "A failed model is skipped silently."] },
      ] },
      { id: "admin-profiles", title: "Admin: profiles", lead: "Admin and member profiles are separate.", items: [
        { title: "Edit a profile", steps: ["Open Member and admin profiles.", "Edit each role separately.", "Choose the language and tone."] },
        { title: "Identity rule", steps: ["The identity sentence is fixed on the server.", "A profile cannot reveal a model or a vendor."] },
      ] },
      { id: "admin-members", title: "Admin: members and quota", lead: "Access and credits.", items: [
        { title: "Give credits", steps: ["Open Members and quota.", "Pick the member.", "Write the amount and the reason, then save."] },
        { title: "Restrict an account", steps: ["Pick the member.", "Suspend or restore.", "Every change is written to the audit log."] },
      ] },
    ],
  },
  tr: {
    title: "Kullanım kılavuzu",
    lead: "Panelin her bölümü için kısa, numaralı adımlar.",
    openHelp: "Kılavuzu aç",
    later: "Sonra", never: "Bir daha gösterme", next: "Sonraki", done: "Başla",
    tour: [
      { title: "Sohbet", body: "Mesaj yazın veya dosya ve ses ekleyin. Cevaplar panel dilinde gelir." },
      { title: "Kullanım ve kredi", body: "Gerçek bakiye, bugünün ve son yedi günün kullanımı burada." },
      { title: "Dosyalar", body: "Dosyalar özel hesap alanınızda kalır, herkese açık bağlantısı yoktur." },
      { title: "Gelen kutusu", body: "Talep gönderin, yönetici yanıtını aynı yazışmada okuyun." },
      { title: "Profil", body: "Resim düğmesiyle galeriden veya kameradan fotoğraf seçin." },
    ],
    sections: [
      { id: "chat", title: "Sohbet ve yükleme", lead: "Asistanla konuşun, dosya gönderin.", items: [
        { title: "Sohbet başlat", steps: ["Kenar çubuğunda Sohbet'e basın.", "Mesajı yazın.", "Gönder'e veya Enter'a basın."] },
        { title: "Fotoğraf veya dosya", steps: ["+ düğmesine basın.", "Dosya ekle veya Fotoğraf seçin.", "Dosyayı seçip gönderin.", "Kırmızı çubuk çıkarsa Tekrar dene'ye basın."] },
        { title: "Sesli mesaj", steps: ["+ ve Mikrofon'a basın.", "Mikrofon iznini verin.", "Konuşun ve Kaydı bitir'e basın.", "Ses gönderilir; ses modeli açıksa metin de eklenir."] },
      ] },
      { id: "usage", title: "Kullanım ve kredi", lead: "Gerçek sayılar.", items: [
        { title: "Bakiyeyi gör", steps: ["Kenar çubuğuna bakın.", "Ayrıntı için Kullanım ve kredi sayfasını açın."] },
        { title: "Kullanımı gör", steps: ["Bugünü ve son yedi günü okuyun.", "Her kategori ayrı yazılır.", "Kredi geçmişi aşağıdadır."] },
      ] },
      { id: "files", title: "Dosyalar", lead: "Özel dosyalarınız.", items: [
        { title: "Yükleme", steps: ["Dosyalar'ı açın.", "Dosya yükle'ye basın.", "Sınır dosya başına 50 MB."] },
        { title: "İndirme", steps: ["İndir'e basın.", "Bağlantı özel ve kısa ömürlüdür."] },
      ] },
      { id: "inbox", title: "Gelen kutusu ve talepler", lead: "Yönetici ile iletişim.", items: [
        { title: "Talep gönder", steps: ["Gelen kutusu'nu açın.", "Konu ve metni yazın.", "Gönderin."] },
        { title: "Yanıtı oku", steps: ["Talebi açıp yazışmayı görün.", "Yönetici yanıtı burada gelir.", "Kapanana kadar devam edebilirsiniz."] },
      ] },
      { id: "settings", title: "Ayarlar", lead: "Dil, resim ve gizlilik.", items: [
        { title: "Dili değiştir", steps: ["Ayarlar'ı açın.", "Bir dil seçin.", "Seçim hesapta saklanır."] },
        { title: "Profil resmi", steps: ["Resim düğmesine basın.", "Galeriden veya kameradan seçin.", "Resim özeldir; yoksa adın ilk harfi görünür."] },
      ] },
      { id: "admin-keys", title: "Yönetici: anahtarlar", lead: "Anahtar ekle, modelleri oku.", items: [
        { title: "Anahtar ekle", steps: ["Sağlayıcılar ve anahtarlar'ı açın.", "Anahtarı yapıştırıp Otomatik algıla'ya basın.", "Modelleri okuyup kaydedin."] },
        { title: "Anahtarı test et", steps: ["Anahtarı test et'e basın.", "Hata varsa adresi veya anahtarı düzeltin."] },
      ] },
      { id: "admin-models", title: "Yönetici: modeller", lead: "Kategori, sıra ve fiyat.", items: [
        { title: "Kategori ver", steps: ["Model kataloğu'nu açın.", "Kategori düğmesine basın.", "Sırayı yukarı ve aşağı ile değiştirip kaydedin."] },
        { title: "Fiyat ve kota", steps: ["1000 token fiyatını veya sabit fiyatı yazın.", "Günlük ücretsiz kotayı girin.", "Fiyatı kaydet'e basın."] },
      ] },
      { id: "admin-routing", title: "Yönetici: yönlendirme", lead: "Yedek sırası ve varsayılan model.", items: [
        { title: "Sırayı ayarla", steps: ["Yetenek yönlendirme'yi açın.", "Modelleri sıralayın.", "Kaydedin; sunucu bu sırayı izler."] },
        { title: "Varsayılan", steps: ["Varsayılan modele yıldız koyun.", "Başarısız model sessizce atlanır."] },
      ] },
      { id: "admin-profiles", title: "Yönetici: profiller", lead: "Yönetici ve üye profilleri ayrıdır.", items: [
        { title: "Profili düzenle", steps: ["Üye ve yönetici profilleri'ni açın.", "Her rolü ayrı düzenleyin.", "Dil ve üslubu seçin."] },
        { title: "Kimlik kuralı", steps: ["Kimlik cümlesi sunucuda sabittir.", "Profil model veya şirket adı gösteremez."] },
      ] },
      { id: "admin-members", title: "Yönetici: üyeler", lead: "Erişim ve kredi.", items: [
        { title: "Kredi ver", steps: ["Üyeler ve kota'yı açın.", "Üyeyi seçin.", "Miktar ve nedeni yazıp kaydedin."] },
        { title: "Hesabı kısıtla", steps: ["Üyeyi seçin.", "Askıya al veya geri aç.", "Her değişiklik denetim kaydına yazılır."] },
      ] },
    ],
  },
};

const TOUR_KEY = "sk-tour-done";
const TOUR_OFF_KEY = "sk-tour-hidden";

/** The guide page: real, short, numbered steps for every part of the panel. */
export default function HelpCenter({ language = "fa" }: { language?: Language }) {
  const content = CONTENT[language] ?? CONTENT.fa;
  return (
    <div className="page-view">
      <div className="page-heading">
        <div>
          <span className="eyebrow"><BookOpen size={13} /> SK Team</span>
          <h1>{content.title}</h1>
          <p>{content.lead}</p>
        </div>
      </div>
      <div className="help-grid">
        {content.sections.map(section => (
          <section className="help-card" key={section.id} id={`help-${section.id}`}>
            <h2>{section.title}</h2>
            <p className="help-lead">{section.lead}</p>
            {section.items.map(item => (
              <div className="help-block" key={item.title}>
                <strong>{item.title}</strong>
                <ol>
                  {item.steps.map(step => <li key={step}>{step}</li>)}
                </ol>
              </div>
            ))}
          </section>
        ))}
      </div>
      <button className="sk-ghost help-tour-reset" onClick={() => { localStorage.removeItem(TOUR_OFF_KEY); localStorage.removeItem(TOUR_KEY); window.location.reload(); }}>
        {language === "en" ? "Show the intro tour again" : language === "tr" ? "Tanıtım turunu tekrar göster" : "تور آشنایی را دوباره نشان بده"}
      </button>
    </div>
  );
}

/**
 * Short first-visit tour. "Later" closes it for this visit; "Do not show again" is saved on the
 * device, so the tour never comes back for that person.
 */
export function FirstVisitTour({ language = "fa" }: { language?: Language }) {
  const content = CONTENT[language] ?? CONTENT.fa;
  const [visible, setVisible] = useState(false);
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (localStorage.getItem(TOUR_OFF_KEY) === "1") return;
    if (sessionStorage.getItem(TOUR_KEY) === "1") return;
    setVisible(true);
  }, []);

  const close = (forever: boolean) => {
    sessionStorage.setItem(TOUR_KEY, "1");
    if (forever) localStorage.setItem(TOUR_OFF_KEY, "1");
    setVisible(false);
  };

  if (!visible) return null;
  const tip = content.tour[index];
  const last = index === content.tour.length - 1;

  return (
    <div className="sk-tour" role="dialog" aria-label={content.title}>
      <div className="sk-tour-card">
        <button className="sk-tour-close" aria-label="close" onClick={() => close(false)}><X size={15} /></button>
        <span className="sk-tour-step">{index + 1} / {content.tour.length}</span>
        <h3>{tip.title}</h3>
        <p>{tip.body}</p>
        <div className="sk-tour-actions">
          <button className="sk-ghost" onClick={() => close(false)}>{content.later}</button>
          <button className="sk-ghost" onClick={() => close(true)}><CheckCircle2 size={14} />{content.never}</button>
          {last
            ? <button className="sk-primary" onClick={() => close(false)}>{content.done}</button>
            : <button className="sk-primary" onClick={() => setIndex(value => value + 1)}>{content.next} {language === "fa" ? <ArrowLeft size={14} /> : <ArrowRight size={14} />}</button>}
        </div>
      </div>
    </div>
  );
}
