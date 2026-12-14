import { useEffect, useState } from "react";
import { RefreshCw, Save, Shield } from "lucide-react";
import { authenticatedFetch } from "@/lib/api";

type QuotaRow = {
  daily_message_limit: number | null;
  daily_token_limit: number | null;
  monthly_token_limit: number | null;
  daily_credit_limit: number | null;
  monthly_credit_limit: number | null;
  reset_hour: number;
  timezone: string;
  bypass: boolean;
  tokens_used_today: number;
  tokens_used_month: number;
  credits_used_today: number;
  credits_used_month: number;
};

const DEFAULT: QuotaRow = {
  daily_message_limit: null,
  daily_token_limit: null,
  monthly_token_limit: null,
  daily_credit_limit: null,
  monthly_credit_limit: null,
  reset_hour: 0,
  timezone: "Asia/Tehran",
  bypass: false,
  tokens_used_today: 0,
  tokens_used_month: 0,
  credits_used_today: 0,
  credits_used_month: 0,
};

const TIMEZONES = [
  "Asia/Tehran",
  "UTC",
  "Asia/Dubai",
  "Asia/Istanbul",
  "Europe/London",
  "America/New_York",
];

interface Props {
  memberId: string;
  language?: "fa" | "en" | "tr";
  onSaved?: () => void;
}

export default function UserQuotaForm({ memberId, language = "fa", onSaved }: Props) {
  const [quota, setQuota] = useState<QuotaRow>(DEFAULT);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; msg: string } | null>(null);

  const t = (fa: string, en: string, tr: string) =>
    language === "en" ? en : language === "tr" ? tr : fa;

  useEffect(() => {
    setLoading(true);
    void authenticatedFetch(`/api/admin/members/${memberId}/quota`)
      .then(async (res) => {
        if (res.ok) {
          const data = (await res.json()) as { quota: QuotaRow | null };
          if (data.quota) setQuota({ ...DEFAULT, ...data.quota });
        }
      })
      .finally(() => setLoading(false));
  }, [memberId]);

  async function save() {
    setSaving(true);
    setNotice(null);
    try {
      const res = await authenticatedFetch(`/api/admin/members/${memberId}/quota`, {
        method: "PUT",
        body: JSON.stringify({
          dailyMessageLimit: quota.daily_message_limit,
          dailyTokenLimit: quota.daily_token_limit,
          monthlyTokenLimit: quota.monthly_token_limit,
          dailyCreditLimit: quota.daily_credit_limit,
          monthlyCreditLimit: quota.monthly_credit_limit,
          resetHour: quota.reset_hour,
          timezone: quota.timezone,
          bypass: quota.bypass,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as { error?: string; detail?: string };
      setNotice({
        ok: res.ok,
        msg: res.ok
          ? t("سهمیه ذخیره شد.", "Quota saved.", "Kota kaydedildi.")
          : `${t("ذخیره ناموفق بود.", "Save failed.", "Kaydetme başarısız.")} ${payload.detail || payload.error || ""}`.trim(),
      });
      if (res.ok && onSaved) onSaved();
    } finally {
      setSaving(false);
    }
  }

  function numField(label: string, key: keyof QuotaRow) {
    return (
      <div className="sk-studio-field">
        <label>{label}</label>
        <input
          type="number"
          min={0}
          placeholder={t("بدون محدودیت", "unlimited", "sınırsız")}
          value={quota[key] === null ? "" : String(quota[key])}
          onChange={(e) =>
            setQuota((prev) => ({
              ...prev,
              [key]: e.target.value === "" ? null : Number(e.target.value),
            }))
          }
        />
      </div>
    );
  }

  if (loading) {
    return (
      <div
        style={{
          color: "var(--sk-text-dim)",
          fontSize: 13,
          padding: "12px 0",
          display: "flex",
          alignItems: "center",
          gap: 8,
        }}
      >
        <RefreshCw size={14} className="spin" />
        {t("در حال بارگذاری سهمیه…", "Loading quota…", "Kota yükleniyor…")}
      </div>
    );
  }

  return (
    <div
      style={{
        background: "var(--sk-surface)",
        border: "1px solid var(--sk-border)",
        borderRadius: "var(--sk-radius-card)",
        padding: "20px",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 20 }}>
        <Shield size={16} style={{ color: "var(--sk-brand-2)" }} />
        <strong style={{ fontSize: 14 }}>{t("سهمیه و معافیت", "Quota & bypass", "Kota ve atlama")}</strong>
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit,minmax(140px,1fr))",
          gap: 10,
          marginBottom: 20,
          background: "var(--sk-surface-2)",
          borderRadius: "var(--sk-radius-chip)",
          padding: "12px 14px",
          fontSize: 12,
          color: "var(--sk-text-dim)",
        }}
      >
        {(
          [
            [t("توکن امروز", "Tokens today", "Bugün token"), quota.tokens_used_today],
            [t("توکن ماه", "Tokens month", "Bu ay token"), quota.tokens_used_month],
            [t("اعتبار امروز", "Credits today", "Bugün kredi"), quota.credits_used_today],
            [t("اعتبار ماه", "Credits month", "Bu ay kredi"), quota.credits_used_month],
          ] as [string, number][]
        ).map(([label, val]) => (
          <div key={label}>
            <div>{label}</div>
            <div style={{ fontWeight: 700, fontSize: 15, color: "var(--sk-text)", marginTop: 2 }}>
              {Number(val).toLocaleString(language === "fa" ? "fa-IR" : "en-US")}
            </div>
          </div>
        ))}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(130px,1fr))", gap: 12, marginBottom: 16 }}>
        {numField(t("پیام روزانه", "Daily messages", "Günlük mesaj"), "daily_message_limit")}
        {numField(t("توکن روزانه", "Daily tokens", "Günlük token"), "daily_token_limit")}
        {numField(t("توکن ماهانه", "Monthly tokens", "Aylık token"), "monthly_token_limit")}
        {numField(t("اعتبار روزانه", "Daily credits", "Günlük kredi"), "daily_credit_limit")}
        {numField(t("اعتبار ماهانه", "Monthly credits", "Aylık kredi"), "monthly_credit_limit")}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(130px,1fr))", gap: 12, marginBottom: 16 }}>
        <div className="sk-studio-field">
          <label>{t("ساعت ریست (۰–۲۳)", "Reset hour (0–23)", "Sıfırlama saati (0–23)")}</label>
          <input
            type="number"
            min={0}
            max={23}
            value={quota.reset_hour}
            onChange={(e) =>
              setQuota((prev) => ({
                ...prev,
                reset_hour: Math.max(0, Math.min(23, Number(e.target.value))),
              }))
            }
          />
        </div>
        <div className="sk-studio-field">
          <label>{t("منطقه زمانی", "Timezone", "Saat dilimi")}</label>
          <select
            value={quota.timezone}
            onChange={(e) => setQuota((prev) => ({ ...prev, timezone: e.target.value }))}
          >
            {TIMEZONES.map((tz) => (
              <option key={tz} value={tz}>
                {tz}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 12,
          background: quota.bypass ? "rgba(31,21,222,.12)" : "var(--sk-surface-2)",
          border: `1px solid ${quota.bypass ? "var(--sk-brand)" : "var(--sk-border)"}`,
          borderRadius: "var(--sk-radius-chip)",
          padding: "12px 14px",
          marginBottom: 16,
          cursor: "pointer",
        }}
        onClick={() => setQuota((prev) => ({ ...prev, bypass: !prev.bypass }))}
      >
        <div
          style={{
            width: 36,
            height: 20,
            borderRadius: 999,
            background: quota.bypass ? "var(--sk-brand)" : "var(--sk-border)",
            position: "relative",
            transition: ".2s",
            flexShrink: 0,
          }}
        >
          <span
            style={{
              position: "absolute",
              top: 2,
              width: 16,
              height: 16,
              borderRadius: "50%",
              background: "#fff",
              transition: ".2s",
              right: quota.bypass ? 2 : 18,
            }}
          />
        </div>
        <div>
          <div
            style={{
              fontWeight: 600,
              fontSize: 13,
              color: quota.bypass ? "var(--sk-brand-2)" : "var(--sk-text)",
            }}
          >
            Admin Bypass
          </div>
          <div style={{ fontSize: 11, color: "var(--sk-text-dim)" }}>
            {t(
              "بررسی موجودی و سهمیه برای این کاربر صرف نظر می‌شود. مصرف همچنان ثبت می‌شود.",
              "Balance and quota checks are skipped for this user. Usage is still logged.",
              "Bu kullanıcı için bakiye ve kota kontrolleri atlanır. Kullanım yine de kaydedilir.",
            )}
          </div>
        </div>
      </div>

      {notice && (
        <div
          style={{
            color: notice.ok ? "var(--sk-success)" : "var(--sk-error)",
            fontSize: 13,
            marginBottom: 12,
          }}
        >
          {notice.msg}
        </div>
      )}

      <button
        className="sk-primary"
        data-sk-primary
        style={{ padding: "9px 20px", display: "flex", alignItems: "center", gap: 7 }}
        disabled={saving}
        onClick={() => void save()}
      >
        {saving ? <RefreshCw size={14} className="spin" /> : <Save size={14} />}
        {t("ذخیره سهمیه", "Save quota", "Kotayı kaydet")}
      </button>
    </div>
  );
}
