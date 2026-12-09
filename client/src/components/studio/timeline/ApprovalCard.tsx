import { useState } from "react";
import { Check, RefreshCw, ShieldAlert, X } from "lucide-react";
import { authenticatedFetch } from "@/lib/api";
import type { ToolCall } from "@/types/runEvents";

export default function ApprovalCard({
  runId,
  tool,
  language = "fa",
  onResolved,
}: {
  runId: string;
  tool: ToolCall;
  language?: "fa" | "en" | "tr";
  onResolved?: () => void;
}) {
  const [busy, setBusy] = useState<"approve" | "reject" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const t = (fa: string, en: string, tr: string) => (language === "en" ? en : language === "tr" ? tr : fa);

  async function resolve(decision: "approve" | "reject") {
    setBusy(decision);
    setError(null);
    try {
      const response = await authenticatedFetch(`/api/runs/${runId}/tools/${tool.id}/approval`, {
        method: "POST",
        body: JSON.stringify({ decision }),
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as { error?: string };
        setError(payload.error ?? "APPROVAL_FAILED");
        return;
      }
      onResolved?.();
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="sk-approval-card">
      <div className="sk-approval-icon">
        <ShieldAlert size={20} />
      </div>
      <div className="sk-approval-content">
        <strong>{t("تأیید عملیات حساس", "Approve sensitive action", "Hassas işlemi onayla")}</strong>
        <p>
          {t(
            `ابزار «${tool.toolName}» پیش از اجرا به تأیید شما نیاز دارد.`,
            `The “${tool.toolName}” tool requires your approval before execution.`,
            `“${tool.toolName}” aracı çalışmadan önce onayınızı gerektirir.`,
          )}
        </p>
        {tool.inputPreview && <code>{tool.inputPreview}</code>}
        {error && <span className="sk-approval-error">{error}</span>}
        <div className="sk-approval-actions">
          <button className="sk-primary" disabled={busy !== null} onClick={() => void resolve("approve")}>
            {busy === "approve" ? <RefreshCw size={14} className="spin" /> : <Check size={14} />}
            {t("تأیید و ادامه", "Approve & continue", "Onayla ve devam et")}
          </button>
          <button className="sk-secondary-danger" disabled={busy !== null} onClick={() => void resolve("reject")}>
            {busy === "reject" ? <RefreshCw size={14} className="spin" /> : <X size={14} />}
            {t("رد عملیات", "Reject", "Reddet")}
          </button>
        </div>
      </div>
    </section>
  );
}
