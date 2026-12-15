import { useEffect, useState } from "react";
import { Cpu, Loader2, Send, Trash2 } from "lucide-react";
import {
  createLocalEngine, detectLocalSupport, LOCAL_ERROR_FA, LOCAL_MODELS, LOCAL_MODEL_SOURCE_STORAGE,
  LOCAL_SELECTED_MODEL_KEY, safeSourceBase, selectedModelId, type LocalEngine, type LocalMessage,
} from "@/lib/localModel";
import { classifyLoadError, type LocalErrorCode } from "@/lib/localModels";
import { deleteModel, modelStatus } from "@/lib/modelStore";

type Language = "fa" | "en" | "tr";

const strings: Record<Language, Record<string, string>> = {
  fa: {
    title: "مدل روی دستگاه",
    lead: "پاسخ‌ها در همین مرورگر و با WebGPU ساخته می‌شوند. بدون کلید، بدون اعتبار و بدون ارسال متن به سرور.",
    start: "شروع", resume: "ادامهٔ دانلود", fresh: "از نو", delete: "حذف مدل", stop: "خاموش کردن", open: "جزئیات", close: "بستن",
    placeholder: "یک پرسش کوتاه بنویسید…", send: "پرسش از مدل محلی", loading: "در حال آماده‌سازی",
    hidden: "این دستگاه پشتیبانی نمی‌شود:", size: "حجم دانلود", memory: "حافظهٔ لازم",
    failed: "بارگذاری مدل محلی انجام نشد. دوباره امتحان کن.", installed: "نصب‌شده", incomplete: "ناقص",
    source: "منبع دانلود", sourceHint: "آدرس https که از داخل ایران در دسترس است.",
  },
  en: {
    title: "Model on this device", lead: "Answers run in this browser with WebGPU. No key, no credits.",
    start: "Start", resume: "Resume download", fresh: "Start over", delete: "Delete model", stop: "Turn off", open: "Details", close: "Close",
    placeholder: "Ask a short question…", send: "Ask the local model", loading: "Preparing",
    hidden: "This device is not supported:", size: "Download", memory: "Memory",
    failed: "The local model did not load. Try again.", installed: "Installed", incomplete: "Incomplete",
    source: "Download source", sourceHint: "An https address reachable in your country.",
  },
  tr: {
    title: "Cihazdaki model", lead: "Yanıtlar bu tarayıcıda WebGPU ile üretilir.", start: "Başlat",
    resume: "İndirmeyi sürdür", fresh: "Baştan", delete: "Modeli sil", stop: "Kapat", open: "Ayrıntılar", close: "Kapat",
    placeholder: "Kısa bir soru yazın…", send: "Yerel modele sor", loading: "Hazırlanıyor",
    hidden: "Bu cihaz desteklenmiyor:", size: "İndirme", memory: "Bellek",
    failed: "Yerel model yüklenemedi. Yeniden deneyin.", installed: "Kurulu", incomplete: "Eksik",
    source: "İndirme kaynağı", sourceHint: "Erişilebilir bir https adresi.",
  },
};

const reasonText = (language: Language, reason: string): string => {
  if (reason === "no-webgpu") return LOCAL_ERROR_FA["no-webgpu"];
  if (reason === "old-browser") return "نسخهٔ کروم قدیمی است. کروم را به‌روز کن.";
  if (reason === "insecure") return "این صفحه امن نیست؛ مدل محلی فقط روی HTTPS اجرا می‌شود.";
  return LOCAL_ERROR_FA.unsupported;
};

/** The local model card: model choice with size and memory, resumable download, clear errors. */
export default function LocalModelPanel({ language }: { language: Language }) {
  const t = strings[language];
  const support = detectLocalSupport();
  const [open, setOpen] = useState(false);
  const [modelId, setModelId] = useState(() => selectedModelId());
  const [installed, setInstalled] = useState<{ bytes: number; complete: boolean } | null>(null);
  const [engine, setEngine] = useState<LocalEngine | null>(null);
  const [progress, setProgress] = useState<{ percent: number; text: string } | null>(null);
  const [error, setError] = useState<LocalErrorCode | null>(null);
  const [source, setSource] = useState(() => (typeof localStorage === "undefined" ? "" : localStorage.getItem(LOCAL_MODEL_SOURCE_STORAGE) ?? ""));
  const [input, setInput] = useState("");
  const [turns, setTurns] = useState<Array<{ role: "user" | "assistant"; text: string }>>([]);
  const [busy, setBusy] = useState(false);
  const model = LOCAL_MODELS.find(item => item.id === modelId) ?? LOCAL_MODELS[0];

  const refresh = async () => {
    const status = await modelStatus(modelId).catch(() => null);
    setInstalled(status ? { bytes: status.bytes, complete: status.complete } : null);
  };
  useEffect(() => { void refresh(); }, [modelId]);

  if (!support.supported) return null;

  const start = async () => {
    setError(null);
    setBusy(true);
    setProgress({ percent: 0, text: t.loading });
    try {
      setEngine(await createLocalEngine(modelId, (percent, text) => setProgress({ percent, text })));
      setProgress(null);
      await refresh();
    } catch (caught) {
      setProgress(null);
      setError(classifyLoadError(caught instanceof Error ? caught.message : String(caught), navigator.onLine));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!window.confirm("مدل دانلودشده از این دستگاه حذف شود؟")) return;
    await deleteModel(modelId);
    setInstalled(null);
    setEngine(null);
    setError(null);
  };

  // "از نو": delete the stored chunks and start a clean download.
  const restart = async () => {
    await remove();
    await start();
  };

  const choose = (id: string) => {
    setModelId(id);
    localStorage.setItem(LOCAL_SELECTED_MODEL_KEY, id);
    setEngine(null);
    setError(null);
  };

  const saveSource = (value: string) => {
    setSource(value);
    localStorage.setItem(LOCAL_MODEL_SOURCE_STORAGE, safeSourceBase(value));
  };

  const ask = async () => {
    const question = input.trim();
    if (!question || !engine || busy) return;
    setInput("");
    setBusy(true);
    setTurns(current => [...current, { role: "user", text: question }]);
    try {
      const messages: LocalMessage[] = [
        { role: "system", content: "You are a helpful assistant. Answer in the language of the user." },
        ...turns.slice(-6).map(turn => ({ role: turn.role, content: turn.text })),
        { role: "user", content: question },
      ];
      let answer = "";
      await engine.ask(messages, piece => {
        answer += piece;
        setTurns(current => {
          const last = current[current.length - 1];
          if (last?.role === "assistant") return [...current.slice(0, -1), { role: "assistant", text: answer }];
          return [...current, { role: "assistant", text: answer }];
        });
      });
    } catch (caught) {
      setError(classifyLoadError(caught instanceof Error ? caught.message : String(caught), navigator.onLine));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`local-model-card${open ? " is-open" : ""}`}>
      <div className="local-model-head">
        <strong><Cpu size={15} /> {t.title}</strong>
        <span className="local-model-size">{model.downloadMb.toLocaleString("fa-IR")} MB</span>
        <button type="button" className="local-model-toggle" aria-expanded={open}
          onClick={() => { if (engine) { setEngine(null); setOpen(false); return; } setOpen(value => !value); }}>
          {engine ? t.stop : open ? t.close : t.open}
        </button>
      </div>
      {open && (
        <div className="local-model-body">
          <p className="local-model-lead">{t.lead}</p>
          <label className="local-model-field">
            <span>مدل</span>
            <select value={modelId} onChange={event => choose(event.target.value)} disabled={busy || Boolean(engine)}>
              {LOCAL_MODELS.map(item => (
                <option key={item.id} value={item.id}>
                  {item.label} · {item.downloadMb.toLocaleString("fa-IR")} MB · {item.ramGb.toLocaleString("fa-IR")} GB RAM
                </option>
              ))}
            </select>
          </label>
          <p className="local-model-size">{t.size}: {model.downloadMb.toLocaleString("fa-IR")} MB · {t.memory}: {model.ramGb.toLocaleString("fa-IR")} GB
            {installed?.complete ? ` · ${t.installed}` : installed && installed.bytes > 0 ? ` · ${t.incomplete}` : ""}
          </p>
          <label className="local-model-field">
            <span>{t.source}</span>
            <input value={source} dir="ltr" placeholder="https://huggingface.co" onChange={event => saveSource(event.target.value)} />
          </label>
          <p className="local-model-size">{t.sourceHint}</p>
          {!engine && !progress && (
            <div className="local-model-row">
              <button type="button" className="local-model-start" onClick={() => void start()} disabled={busy}>
                {installed && installed.bytes > 0 && !installed.complete ? t.resume : t.start}
              </button>
              {(installed?.bytes ?? 0) > 0 && !installed?.complete && (
                <button type="button" className="local-model-delete" onClick={() => void restart()}>{t.fresh}</button>
              )}
              {(installed?.bytes ?? 0) > 0 && (
                <button type="button" className="local-model-delete" onClick={() => void remove()}><Trash2 size={13} /> {t.delete}</button>
              )}
            </div>
          )}
          {progress && (
            <div className="local-model-progress" role="status">
              <Loader2 size={14} className="spin" /> {progress.text} · {progress.percent}%
              <div className="local-model-bar"><span style={{ width: `${Math.min(progress.percent, 100)}%` }} /></div>
            </div>
          )}
          {error && <p className="local-model-error">{LOCAL_ERROR_FA[error]}</p>}
          {engine && (
            <div className="local-model-chat">
              {turns.map((turn, index) => <div key={index} className={`local-turn ${turn.role}`} dir="auto">{turn.text}</div>)}
              <div className="local-model-composer">
                <input value={input} onChange={event => setInput(event.target.value)} placeholder={t.placeholder} aria-label={t.placeholder} onKeyDown={event => { if (event.key === "Enter") void ask(); }} />
                <button type="button" disabled={busy || !input.trim()} onClick={() => void ask()} aria-label={t.send}><Send size={15} /></button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export { reasonText };
