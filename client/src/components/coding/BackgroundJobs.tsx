import { useCallback, useEffect, useRef, useState } from "react";
import { Activity, Ban, Loader2, Play, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { authenticatedFetch } from "@/lib/api";
import { playChime, showLocalNotice } from "@/lib/notify";

type Job = {
  id: string;
  status: string;
  summary: string | null;
  visible_steps: string[] | null;
  created_at: string;
  finished_at: string | null;
};

const STORE_KEY = "sk-server-jobs";
const TERMINAL = new Set(["completed", "failed", "cancelled"]);

/** The job ids of this browser, so a closed and reopened page still finds its work. */
function savedIds(): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORE_KEY) ?? "[]") as unknown;
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string").slice(0, 20) : [];
  } catch { return []; }
}

function remember(id: string): void {
  localStorage.setItem(STORE_KEY, JSON.stringify([id, ...savedIds().filter(item => item !== id)].slice(0, 20)));
}

/**
 * A coding request that keeps running on the server. Closing the page is allowed: the job row keeps
 * its status and the full log, and the panel shows the result when the member comes back.
 */
export default function BackgroundJobs({ workspaceId, branch }: { workspaceId?: string; branch?: string }) {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const knownStatus = useRef<Record<string, string>>({});

  const load = useCallback(async () => {
    const ids = savedIds();
    if (ids.length === 0) return;
    const rows = await Promise.all(ids.map(async id => {
      const response = await authenticatedFetch(`/api/v1/jobs/${id}`);
      return response.ok ? ((await response.json()) as { job: Job }).job : null;
    }));
    const list = rows.filter((row): row is Job => Boolean(row));
    // A status that just changed to a final one is worth a sound and a small message.
    for (const job of list) {
      const before = knownStatus.current[job.id];
      if (before && !TERMINAL.has(before) && TERMINAL.has(job.status)) {
        const ok = job.status === "completed";
        playChime();
        toast(ok ? "کار پس‌زمینه تمام شد." : "کار پس‌زمینه خطا داد.");
        showLocalNotice(ok ? "کار تمام شد" : "کار خطا داد", ok ? "پاسخ آماده است." : "اجرا کامل نشد.");
      }
      knownStatus.current[job.id] = job.status;
    }
    setJobs(list);
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const active = jobs.some(job => !TERMINAL.has(job.status));
    if (!active) return;
    const timer = window.setInterval(() => { void load(); }, 3000);
    return () => window.clearInterval(timer);
  }, [jobs, load]);

  const start = async () => {
    const text = prompt.trim();
    if (!text || busy) return;
    setBusy(true);
    setError("");
    const response = await authenticatedFetch("/api/v1/jobs/run", {
      method: "POST",
      body: JSON.stringify({ prompt: `در مخزن ${branch || "کاری"} این کار را انجام بده: ${text}`, category: "coding", workspaceId: workspaceId || undefined }),
    });
    const payload = await response.json().catch(() => ({})) as { job?: Job; error?: string };
    if (!response.ok || !payload.job) {
      setError(payload.error === "AI_NOT_CONFIGURED" ? "اتصال مدل آماده نیست؛ کار شروع نشد." : "کار شروع نشد. دوباره تلاش کن.");
      setBusy(false);
      return;
    }
    remember(payload.job.id);
    knownStatus.current[payload.job.id] = payload.job.status;
    setPrompt("");
    setJobs(current => [payload.job!, ...current]);
    setBusy(false);
  };

  const stop = async (id: string) => {
    await authenticatedFetch(`/api/v1/jobs/${id}/cancel`, { method: "POST" });
    await load();
  };

  const forget = (id: string) => {
    localStorage.setItem(STORE_KEY, JSON.stringify(savedIds().filter(item => item !== id)));
    setJobs(current => current.filter(job => job.id !== id));
  };

  return (
    <section className="glass-card background-jobs" aria-label="اجرای پس‌زمینه">
      <h2><Activity size={16} /> اجرای پس‌زمینه</h2>
      <p>این کار در سرور اجرا می‌شود. بستن صفحه آن را قطع نمی‌کند؛ بعد از برگشتن، همین نتیجه و لاگ کامل را می‌بینی.</p>
      <div className="coding-row">
        <input className="terminal-input" value={prompt} onChange={event => setPrompt(event.target.value)} placeholder="مثلاً: تست‌ها را اجرا کن و خطاها را خلاصه کن" disabled={busy} />
        <button className="sk-glass-btn" onClick={() => void start()} disabled={busy || !prompt.trim()}>
          {busy ? <Loader2 size={14} className="spin" /> : <Play size={14} />} شروع
        </button>
      </div>
      {error && <p className="settings-message is-error" role="alert">{error}</p>}
      <div className="background-job-list">
        {jobs.map(job => (
          <div className={`background-job is-${job.status}`} key={job.id}>
            <div className="background-job-head">
              <strong>{job.status === "running" ? "در حال اجرا" : job.status === "completed" ? "تمام شد" : job.status === "failed" ? "خطا داد" : "لغو شد"}</strong>
              <small dir="auto">{job.summary}</small>
              {!TERMINAL.has(job.status) && <button className="skc-icon" aria-label="توقف" onClick={() => void stop(job.id)}><Ban size={13} /></button>}
              {TERMINAL.has(job.status) && <button className="skc-icon" aria-label="حذف از فهرست" onClick={() => forget(job.id)}><Trash2 size={13} /></button>}
            </div>
            <pre className="background-job-log" dir="auto">{(job.visible_steps ?? []).join("\n") || "در انتظار لاگ…"}</pre>
          </div>
        ))}
        {jobs.length === 0 && <p className="pane-hint">کاری در پس‌زمینه نیست.</p>}
      </div>
    </section>
  );
}
