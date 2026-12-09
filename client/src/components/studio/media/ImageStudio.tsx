import { useEffect, useState } from "react";
import { ImageIcon, RefreshCw, Sparkles } from "lucide-react";
import { authenticatedFetch } from "@/lib/api";

type MediaJob = {
  id: string;
  kind: string;
  status: string;
  prompt: string | null;
  estimated_credits: number;
  created_at: string;
  error: string | null;
};

export default function ImageStudio({ language = "fa" }: { language?: "fa" | "en" | "tr" }) {
  const [prompt, setPrompt] = useState("");
  const [jobs, setJobs] = useState<MediaJob[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const t = (fa: string, en: string, tr: string) => (language === "en" ? en : language === "tr" ? tr : fa);

  async function load() {
    const r = await authenticatedFetch("/api/media/jobs");
    if (r.ok) setJobs(((await r.json()) as { jobs: MediaJob[] }).jobs ?? []);
  }

  useEffect(() => {
    void load();
  }, []);

  async function submit() {
    if (!prompt.trim()) return;
    setBusy(true);
    setNotice(null);
    try {
      const r = await authenticatedFetch("/api/media/jobs", {
        method: "POST",
        body: JSON.stringify({
          kind: "image.generate",
          prompt: prompt.trim(),
          idempotencyKey: crypto.randomUUID(),
          variants: 1,
        }),
      });
      const p = (await r.json().catch(() => ({}))) as { error?: string; worker?: { connected: boolean } };

      if (r.status === 402) {
        setNotice(t("اعتبار کافی نیست.", "Insufficient credits.", "Yetersiz kredi."));
        return;
      }
      if (!r.ok) {
        setNotice(p.error ?? "JOB_CREATE_FAILED");
        return;
      }
      if (!p.worker?.connected) {
        setNotice(
          t(
            "Job در صف قرار گرفت و اعتبار رزرو شد؛ worker رسانه هنوز متصل نیست.",
            "Job queued and credits reserved; the media worker is not connected yet.",
            "İş kuyruğa alındı ve kredi ayrıldı; medya işçisi henüz bağlı değil.",
          ),
        );
      }
      setPrompt("");
      await load();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="sk-media-studio">
      <div className="sk-media-compose">
        <label>{t("توصیف تصویر", "Image prompt", "Görsel istemi")}</label>
        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder={t("چه تصویری می‌خواهید بسازید؟", "What image do you want?", "Hangi görseli istiyorsunuz?")}
          rows={3}
        />
        <button className="sk-primary" disabled={busy || !prompt.trim()} onClick={() => void submit()}>
          {busy ? <RefreshCw size={15} className="spin" /> : <Sparkles size={15} />}
          {t("ساخت تصویر", "Generate", "Oluştur")}
        </button>
        {notice && <div className="sk-billing-notice">{notice}</div>}
      </div>

      <div className="sk-media-grid">
        {jobs.map((j) => (
          <article className="sk-media-card" key={j.id}>
            <div className="sk-media-thumb">
              <ImageIcon size={22} />
            </div>
            <small className={`sk-media-status is-${j.status}`}>{j.status}</small>
            <p>{j.prompt}</p>
            {j.error && <span className="sk-media-error">{j.error}</span>}
          </article>
        ))}
      </div>
    </div>
  );
}
