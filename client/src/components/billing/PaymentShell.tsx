import { useEffect, useState } from "react";
import { CheckCircle2, CreditCard, RefreshCw, WalletCards } from "lucide-react";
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

  const t = (fa: string, en: string, tr: string) => (language === "en" ? en : language === "tr" ? tr : fa);

  async function load() {
    const [packagesResponse, accountResponse] = await Promise.all([
      authenticatedFetch("/api/billing/packages"),
      authenticatedFetch("/api/billing/account"),
    ]);

    if (packagesResponse.ok) {
      const payload = (await packagesResponse.json()) as { packages: CreditPackage[] };
      setPackages(payload.packages ?? []);
    }

    if (accountResponse.ok) {
      const payload = (await accountResponse.json()) as { account: CreditAccount };
      setAccount(payload.account);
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
        payment?: { configured: boolean; redirectUrl: string | null };
        error?: string;
      };

      if (!response.ok) {
        setNotice(payload.error ?? "ORDER_CREATE_FAILED");
        return;
      }

      if (payload.payment?.configured && payload.payment.redirectUrl) {
        window.location.assign(payload.payment.redirectUrl);
        return;
      }

      setNotice(
        t(
          "سفارش ثبت شد؛ درگاه آنلاین هنوز فعال نیست.",
          "Order created; the online gateway is not active yet.",
          "Sipariş oluşturuldu; çevrimiçi ödeme henüz etkin değil.",
        ),
      );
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

      <div className="sk-package-grid">
        {packages.map((item) => (
          <article className="sk-package-card" key={item.code}>
            <CreditCard size={20} />
            <strong>{item.title}</strong>
            <span>
              {item.credits.toLocaleString(language === "fa" ? "fa-IR" : "en-US")}{" "}
              {t("اعتبار", "credits", "kredi")}
            </span>
            <small>
              {item.amountMinor.toLocaleString(language === "fa" ? "fa-IR" : "en-US")} {item.currency}
            </small>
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
