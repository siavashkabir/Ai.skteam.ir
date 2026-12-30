import { useEffect, useRef, useState } from "react";
import { Bot, Play, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { authenticatedFetch } from "@/lib/api";

type Step = { key: string; title: string; detail: string; status: "done" | "failed" | "waiting"; at: string };
type DiffLine = { sign: "-" | "+" | " "; text: string };
type Run = {
  id: string;
  status: string;
  reason: string | null;
  steps: Step[];
  edits: Array<{ path: string; diff: DiffLine[] }>;
  pr_url: string | null;
  detailFa?: string | null;
};

/** The agent shows its steps and its diff; it commits only after a green test run. */
export default function AgentRun({ workspaceId, branch }: { workspaceId: string; branch: string }) {
  const [request, setRequest] = useState("");
  const [run, setRun] = useState<Run | null>(null);
  const [message, setMessage] = useState("");
  const poll = useRef<number | null>(null);

  const start = async () => {
    const response = await authenticatedFetch("/api/coding/agent", {
      method: "POST",
      body: JSON.stringify({ workspaceId, request, branch }),
    });
    if (!response.ok) {
      const payload = await response.json().catch(() => ({})) as { detail?: string; error?: string };
      setMessage(payload.detail ?? payload.error ?? "عامل شروع نشد.");
      return;
    }
    const { run: created } = await response.json() as { run: { id: string } };
    setRun({ id: created.id, status: "running", reason: null, steps: [], edits: [], pr_url: null });
    setMessage("عامل کار می‌کند…");
  };

  useEffect(() => {
    if (!run || run.status !== "running") return;
    poll.current = window.setInterval(async () => {
      const response = await authenticatedFetch(`/api/coding/agent/${run.id}`);
      if (!response.ok) return;
      const fresh = (await response.json() as { run: Run }).run;
      setRun(fresh);
      if (fresh.status !== "running" && poll.current) {
        window.clearInterval(poll.current);
        poll.current = null;
        setMessage(fresh.detailFa ?? (fresh.status === "green" ? "تست سبز شد؛ کامیت و PR انجام شد." : "عامل متوقف شد."));
      }
    }, 3000);
    return () => { if (poll.current) window.clearInterval(poll.current); };
  }, [run]);

  return (
    <div className="agent-run">
      <h3><Bot size={16} /> عامل کدنویسی</h3>
      <p className="muted">درخواست را بنویس. عامل حداکثر ۱۰ فایل و ۲۰۰ کیلوبایت می‌خواند و حداکثر ۱۰ فایل را تغییر می‌دهد، diff را نشان می‌دهد، تغییرها را روی شاخهٔ کاری می‌نویسد و فقط با تست سبز PR می‌سازد. اگر تستی در مخزن نباشد، پیام روشن فارسی می‌دهد. روی main کار نمی‌کند.</p>
      <div className="coding-row">
        <input className="terminal-input" value={request} placeholder="مثلاً: در صفحهٔ ورود پیام خطای فارسی را روشن‌تر کن" onChange={event => setRequest(event.target.value)} />
        <Button size="sm" disabled={!request.trim() || !workspaceId || run?.status === "running"} onClick={() => void start()}><Play size={14} /> شروع</Button>
      </div>

      {run && (
        <>
          <ol className="agent-steps">
            {run.steps.map((step, index) => (
              <li key={`${step.key}-${index}`} className={step.status}>
                <span className="agent-step-title">{step.title}</span>
                <span className="agent-step-detail">{step.detail}</span>
                <time>{new Date(step.at).toLocaleTimeString("fa-IR")}</time>
              </li>
            ))}
            {run.status === "running" && <li className="waiting"><span className="agent-step-title">در حال کار…</span><span className="agent-step-detail">مرحلهٔ بعد به‌زودی</span></li>}
          </ol>
          {run.edits.length > 0 && (
            <div className="agent-diffs">
              {run.edits.map(edit => (
                <div key={edit.path} className="agent-diff">
                  <strong>{edit.path}</strong>
                  <pre dir="ltr">
                    {edit.diff.map((line, index) => (
                      <span key={index} className={line.sign === "+" ? "diff-add" : line.sign === "-" ? "diff-del" : "diff-same"}>{line.sign}{line.text}{"\n"}</span>
                    ))}
                  </pre>
                </div>
              ))}
            </div>
          )}
          {run.pr_url && <p className="muted">PR: <a href={run.pr_url} target="_blank" rel="noreferrer">{run.pr_url}</a></p>}
          {run.status !== "running" && <p className="muted"><Square size={12} /> پایان: {run.status}{run.reason ? ` · ${run.reason}` : ""}</p>}
        </>
      )}
      {message && <p className="settings-message">{message}</p>}
    </div>
  );
}
