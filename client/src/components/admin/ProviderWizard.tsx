import { useEffect, useState } from "react";
import { Check, ChevronRight, RefreshCw, ServerCog, Zap } from "lucide-react";
import { authenticatedFetch } from "@/lib/api";

type Step = "form" | "test" | "discover" | "done";

type ProviderForm = {
  providerName: string;
  displayName: string;
  endpoint: string;
  apiType: string;
  apiKey: string;
};

const API_TYPES = [
  { value: "openai", label: "OpenAI-compatible" },
  { value: "anthropic", label: "Anthropic" },
  { value: "gemini", label: "Google Gemini" },
  { value: "cohere", label: "Cohere" },
  { value: "custom", label: "Custom" },
];

const empty: ProviderForm = {
  providerName: "",
  displayName: "",
  endpoint: "",
  apiType: "openai",
  apiKey: "",
};

interface Props {
  onDone: (providerId: string, autoChatModel: string | null) => void;
  onCancel: () => void;
  language?: "fa" | "en" | "tr";
}

export default function ProviderWizard({ onDone, onCancel, language = "fa" }: Props) {
  const [step, setStep] = useState<Step>("form");
  const [form, setForm] = useState<ProviderForm>(() => {
    try {
      const saved = sessionStorage.getItem("sk-provider-wizard-draft");
      if (!saved) return empty;
      return { ...empty, ...(JSON.parse(saved) as Partial<ProviderForm>), apiKey: "" };
    } catch { return empty; }
  });
  const [providerId, setProviderId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [testOk, setTestOk] = useState<boolean | null>(null);
  const [discovered, setDiscovered] = useState<number | null>(null);
  const [autoChatModel, setAutoChatModel] = useState<string | null>(null);

  const t = (fa: string, en: string, tr: string) =>
    language === "en" ? en : language === "tr" ? tr : fa;

  // Keep the wizard draft across a reload; the API key is never stored.
  useEffect(() => {
    sessionStorage.setItem("sk-provider-wizard-draft", JSON.stringify({ providerName: form.providerName, displayName: form.displayName, endpoint: form.endpoint, apiType: form.apiType }));
  }, [form]);

  const field = (
    key: keyof ProviderForm,
    label: string,
    type: "text" | "password" | "select" = "text",
  ) => (
    <div className="sk-studio-field" key={key}>
      <label>{label}</label>
      {type === "select" ? (
        <select
          value={form[key]}
          onChange={(e) => setForm((prev) => ({ ...prev, [key]: e.target.value }))}
        >
          {API_TYPES.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      ) : (
        <input
          type={type}
          value={form[key]}
          autoComplete={type === "password" ? "new-password" : "off"}
          onChange={(e) => setForm((prev) => ({ ...prev, [key]: e.target.value }))}
        />
      )}
    </div>
  );

  async function saveProvider() {
    setError(null);
    setBusy(true);
    try {
      const res = await authenticatedFetch("/api/admin/providers", {
        method: "POST",
        body: JSON.stringify({
          providerName: form.providerName.trim(),
          displayName: form.displayName.trim() || form.providerName.trim(),
          endpoint: form.endpoint.trim(),
          apiType: form.apiType,
          apiKey: form.apiKey,
        }),
      });
      if (!res.ok) {
        const data = (await res.json()) as { error?: string };
        setError(data.error ?? "SAVE_FAILED");
        return;
      }
      const data = (await res.json()) as { provider: { id: string } };
      sessionStorage.removeItem("sk-provider-wizard-draft");
      setProviderId(data.provider.id);
      setStep("test");
    } finally {
      setBusy(false);
    }
  }

  async function testProvider() {
    if (!providerId) return;
    setError(null);
    setBusy(true);
    try {
      const res = await authenticatedFetch(`/api/admin/providers/${providerId}/test`, {
        method: "POST",
      });
      const data = (await res.json()) as { ok: boolean; error?: string };
      setTestOk(data.ok);
      if (!data.ok) {
        setError(data.error ?? "TEST_FAILED");
        return;
      }
      setStep("discover");
    } finally {
      setBusy(false);
    }
  }

  async function discoverModels() {
    if (!providerId) return;
    setError(null);
    setBusy(true);
    try {
      const res = await authenticatedFetch(`/api/admin/providers/${providerId}/discover`, {
        method: "POST",
      });
      const data = (await res.json()) as {
        discovered: number;
        autoChatModel: string | null;
        error?: string;
      };
      setDiscovered(data.discovered);
      setAutoChatModel(data.autoChatModel);
      setStep("done");
    } finally {
      setBusy(false);
    }
  }

  const steps: Array<{ key: Step; label: string }> = [
    { key: "form", label: t("ذخیره", "Save", "Kaydet") },
    { key: "test", label: t("تست", "Test", "Test") },
    { key: "discover", label: t("کشف مدل‌ها", "Discover", "Keşfet") },
    { key: "done", label: t("فعال", "Active", "Aktif") },
  ];

  const stepIndex = steps.findIndex((s) => s.key === step);

  return (
    <div
      style={{
        background: "var(--sk-surface)",
        border: "1px solid var(--sk-border)",
        borderRadius: "var(--sk-radius-card)",
        padding: "24px",
        maxWidth: 560,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 24, flexWrap: "wrap" }}>
        {steps.map((s, i) => (
          <div key={s.key} style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                width: 26,
                height: 26,
                borderRadius: "50%",
                fontSize: 12,
                fontWeight: 700,
                background:
                  i < stepIndex
                    ? "var(--sk-success)"
                    : i === stepIndex
                      ? "var(--sk-gradient)"
                      : "var(--sk-surface-2)",
                color: i <= stepIndex ? "#fff" : "var(--sk-text-dim)",
              }}
            >
              {i < stepIndex ? <Check size={13} /> : i + 1}
            </span>
            <span style={{ fontSize: 12, color: i === stepIndex ? "var(--sk-text)" : "var(--sk-text-dim)" }}>
              {s.label}
            </span>
            {i < steps.length - 1 && <ChevronRight size={14} style={{ color: "var(--sk-border)" }} />}
          </div>
        ))}
      </div>

      {step === "form" && (
        <div style={{ display: "grid", gap: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
            <ServerCog size={18} style={{ color: "var(--sk-brand-2)" }} />
            <strong style={{ fontSize: 15 }}>{t("افزودن Provider", "Add Provider", "Sağlayıcı ekle")}</strong>
          </div>
          {field("providerName", t("نام داخلی", "Internal name", "Dahili ad"))}
          {field("displayName", t("نام نمایشی (اختیاری)", "Display name (optional)", "Görünen ad (isteğe bağlı)"))}
          {field("endpoint", t("آدرس API", "API endpoint", "API adresi"))}
          {field("apiType", t("نوع API", "API type", "API türü"), "select")}
          {field("apiKey", t("کلید API", "API key", "API anahtarı"), "password")}
          {error && <div style={{ color: "var(--sk-error)", fontSize: 13 }}>{error}</div>}
          <div style={{ display: "flex", gap: 10, marginTop: 4 }}>
            <button
              className="sk-primary"
              data-sk-primary
              style={{ padding: "9px 20px" }}
              disabled={busy || !form.providerName.trim() || !form.endpoint.trim() || !form.apiKey.trim()}
              onClick={() => void saveProvider()}
            >
              {busy ? <RefreshCw size={14} className="spin" style={{ verticalAlign: "-2px" }} /> : null}{" "}
              {t("ذخیره و ادامه", "Save & continue", "Kaydet ve devam")}
            </button>
            <button
              style={{
                background: "none",
                border: "1px solid var(--sk-border)",
                borderRadius: "var(--sk-radius-pill)",
                color: "var(--sk-text-dim)",
                padding: "9px 16px",
                cursor: "pointer",
              }}
              onClick={onCancel}
            >
              {t("لغو", "Cancel", "İptal")}
            </button>
          </div>
        </div>
      )}

      {step === "test" && (
        <div style={{ display: "grid", gap: 16 }}>
          <strong style={{ fontSize: 15 }}>{t("تست اتصال", "Connection test", "Bağlantı testi")}</strong>
          <p style={{ color: "var(--sk-text-dim)", fontSize: 13, margin: 0 }}>
            {t(
              "سرور کلید را امتحان می‌کند. هیچ کلیدی در مرورگر ارسال نمی‌شود.",
              "The server tests your key. No key is sent from the browser.",
              "Sunucu anahtarı test eder. Tarayıcıdan hiçbir anahtar gönderilmez.",
            )}
          </p>
          {testOk === false && error && <div style={{ color: "var(--sk-error)", fontSize: 13 }}>{error}</div>}
          <div style={{ display: "flex", gap: 10 }}>
            <button
              className="sk-primary"
              data-sk-primary
              style={{ padding: "9px 20px" }}
              disabled={busy}
              onClick={() => void testProvider()}
            >
              {busy ? (
                <RefreshCw size={14} className="spin" style={{ verticalAlign: "-2px", marginInlineEnd: 6 }} />
              ) : (
                <Zap size={14} style={{ verticalAlign: "-2px", marginInlineEnd: 6 }} />
              )}
              {t("تست اتصال", "Run test", "Testi çalıştır")}
            </button>
          </div>
        </div>
      )}

      {step === "discover" && (
        <div style={{ display: "grid", gap: 16 }}>
          <strong style={{ fontSize: 15 }}>{t("کشف مدل‌ها", "Discover models", "Modelleri keşfet")}</strong>
          <p style={{ color: "var(--sk-text-dim)", fontSize: 13, margin: 0 }}>
            {t(
              "فهرست مدل‌های Provider دریافت می‌شود و یک مدل Chat پیشنهاد می‌شود.",
              "The provider's model list is fetched and a Chat model is auto-selected.",
              "Sağlayıcının model listesi alınır ve bir Chat modeli otomatik seçilir.",
            )}
          </p>
          {error && <div style={{ color: "var(--sk-error)", fontSize: 13 }}>{error}</div>}
          <button
            className="sk-primary"
            data-sk-primary
            style={{ padding: "9px 20px", width: "fit-content" }}
            disabled={busy}
            onClick={() => void discoverModels()}
          >
            {busy ? (
              <RefreshCw size={14} className="spin" style={{ verticalAlign: "-2px", marginInlineEnd: 6 }} />
            ) : null}
            {t("کشف مدل‌ها", "Discover models", "Keşfet")}
          </button>
        </div>
      )}

      {step === "done" && (
        <div style={{ display: "grid", gap: 16 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                width: 32,
                height: 32,
                borderRadius: "50%",
                background: "var(--sk-success)",
                color: "#fff",
              }}
            >
              <Check size={16} />
            </span>
            <strong style={{ fontSize: 15 }}>
              {t("Provider فعال شد", "Provider activated", "Sağlayıcı aktif")}
            </strong>
          </div>
          <div
            style={{
              background: "var(--sk-surface-2)",
              borderRadius: "var(--sk-radius-chip)",
              padding: "12px 14px",
              fontSize: 13,
              lineHeight: 1.9,
            }}
          >
            {discovered !== null && (
              <div>
                {t("مدل‌های کشف‌شده:", "Discovered models:", "Keşfedilen modeller:")}{" "}
                <strong>{discovered}</strong>
              </div>
            )}
            {autoChatModel && (
              <div>
                {t("مدل Chat پیشنهادی:", "Auto-selected Chat model:", "Otomatik seçilen Chat modeli:")}{" "}
                <code>{autoChatModel}</code>
              </div>
            )}
            {!autoChatModel && (
              <div style={{ color: "var(--sk-text-dim)" }}>
                {t(
                  "مدل Chat از قبل تنظیم شده بود یا پیدا نشد.",
                  "Chat model was already set or not found.",
                  "Chat modeli zaten ayarlanmıştı veya bulunamadı.",
                )}
              </div>
            )}
          </div>
          <button
            className="sk-primary"
            data-sk-primary
            style={{ padding: "9px 20px", width: "fit-content" }}
            onClick={() => onDone(providerId!, autoChatModel)}
          >
            {t("بستن", "Close", "Kapat")}
          </button>
        </div>
      )}
    </div>
  );
}
