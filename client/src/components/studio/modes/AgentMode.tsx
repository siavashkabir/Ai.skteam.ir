import { Code2, GitBranch } from "lucide-react";
import type { StudioModeProps } from "@/types/studio";

export default function AgentMode({ language }: StudioModeProps) {
  const t = (fa: string, en: string, tr: string) =>
    language === "en" ? en : language === "tr" ? tr : fa;
  return (
    <div className="sk-empty">
      <Code2 size={28} style={{ color: "var(--sk-brand-2)" }} />
      <strong style={{ color: "var(--sk-text)" }}>
        {t("عامل کدنویسی", "Coding agent", "Kod ajanı")}
      </strong>
      <span>
        {t(
          "برای اجرای عامل، اتصال GitHub/GitLab و Runner ایزوله لازم است. هر عملیات حساس (Push، migration) پیش از اجرا کارت تأیید می‌سازد.",
          "Agent needs GitHub/GitLab and an isolated runner. Every sensitive action shows an approval card before execution.",
          "Ajan GitHub/GitLab ve izole çalıştırıcı gerektirir. Her hassas işlem onay kartı gösterir."
        )}
      </span>
      <span className="sk-badge-pending">
        <GitBranch size={13} style={{ verticalAlign: "-2px" }} />
        {t("نیازمند اتصال", "setup required", "kurulum gerekli")}
      </span>
    </div>
  );
}
