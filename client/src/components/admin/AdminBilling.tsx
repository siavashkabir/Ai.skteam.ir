import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, CreditCard, Loader2, Plus, Save, TriangleAlert } from "lucide-react";
import { authenticatedFetch } from "@/lib/api";
import { formatRial, localeOf, toRialInput } from "@/lib/money";
import type { Language } from "@/lib/i18n";

type PackageRow = {
  code: string;
  title: string;
  credits: number;
  amount_minor: number;
  currency: string;
  active: boolean;
  sort_order: number;
};

const TEXT: Record<Language, Record<string, string>> = {
  fa: {
    title: "پرداخت، شماره کارت و بسته‌های اعتبار",
    lead: "شماره کارتی که عضو باید به آن واریز کند را اینجا ثبت کن. قیمت هر بسته به ریال است و در صفحهٔ عضو با جداکنندهٔ هزارگان دیده می‌شود.",
    cardTitle: "شماره کارت دریافت پول", cardNumber: "شماره کارت", holder: "نام صاحب حساب",
    saveCard: "ذخیرهٔ شماره کارت", cardSaved: "شماره کارت ذخیره شد.", cardFailed: "ذخیرهٔ شماره کارت انجام نشد.",
    packages: "بسته‌های اعتبار", add: "بستهٔ تازه", code: "کد", packageTitle: "عنوان", credits: "اعتبار",
    price: "قیمت (ریال)", active: "فعال", order: "ترتیب", saveAll: "ذخیرهٔ همهٔ بسته‌ها",
    saved: "بسته‌ها ذخیره شد.", failed: "ذخیرهٔ بسته‌ها انجام نشد.", empty: "هنوز بسته‌ای ثبت نشده است.",
    invalid: "کد، عنوان و اعتبار هر بسته را کامل کن. اعتبار باید عددی بزرگ‌تر از صفر باشد.",
    preview: "روی صفحهٔ عضو", perPackage: "ذخیره", rowSaved: "این بسته ذخیره شد.", rowFailed: "ذخیرهٔ این بسته انجام نشد.",
  },
  en: {
    title: "Payment, card number and credit packages",
    lead: "Register the card a member pays to. Each package price is in Rial and shows with a thousands separator on the member page.",
    cardTitle: "Card that receives the money", cardNumber: "Card number", holder: "Account holder name",
    saveCard: "Save the card number", cardSaved: "Card number saved.", cardFailed: "The card number was not saved.",
    packages: "Credit packages", add: "New package", code: "Code", packageTitle: "Title", credits: "Credits",
    price: "Price (Rial)", active: "Active", order: "Order", saveAll: "Save all packages",
    saved: "Packages saved.", failed: "Packages were not saved.", empty: "No package yet.",
    invalid: "Fill the code, title and credits of every package. Credits must be a number above zero.",
    preview: "On the member page", perPackage: "Save", rowSaved: "This package was saved.", rowFailed: "This package was not saved.",
  },
  tr: {
    title: "Ödeme, kart numarası ve kredi paketleri",
    lead: "Üyenin ödeme yapacağı kartı buraya kaydedin. Paket fiyatı riyal cinsindendir ve üye sayfasında binlik ayırıcıyla görünür.",
    cardTitle: "Parayı alan kart", cardNumber: "Kart numarası", holder: "Hesap sahibi adı",
    saveCard: "Kart numarasını kaydet", cardSaved: "Kart numarası kaydedildi.", cardFailed: "Kart numarası kaydedilemedi.",
    packages: "Kredi paketleri", add: "Yeni paket", code: "Kod", packageTitle: "Başlık", credits: "Kredi",
    price: "Fiyat (riyal)", active: "Etkin", order: "Sıra", saveAll: "Tüm paketleri kaydet",
    saved: "Paketler kaydedildi.", failed: "Paketler kaydedilemedi.", empty: "Henüz paket yok.",
    invalid: "Her paketin kodu, başlığı ve kredisi dolu olmalı. Kredi sıfırdan büyük bir sayı olmalı.",
    preview: "Üye sayfasında", perPackage: "Kaydet", rowSaved: "Bu paket kaydedildi.", rowFailed: "Bu paket kaydedilemedi.",
  },
};

const emptyPackage = (index: number): PackageRow => ({
  code: `pack-${index + 1}`,
  title: "",
  credits: 100,
  amount_minor: 100000,
  currency: "IRR",
  active: true,
  sort_order: index + 1,
});

/** Payment settings for the owner: the card members pay to, and the packages with their prices. */
export default function AdminBilling({ language = "fa" }: { language?: Language }) {
  const t = (key: string) => TEXT[language][key] ?? TEXT.fa[key] ?? key;
  const locale = localeOf(language);
  const [card, setCard] = useState({ cardNumber: "", cardHolder: "" });
  const [cardState, setCardState] = useState<"loading" | "ready">("loading");
  const [packages, setPackages] = useState<PackageRow[]>([]);
  const [packageTotal, setPackageTotal] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; ok: boolean } | null>(null);

  const load = useCallback(async () => {
    const [paymentResponse, packagesResponse] = await Promise.all([
      authenticatedFetch("/api/admin/billing/payment-info"),
      authenticatedFetch("/api/admin/billing/packages"),
    ]);
    if (paymentResponse.ok) {
      const payload = (await paymentResponse.json()) as { payment: { cardNumber: string | null; cardHolder: string | null } };
      setCard({ cardNumber: payload.payment.cardNumber ?? "", cardHolder: payload.payment.cardHolder ?? "" });
    }
    if (packagesResponse.ok) {
      const payload = (await packagesResponse.json()) as { packages: PackageRow[]; total?: number };
      setPackages(payload.packages ?? []);
      setPackageTotal(payload.total ?? null);
    }
    setCardState("ready");
  }, []);

  useEffect(() => { void load(); }, [load]);

  const saveCard = async () => {
    setBusy("card");
    setNotice(null);
    const response = await authenticatedFetch("/api/admin/billing/payment-info", {
      method: "PUT",
      body: JSON.stringify({ cardNumber: card.cardNumber.trim(), cardHolder: card.cardHolder.trim() }),
    });
    setNotice({ text: response.ok ? t("cardSaved") : t("cardFailed"), ok: response.ok });
    setBusy(null);
  };

  const update = (index: number, patch: Partial<PackageRow>) => {
    setPackages(current => current.map((row, position) => (position === index ? { ...row, ...patch } : row)));
  };

  const savePackages = async (rows: PackageRow[], tag: string) => {
    const clean = rows.filter(row => row.code.trim() && row.title.trim() && Number(row.credits) > 0);
    if (clean.length === 0 || clean.length !== rows.length) {
      setNotice({ text: t("invalid"), ok: false });
      return;
    }
    setBusy(tag);
    setNotice(null);
    const response = await authenticatedFetch("/api/admin/billing/packages", {
      method: "PUT",
      body: JSON.stringify({
        packages: clean.map((row, index) => ({
          code: row.code.trim().toLowerCase(),
          title: row.title.trim(),
          credits: Math.round(Number(row.credits)),
          amountMinor: Math.round(Number(row.amount_minor)),
          currency: row.currency || "IRR",
          active: row.active,
          sortOrder: Number(row.sort_order) || index + 1,
        })),
      }),
    });
    setNotice({ text: response.ok ? (tag === "all" ? t("saved") : t("rowSaved")) : (tag === "all" ? t("failed") : t("rowFailed")), ok: response.ok });
    if (response.ok) await load();
    setBusy(null);
  };

  return (
    <div className="admin-grid single-wide">
      <div className="admin-panel">
        <div className="card-title-row">
          <div><span className="eyebrow">{t("cardTitle")}</span><h2>{t("title")}</h2></div>
          <CreditCard size={19} />
        </div>
        <p className="panel-lead">{t("lead")}</p>
        <div className="provider-wizard-grid">
          <label className="provider-wizard-field">
            <span>{t("cardNumber")}</span>
            <input value={card.cardNumber} onChange={event => setCard({ ...card, cardNumber: event.target.value })} placeholder="6037-9977-0000-0000" inputMode="numeric" dir="ltr" />
          </label>
          <label className="provider-wizard-field">
            <span>{t("holder")}</span>
            <input value={card.cardHolder} onChange={event => setCard({ ...card, cardHolder: event.target.value })} placeholder="—" />
          </label>
        </div>
        <div className="provider-wizard-actions">
          <button className="sk-primary catalog-btn" onClick={() => void saveCard()} disabled={busy !== null || cardState === "loading"}>
            {busy === "card" ? <Loader2 size={14} className="spin" /> : <Save size={14} />}{t("saveCard")}
          </button>
        </div>
        {notice && (
          <div className={notice.ok ? "provider-wizard-ok" : "provider-wizard-alert"} role="status">
            {notice.ok ? <CheckCircle2 size={14} /> : <TriangleAlert size={14} />}{notice.text}
          </div>
        )}
      </div>

      <div className="admin-panel">
        <div className="card-title-row">
          <div><span className="eyebrow">{t("packages")}</span><h2>{t("packages")}</h2></div>
          <button className="sk-ghost catalog-btn" onClick={() => setPackages(current => [...current, emptyPackage(current.length)])} disabled={busy !== null}>
            <Plus size={14} />{t("add")}
          </button>
        </div>
        {packages.length === 0 && <div className="sk-empty">{t("empty")}</div>}
        <div className="package-editor is-scroll">
          {packages.map((row, index) => (
            <div className="package-row" key={`${row.code}-${index}`}>
              <label>
                <span>{t("code")}</span>
                <input value={row.code} onChange={event => update(index, { code: event.target.value })} dir="ltr" />
              </label>
              <label>
                <span>{t("packageTitle")}</span>
                <input value={row.title} onChange={event => update(index, { title: event.target.value })} />
              </label>
              <label>
                <span>{t("credits")}</span>
                <input type="number" min={1} value={row.credits} onChange={event => update(index, { credits: Number(event.target.value) })} />
              </label>
              <label>
                <span>{t("price")}</span>
                <input
                  className="package-price"
                  inputMode="numeric"
                  value={Number(row.amount_minor).toLocaleString("en-US")}
                  onChange={event => update(index, { amount_minor: toRialInput(event.target.value) })}
                />
              </label>
              <label>
                <span>{t("order")}</span>
                <input type="number" min={0} value={row.sort_order} onChange={event => update(index, { sort_order: Number(event.target.value) })} />
              </label>
              <label>
                <span>{t("active")}</span>
                <select value={row.active ? "yes" : "no"} onChange={event => update(index, { active: event.target.value === "yes" })}>
                  <option value="yes">✓</option>
                  <option value="no">—</option>
                </select>
              </label>
              <div className="package-full pay-card-note">
                {t("preview")}: <strong>{formatRial(row.amount_minor, locale)}</strong>
              </div>
              <div className="package-full provider-wizard-actions">
                <button className="sk-ghost catalog-btn" onClick={() => void savePackages([row], `row-${index}`)} disabled={busy !== null}>
                  {busy === `row-${index}` ? <Loader2 size={13} className="spin" /> : <Save size={13} />}{t("perPackage")}
                </button>
              </div>
            </div>
          ))}
        </div>
        {packages.length > 0 && (
          <div className="list-footer">
            <span>{packageTotal === null ? `${packages.length.toLocaleString("fa-IR")} بسته` : `${packages.length.toLocaleString("fa-IR")} از ${packageTotal.toLocaleString("fa-IR")} بسته`}</span>
            <em>{packageTotal !== null && packages.length >= packageTotal ? "پایان لیست" : "بیشتر از این نیست"}</em>
          </div>
        )}
        {packages.length > 0 && (
          <div className="provider-wizard-actions" style={{ marginTop: 12 }}>
            <button className="sk-primary catalog-btn" onClick={() => void savePackages(packages, "all")} disabled={busy !== null}>
              {busy === "all" ? <Loader2 size={14} className="spin" /> : <Save size={14} />}{t("saveAll")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
