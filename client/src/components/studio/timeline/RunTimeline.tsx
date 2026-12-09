import { Activity, RefreshCw, Wifi, WifiOff } from "lucide-react";
import { useRunStream } from "@/hooks/useRunStream";
import RunStatusCard from "./RunStatusCard";
import ToolCallCard from "./ToolCallCard";
import ApprovalCard from "./ApprovalCard";

export default function RunTimeline({
  runId,
  language = "fa",
}: {
  runId: string | null;
  language?: "fa" | "en" | "tr";
}) {
  const { snapshot, connectionStatus, error, reconnect } = useRunStream({ runId });

  const t = (fa: string, en: string, tr: string) => (language === "en" ? en : language === "tr" ? tr : fa);

  if (!runId) {
    return (
      <div className="sk-empty">
        <Activity size={24} />
        <strong>{t("هنوز اجرایی شروع نشده است", "No run started yet", "Henüz çalışma başlamadı")}</strong>
        <span>
          {t(
            "پس از شروع عامل، مراحل و فراخوانی ابزارها اینجا نمایش داده می‌شوند.",
            "Agent steps and tool calls appear here after a run starts.",
            "Ajan adımları ve araç çağrıları çalışma başladıktan sonra burada görünür.",
          )}
        </span>
      </div>
    );
  }

  if (!snapshot) {
    return (
      <div className="sk-empty">
        <RefreshCw size={20} className="spin" />
        <span>{t("در حال دریافت اجرای عامل…", "Loading agent run…", "Ajan çalışması yükleniyor…")}</span>
        {error && <small>{error}</small>}
      </div>
    );
  }

  const waitingTools = snapshot.tools.filter(
    (tool) => tool.requiresApproval && tool.approvalStatus === "pending",
  );

  return (
    <div className="sk-run-timeline">
      <div className="sk-stream-status">
        {connectionStatus === "connected" ? <Wifi size={13} /> : <WifiOff size={13} />}
        <span>
          {connectionStatus === "connected"
            ? t("به‌روزرسانی زنده", "Live updates", "Canlı güncellemeler")
            : t("در حال اتصال مجدد", "Reconnecting", "Yeniden bağlanıyor")}
        </span>
        {connectionStatus !== "connected" && (
          <button onClick={() => void reconnect()}>
            <RefreshCw size={12} />
          </button>
        )}
      </div>

      <RunStatusCard run={snapshot.run} language={language} />

      {waitingTools.map((tool) => (
        <ApprovalCard
          key={`approval-${tool.id}`}
          runId={snapshot.run.id}
          tool={tool}
          language={language}
          onResolved={() => void reconnect()}
        />
      ))}

      <div className="sk-tools-list">
        {snapshot.tools
          .sort((a, b) => a.sequence - b.sequence)
          .map((tool) => (
            <ToolCallCard key={tool.id} tool={tool} language={language} />
          ))}
      </div>
    </div>
  );
}
