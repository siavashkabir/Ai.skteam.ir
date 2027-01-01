import { useEffect, useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, Copy, CreditCard, RefreshCw, WalletCards } from "lucide-react";
import { formatRial, localeOf } from "@/lib/money";
import { authenticatedFetch } from "@/lib/api";

type CreditPackage = {
  code: string;
  title: string;
  credits: number;
  amountMinor: number;
  currency: string;
};

type CreditAccount = {
  balance: number;
  reserved: number;
  lifetime_purchased: number;
  lifetime_consumed: number;
};

export default function PaymentShell({ language = "fa" }: { language?: "fa" | "en" | "tr" }) {
  const [packages, setPackages] = useState<CreditPackage[]>([]);
  const [account, setAccount] = useState<CreditAccount | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [payment, setPayment] = useState<{ cardNumber: string | null; cardHolder: string | null; configured: boolean } | null>(null);
  const [copied, setCopied] = useState(false);

  const t = (fa: string, en: string, tr: string) => (language === "en" ? en : language === "tr" ? tr : fa);

  async function load() {
    const [packagesResponse, accountResponse, paymentResponse] = await Promise.all([
      authenticatedFetch("/api/billing/packages"),
      authenticatedFetch("/api/billing/account"),
      authenticatedFetch("/api/billing/payment-info"),
    ]);

    if (packagesResponse.ok) {
      const payload = (await packagesResponse.json()) as { packages: CreditPackage[] };
      setPackages(payload.packages ?? []);
    }

    if (accountResponse.ok) {
      const payload = (await accountResponse.json()) as { account: CreditAccount };
      setAccount(payload.account);
    }

    if (paymentResponse.ok) {
      const payload = (await paymentResponse.json()) as { payment: { cardNumber: string | null; cardHolder: string | null; configured: boolean } };
      setPayment(payload.payment);
    }
  }

  async function copyCard() {
    if (!payment?.cardNumber) return;
    const value = payment.cardNumber.replace(/[^0-9]/g, "");
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      toast.success(t("شماره کارت کپی شد", "Card number copied", "Kart numarası kopyalandı"));
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      const message = t("کپی نشد؛ شماره را دستی بردار.", "Copy failed; copy the number by hand.", "Kopyalanamadı; numarayı elle alın.");
      setNotice(message);
      toast.error(message);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function createOrder(item: CreditPackage) {
    setBusy(item.code);
    setNotice(null);
    try {
      const response = await authenticatedFetch("/api/billing/orders", {
        method: "POST",
        body: JSON.stringify({ packageCode: item.code, idempotencyKey: crypto.randomUUID() }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        order?: { id: string };
        payment?: { configured: boolean; gateway?: string; redirectUrl: string | null };
        error?: string;
      };

      if (!response.ok) {
        setNotice(payload.error ?? "ORDER_CREATE_FAILED");
        return;
      }

      if (payload.payment?.configured && payload.order?.id) {
        const startResponse = await authenticatedFetch(`/api/payments/orders/${payload.order.id}/start`, {
          method: "POST",
          body: JSON.stringify({ gateway: payload.payment.gateway ?? "zarinpal" }),
        });
        const startPayload = (await startResponse.json().catch(() => ({}))) as {
          payment?: { redirectUrl?: string };
          error?: string;
        };
        if (startResponse.ok && startPayload.payment?.redirectUrl) {
          window.location.assign(startPayload.payment.redirectUrl);
          return;
        }
        setNotice(startPayload.error ?? "PAYMENT_START_FAILED");
        return;
      }

      const message = t(
        "سفارش ثبت شد و در فهرست سفارش‌های صفحهٔ اعتبار دیده می‌شود. درگاه آنلاین هنوز فعال نیست.",
        "The order is saved and appears in the order list on the credits page. The online gateway is not active yet.",
        "Sipariş kaydedildi ve kredi sayfasındaki sipariş listesinde görünür. Çevrimiçi ödeme henüz etkin değil.",
      );
      setNotice(message);
      toast.success(message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="sk-payment-shell">
      <section className="sk-balance-card">
        <span>
          <WalletCards size={21} />
        </span>
        <div>
          <small>{t("اعتبار قابل مصرف", "Available credits", "Kullanılabilir kredi")}</small>
          <strong>
            {Number((account?.balance ?? 0) - (account?.reserved ?? 0)).toLocaleString(
              language === "fa" ? "fa-IR" : "en-US",
            )}
          </strong>
        </div>
        <div>
          <small>{t("رزروشده", "Reserved", "Ayrılmış")}</small>
          <strong>
            {Number(account?.reserved ?? 0).toLocaleString(language === "fa" ? "fa-IR" : "en-US")}
          </strong>
        </div>
      </section>

      <section className="pay-card">
        <div className="card-title-row"><div><span className="eyebrow">{t("پرداخت کارت به کارت", "Card transfer", "Kartla ödeme")}</span><h3>{t("شماره کارت برای واریز", "Card number to pay", "Ödeme için kart numarası")}</h3></div><CreditCard size={18} /></div>
        {payment?.configured && payment.cardNumber ? (
          <>
            <div className="pay-card-number">{payment.cardNumber}</div>
            <div className="pay-card-row">
              <span>{t("به نام", "Holder", "Sahip")}: <strong>{payment.cardHolder || "—"}</strong></span>
              <button type="button" className="pay-copy" onClick={() => void copyCard()}>{copied ? <CheckCircle2 size={14} /> : <Copy size={14} />}{copied ? t("کپی شد", "Copied", "Kopyalandı") : t("کپی شماره کارت", "Copy the number", "Numarayı kopyala")}</button>
            </div>
            <p className="pay-card-note">
              {t("بعد از واریز، شماره پیگیری و مبلغ را برای مدیر بفرست تا اعتبار به حسابت اضافه شود. تا تأیید مدیر، سفارش در حال انتظار می‌ماند.",
                "After the transfer, send the tracking number and the amount to the admin so your credits can be added. The order stays pending until the admin confirms it.",
                "Transferden sonra takip numarasını ve tutarı yöneticiye gönderin; kredi eklenir. Yönetici onaylayana kadar sipariş bekler.")}
            </p>
          </>
        ) : (
          <p className="pay-card-note">
            {t("شماره کارت هنوز ثبت نشده است. به مدیر اطلاع بده تا شماره کارت را در پنل ثبت کند.",
              "No card number is registered yet. Tell the admin to add it in the panel.",
              "Kart numarası henüz kayıtlı değil. Yöneticiye bildirin, panelden eklesin.")}
          </p>
        )}
      </section>

      <div className="sk-package-grid">
        {packages.map((item) => (
          <article className="sk-package-card" key={item.code}>
            <CreditCard size={20} />
            <strong>{item.title}</strong>
            <span>
              {item.credits.toLocaleString(language === "fa" ? "fa-IR" : "en-US")}{" "}
              {t("اعتبار", "credits", "kredi")}
            </span>
            <small className="pay-price">{formatRial(item.amountMinor, localeOf(language))}</small>
            <button className="sk-primary" disabled={busy !== null} onClick={() => void createOrder(item)}>
              {busy === item.code ? <RefreshCw size={14} className="spin" /> : <CheckCircle2 size={14} />}
              {t("ثبت سفارش", "Create order", "Sipariş oluştur")}
            </button>
          </article>
        ))}
      </div>

      {notice && <div className="sk-billing-notice">{notice}</div>}
    </div>
  );
}
