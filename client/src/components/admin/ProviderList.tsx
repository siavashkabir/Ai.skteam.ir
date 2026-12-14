import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  Trash2,
  Zap,
} from "lucide-react";
import { authenticatedFetch } from "@/lib/api";

export type ProviderRow = {
  id: string;
  providerName: string;
  displayName: string | null;
  endpoint: string;
  apiType: string;
  defaultModel: string | null;
  enabled: boolean;
  healthStatus: string;
  lastError: string | null;
  lastTestedAt: string | null;
  keyConfigured: boolean;
  memberVisible: boolean;
};

type SortKey = "providerName" | "healthStatus" | "lastTestedAt";

function HealthBadge({ status }: { status: string }) {
  const map: Record<string, { color: string; label: string }> = {
    healthy: { color: "var(--sk-success)", label: "سالم" },
    error: { color: "var(--sk-error)", label: "خطا" },
    rate_limited: { color: "var(--sk-warn)", label: "Rate limited" },
    no_chat_model: { color: "var(--sk-warn)", label: "بدون مدل Chat" },
    unconfigured: { color: "var(--sk-text-dim)", label: "تنظیم‌نشده" },
    sync_failed: { color: "var(--sk-error)", label: "همگام‌سازی ناموفق" },
    unknown: { color: "var(--sk-text-dim)", label: "نامشخص" },
  };
  const item = map[status] ?? map.unknown;
  return (
    <span
      style={{
        fontSize: 11,
        padding: "3px 9px",
        borderRadius: "var(--sk-radius-pill)",
        background: `${item.color}22`,
        color: item.color,
        fontWeight: 600,
        whiteSpace: "nowrap",
      }}
    >
      {item.label}
    </span>
  );
}

interface Props {
  onAdd: () => void;
  language?: "fa" | "en" | "tr";
}

export default function ProviderList({ onAdd, language = "fa" }: Props) {
  const [providers, setProviders] = useState<ProviderRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>("providerName");
  const [sortAsc, setSortAsc] = useState(true);
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);

  const t = (fa: string, en: string, tr: string) =>
    language === "en" ? en : language === "tr" ? tr : fa;

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const res = await authenticatedFetch("/api/admin/providers");
      if (!res.ok) {
        setError("LOAD_FAILED");
        return;
      }
      const data = (await res.json()) as { providers: ProviderRow[] };
      setProviders(data.providers ?? []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function runAction(id: string, action: "test" | "discover" | "delete") {
    setBusy((prev) => ({ ...prev, [id]: true }));
    try {
      if (action === "delete") {
        await authenticatedFetch(`/api/admin/providers/${id}`, { method: "DELETE" });
      } else {
        await authenticatedFetch(`/api/admin/providers/${id}/${action}`, { method: "POST" });
      }
      await load();
    } finally {
      setBusy((prev) => ({ ...prev, [id]: false }));
    }
  }

  // "فقط مدیر" or "برای عضوها". The default is admin only.
  async function toggleMember(id: string, next: boolean) {
    setBusy((prev) => ({ ...prev, [id]: true }));
    try {
      await authenticatedFetch(`/api/admin/providers/${id}`, { method: "PATCH", body: JSON.stringify({ memberVisible: next }) });
      await load();
    } finally {
      setBusy((prev) => ({ ...prev, [id]: false }));
    }
  }

  function toggleSort(key: SortKey) {
    if (sortKey === key) setSortAsc((v) => !v);
    else {
      setSortKey(key);
      setSortAsc(true);
    }
  }

  const sorted = [...providers].sort((a, b) => {
    const va = String(a[sortKey] ?? "");
    const vb = String(b[sortKey] ?? "");
    return sortAsc ? va.localeCompare(vb) : vb.localeCompare(va);
  });

  const SortIcon = ({ k }: { k: SortKey }) =>
    sortKey === k ? sortAsc ? <ChevronUp size={12} /> : <ChevronDown size={12} /> : null;

  return (
    <div>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 16,
          gap: 10,
          flexWrap: "wrap",
        }}
      >
        <strong style={{ fontSize: 15 }}>
          {t("لیست Providerها", "Providers", "Sağlayıcılar")}{" "}
          <span style={{ fontSize: 12, color: "var(--sk-text-dim)", fontWeight: 400 }}>
            ({providers.length})
          </span>
        </strong>
        <div style={{ display: "flex", gap: 8 }}>
          <button
            onClick={() => void load()}
            disabled={loading}
            style={{
              background: "var(--sk-surface-2)",
              border: "1px solid var(--sk-border)",
              borderRadius: "var(--sk-radius-pill)",
              padding: "7px 14px",
              color: "var(--sk-text-dim)",
              cursor: "pointer",
              fontSize: 13,
              display: "flex",
              alignItems: "center",
              gap: 6,
            }}
          >
            <RefreshCw size={13} className={loading ? "spin" : ""} />
            {t("بارگذاری مجدد", "Refresh", "Yenile")}
          </button>
          <button
            className="sk-primary"
            data-sk-primary
            style={{ padding: "7px 16px", fontSize: 13 }}
            onClick={onAdd}
          >
            + {t("افزودن Provider", "Add provider", "Sağlayıcı ekle")}
          </button>
        </div>
      </div>

      {error && <div style={{ color: "var(--sk-error)", fontSize: 13, marginBottom: 12 }}>{error}</div>}

      {providers.some(p => p.memberVisible && !p.keyConfigured) && (
        <div className="provider-warning" role="alert">
          <AlertTriangle size={15} />
          <span>این درگاه روی «برای عضوها» است ولی کلید سالم ندارد: {providers.filter(p => p.memberVisible && !p.keyConfigured).map(p => p.displayName || p.providerName).join("، ")}</span>
        </div>
      )}

      {sorted.length === 0 && !loading && (
        <div className="sk-empty">
          <AlertTriangle size={22} style={{ color: "var(--sk-warn)" }} />
          <span>{t("هنوز Provider ثبت نشده است.", "No providers added yet.", "Henüz sağlayıcı eklenmedi.")}</span>
        </div>
      )}

      {sorted.length > 0 && (
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ color: "var(--sk-text-dim)" }}>
                {(
                  [
                    ["providerName", t("نام", "Name", "Ad")],
                    ["healthStatus", t("وضعیت", "Status", "Durum")],
                    ["lastTestedAt", t("آخرین تست", "Last tested", "Son test")],
                  ] as [SortKey, string][]
                ).map(([k, label]) => (
                  <th
                    key={k}
                    style={{
                      textAlign: "right",
                      padding: "6px 10px",
                      borderBottom: "1px solid var(--sk-border)",
                      fontWeight: 500,
                      cursor: "pointer",
                      userSelect: "none",
                      whiteSpace: "nowrap",
                    }}
                    onClick={() => toggleSort(k)}
                  >
                    {label} <SortIcon k={k} />
                  </th>
                ))}
                <th style={{ padding: "6px 10px", borderBottom: "1px solid var(--sk-border)" }} />
              </tr>
            </thead>
            <tbody>
              {sorted.map((p) => (
                <tr key={p.id} style={{ borderBottom: "1px solid var(--sk-border)" }}>
                  <td style={{ padding: "10px 10px" }}>
                    <div style={{ fontWeight: 600 }}>{p.displayName || p.providerName}</div>
                    <div style={{ fontSize: 11, color: "var(--sk-text-dim)", marginTop: 2 }}>
                      {p.apiType} ·{" "}
                      {p.defaultModel || t("بدون مدل پیش‌فرض", "no default model", "varsayılan model yok")}
                    </div>
                  </td>
                  <td style={{ padding: "10px 10px" }}>
                    <HealthBadge status={p.healthStatus} />
                    {p.lastError && (
                      <div
                        style={{
                          fontSize: 10,
                          color: "var(--sk-error)",
                          marginTop: 3,
                          maxWidth: 180,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                        title={p.lastError}
                      >
                        {p.lastError}
                      </div>
                    )}
                  </td>
                  <td style={{ padding: "10px 10px", color: "var(--sk-text-dim)", whiteSpace: "nowrap" }}>
                    {p.lastTestedAt
                      ? new Date(p.lastTestedAt).toLocaleString(language === "fa" ? "fa-IR" : "en-US", {
                          dateStyle: "short",
                          timeStyle: "short",
                        })
                      : "—"}
                  </td>
                  <td style={{ padding: "10px 10px" }}>
                    <div style={{ display: "flex", gap: 6, justifyContent: "flex-end", flexWrap: "wrap" }}>
                      <button
                        title={p.memberVisible ? t("برای عضوها", "Members", "Üyeler") : t("فقط مدیر", "Admin only", "Yalnız yönetici")}
                        disabled={busy[p.id]}
                        onClick={() => void toggleMember(p.id, !p.memberVisible)}
                        style={{
                          background: p.memberVisible ? "rgba(93,211,189,.16)" : "var(--sk-surface-2)",
                          border: `1px solid ${p.memberVisible ? "var(--sk-success)" : "var(--sk-border)"}`,
                          borderRadius: "var(--sk-radius-chip)",
                          padding: "5px 8px",
                          cursor: "pointer",
                          color: p.memberVisible ? "var(--sk-success)" : "var(--sk-text-dim)",
                          fontSize: 11,
                          whiteSpace: "nowrap",
                        }}
                      >
                        {p.memberVisible ? t("برای عضوها", "Members", "Üyeler") : t("فقط مدیر", "Admin only", "Yalnız yönetici")}
                      </button>
                      <button
                        title={t("تست", "Test", "Test")}
                        disabled={busy[p.id]}
                        onClick={() => void runAction(p.id, "test")}
                        style={{
                          background: "var(--sk-surface-2)",
                          border: "1px solid var(--sk-border)",
                          borderRadius: "var(--sk-radius-chip)",
                          padding: "5px 8px",
                          cursor: "pointer",
                          color: p.healthStatus === "healthy" ? "var(--sk-success)" : "var(--sk-text-dim)",
                          display: "flex",
                          alignItems: "center",
                        }}
                      >
                        {busy[p.id] ? <RefreshCw size={13} className="spin" /> : <Zap size={13} />}
                      </button>
                      <button
                        title={t("کشف مدل‌ها", "Discover", "Keşfet")}
                        disabled={busy[p.id]}
                        onClick={() => void runAction(p.id, "discover")}
                        style={{
                          background: "var(--sk-surface-2)",
                          border: "1px solid var(--sk-border)",
                          borderRadius: "var(--sk-radius-chip)",
                          padding: "5px 8px",
                          cursor: "pointer",
                          color: "var(--sk-text-dim)",
                          display: "flex",
                          alignItems: "center",
                        }}
                      >
                        <Check size={13} />
                      </button>
                      <button
                        title={t("حذف", "Delete", "Sil")}
                        disabled={busy[p.id]}
                        onClick={() => {
                          if (window.confirm(t("این Provider حذف شود؟", "Delete this provider?", "Bu sağlayıcı silinsin mi?"))) {
                            void runAction(p.id, "delete");
                          }
                        }}
                        style={{
                          background: "var(--sk-surface-2)",
                          border: "1px solid var(--sk-border)",
                          borderRadius: "var(--sk-radius-chip)",
                          padding: "5px 8px",
                          cursor: "pointer",
                          color: "var(--sk-error)",
                          display: "flex",
                          alignItems: "center",
                        }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
