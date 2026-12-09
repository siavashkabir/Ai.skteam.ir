import {
  AlertTriangle,
  CheckCircle2,
  Clock3,
  LoaderCircle,
  ShieldAlert,
  TerminalSquare,
  XCircle,
} from "lucide-react";
import type { ToolCall } from "@/types/runEvents";

const STATUS_ICON = {
  pending: Clock3,
  running: LoaderCircle,
  waiting_approval: ShieldAlert,
  completed: CheckCircle2,
  failed: AlertTriangle,
  cancelled: XCircle,
};

export default function ToolCallCard({
  tool,
  language = "fa",
}: {
  tool: ToolCall;
  language?: "fa" | "en" | "tr";
}) {
  const Icon = STATUS_ICON[tool.status];
  const statusLabel =
    tool.status === "waiting_approval"
      ? language === "en"
        ? "Approval required"
        : language === "tr"
          ? "Onay gerekli"
          : "نیازمند تأیید"
      : tool.status === "completed"
        ? language === "en"
          ? "Completed"
          : language === "tr"
            ? "Tamamlandı"
            : "انجام شد"
        : tool.status === "failed"
          ? language === "en"
            ? "Failed"
            : language === "tr"
              ? "Başarısız"
              : "ناموفق"
          : tool.status === "running"
            ? language === "en"
              ? "Running"
              : language === "tr"
                ? "Çalışıyor"
                : "در حال اجرا"
            : language === "en"
              ? "Pending"
              : language === "tr"
                ? "Bekliyor"
                : "در انتظار";

  return (
    <article className={`sk-tool-card status-${tool.status}`}>
      <div className="sk-tool-card-head">
        <span className="sk-tool-symbol">
          <TerminalSquare size={16} />
        </span>
        <div>
          <strong>{tool.toolName}</strong>
          <small>
            <Icon size={12} className={tool.status === "running" ? "spin" : ""} />
            {statusLabel}
          </small>
        </div>
      </div>
      {tool.inputPreview && (
        <div className="sk-tool-preview">
          <span>{language === "en" ? "Input" : language === "tr" ? "Girdi" : "ورودی"}</span>
          <code>{tool.inputPreview}</code>
        </div>
      )}
      {tool.outputPreview && (
        <div className="sk-tool-preview">
          <span>{language === "en" ? "Output" : language === "tr" ? "Çıktı" : "خروجی"}</span>
          <code>{tool.outputPreview}</code>
        </div>
      )}
      {tool.error && (
        <div className="sk-run-error">
          <AlertTriangle size={13} />
          <span>{tool.error}</span>
        </div>
      )}
    </article>
  );
}
