import { AlertTriangle, CheckCircle2, Clock3, LoaderCircle, ShieldAlert, XCircle } from "lucide-react";
import type { AgentRun } from "@/types/runEvents";

const STATUS = {
  queued: { icon: Clock3, color: "var(--sk-warn)", fa: "در صف", en: "Queued", tr: "Sırada" },
  running: { icon: LoaderCircle, color: "var(--sk-brand-2)", fa: "در حال اجرا", en: "Running", tr: "Çalışıyor" },
  waiting_approval: {
    icon: ShieldAlert,
    color: "var(--sk-warn)",
    fa: "نیازمند تأیید",
    en: "Waiting for approval",
    tr: "Onay bekleniyor",
  },
  completed: { icon: CheckCircle2, color: "var(--sk-success)", fa: "انجام شد", en: "Completed", tr: "Tamamlandı" },
  failed: { icon: AlertTriangle, color: "var(--sk-error)", fa: "ناموفق", en: "Failed", tr: "Başarısız" },
  cancelled: { icon: XCircle, color: "var(--sk-text-dim)", fa: "لغو شد", en: "Cancelled", tr: "İptal edildi" },
} as const;

export default function RunStatusCard({
  run,
  language = "fa",
}: {
  run: AgentRun;
  language?: "fa" | "en" | "tr";
}) {
  const item = STATUS[run.status];
  const Icon = item.icon;
  const label = language === "en" ? item.en : language === "tr" ? item.tr : item.fa;

  return (
    <section className="sk-run-card">
      <div className="sk-run-card-head">
        <span
          className={`sk-run-icon ${run.status === "running" ? "is-spinning" : ""}`}
          style={{ color: item.color }}
        >
          <Icon size={18} />
        </span>
        <div className="sk-run-card-title">
          <strong>{run.title || label}</strong>
          <span style={{ color: item.color }}>{label}</span>
        </div>
        <strong className="sk-run-percent">{Math.round(run.progress)}%</strong>
      </div>
      <div className="sk-run-progress" aria-label={`${run.progress}%`}>
        <span style={{ width: `${Math.max(0, Math.min(100, run.progress))}%` }} />
      </div>
      {run.error && (
        <div className="sk-run-error">
          <AlertTriangle size={14} />
          <span>{run.error}</span>
        </div>
      )}
    </section>
  );
}
