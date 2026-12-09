import { useState } from "react";
import { Code2, GitBranch, Play, RefreshCw } from "lucide-react";
import { authenticatedFetch } from "@/lib/api";
import RunTimeline from "@/components/studio/timeline/RunTimeline";
import PatchList from "@/components/studio/agent/PatchList";
import type { StudioModeProps } from "@/types/studio";

export default function AgentMode({ language }: StudioModeProps) {
  const [instruction, setInstruction] = useState("");
  const [workspaceId, setWorkspaceId] = useState("");
  const [runId, setRunId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const t = (fa: string, en: string, tr: string) => (language === "en" ? en : language === "tr" ? tr : fa);

  async function createRun() {
    const text = instruction.trim();
    if (!text) return;
    setBusy(true);
    setError(null);
    try {
      const response = await authenticatedFetch("/api/runs", {
        method: "POST",
        body: JSON.stringify({
          workspaceId: workspaceId.trim() || null,
          title: text.slice(0, 100),
          instruction: text,
          mode: "coding",
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        run?: { id: string };
        error?: string;
      };
      if (!response.ok || !payload.run?.id) {
        setError(payload.error ?? "RUN_CREATE_FAILED");
        return;
      }
      setRunId(payload.run.id);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="sk-agent-layout">
      <section className="sk-agent-command">
        <div className="sk-agent-heading">
          <span>
            <Code2 size={20} />
          </span>
          <div>
            <strong>{t("عامل کدنویسی", "Coding agent", "Kod ajanı")}</strong>
            <p>
              {t(
                "درخواست را ثبت کنید. عملیات حساس فقط پس از تأیید شما اجرا می‌شود.",
                "Submit a task. Sensitive actions run only after your approval.",
                "Bir görev gönderin. Hassas işlemler yalnızca onayınızdan sonra çalışır.",
              )}
            </p>
          </div>
        </div>

        <label className="sk-agent-field">
          <span>
            <GitBranch size={13} />
            Workspace ID
          </span>
          <input
            value={workspaceId}
            onChange={(event) => setWorkspaceId(event.target.value)}
            placeholder={t("اختیاری؛ شناسه فضای کاری", "Optional workspace ID", "İsteğe bağlı çalışma alanı kimliği")}
          />
        </label>

        <label className="sk-agent-field">
          <span>{t("دستور عامل", "Agent instruction", "Ajan talimatı")}</span>
          <textarea
            rows={5}
            value={instruction}
            onChange={(event) => setInstruction(event.target.value)}
            placeholder={t(
              "مثلاً خطای TypeScript پروژه را بررسی و Patch پیشنهادی بساز…",
              "For example: inspect the TypeScript error and prepare a proposed patch…",
              "Örneğin TypeScript hatasını incele ve önerilen bir yama hazırla…",
            )}
          />
        </label>

        {error && <div className="sk-run-error">{error}</div>}

        <button className="sk-primary" disabled={busy || !instruction.trim()} onClick={() => void createRun()}>
          {busy ? <RefreshCw size={15} className="spin" /> : <Play size={15} />}
          {t("شروع اجرا", "Start run", "Çalışmayı başlat")}
        </button>
      </section>

      <RunTimeline runId={runId} language={language} />

      <PatchList runId={runId} language={language} />
    </div>
  );
}
