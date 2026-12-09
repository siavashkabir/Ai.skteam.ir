import { useState } from "react";
import { Check, FileDiff, RefreshCw, X } from "lucide-react";
import { authenticatedFetch } from "@/lib/api";
import DiffViewer from "./DiffViewer";

export type AgentPatch = {
  id: string;
  run_id: string;
  title: string;
  status: "proposed" | "approved" | "rejected" | "applied" | "failed";
  summary: string | null;
  diff_text: string;
  file_count: number;
  additions: number;
  deletions: number;
  error: string | null;
};

export default function PatchCard({
  patch,
  language = "fa",
  onChanged,
}: {
  patch: AgentPatch;
  language?: "fa" | "en" | "tr";
  onChanged?: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const t = (fa: string, en: string, tr: string) => (language === "en" ? en : language === "tr" ? tr : fa);

  async function decide(decision: "approve" | "reject") {
    setBusy(true);
    setError(null);
    try {
      const response = await authenticatedFetch(`/api/runs/${patch.run_id}/patches/${patch.id}/decision`, {
        method: "POST",
        body: JSON.stringify({ decision }),
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setError(payload.error ?? "PATCH_DECISION_FAILED");
        return;
      }
      onChanged?.();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="sk-patch-card">
      <div className="sk-patch-head">
        <span className="sk-patch-icon">
          <FileDiff size={18} />
        </span>
        <div>
          <strong>{patch.title}</strong>
          <small>
            {patch.file_count} {t("فایل", "files", "dosya")}
            {" · "}
            <b className="sk-diff-add">+{patch.additions}</b>
            {" · "}
            <b className="sk-diff-delete">-{patch.deletions}</b>
          </small>
        </div>
        <span className={`sk-patch-status is-${patch.status}`}>{patch.status}</span>
      </div>

      {patch.summary && <p>{patch.summary}</p>}

      <button className="sk-patch-toggle" onClick={() => setExpanded((value) => !value)}>
        {expanded ? t("بستن Diff", "Hide diff", "Diff'i gizle") : t("مشاهده Diff", "View diff", "Diff'i göster")}
      </button>

      {expanded && <DiffViewer diff={patch.diff_text} />}

      {error && <div className="sk-run-error">{error}</div>}

      {patch.status === "proposed" && (
        <div className="sk-approval-actions">
          <button className="sk-primary" disabled={busy} onClick={() => void decide("approve")}>
            {busy ? <RefreshCw size={14} className="spin" /> : <Check size={14} />}
            {t("تأیید Patch", "Approve patch", "Yamayı onayla")}
          </button>
          <button className="sk-secondary-danger" disabled={busy} onClick={() => void decide("reject")}>
            <X size={14} />
            {t("رد Patch", "Reject patch", "Yamayı reddet")}
          </button>
        </div>
      )}
    </section>
  );
}
