import { useEffect, useRef, useState } from "react";
import { Cpu, Loader2, Send, ShieldCheck } from "lucide-react";
import { createLocalEngine, detectLocalSupport, type LocalEngine, type LocalMessage } from "@/lib/localModel";

type Language = "fa" | "en" | "tr";

const strings: Record<Language, Record<string, string>> = {
  fa: {
    title: "مدل روی دستگاه",
    lead: "پاسخ‌ها در همین مرورگر و با WebGPU ساخته می‌شوند. بدون کلید، بدون اعتبار و بدون ارسال متن به سرور.",
    size: "دانلود اولیه حدود",
    start: "روشن کردن مدل محلی",
    stop: "خاموش کردن", open: "جزئیات", close: "بستن",
    placeholder: "یک پرسش کوتاه بنویسید…",
    send: "پرسش از مدل محلی",
    loading: "در حال آماده‌سازی",
    hidden: "این دستگاه پشتیبانی نمی‌شود:",
    noWebgpu: "مرورگر WebGPU ندارد. کروم جدید لازم است.",
    oldBrowser: "نسخهٔ کروم قدیمی است. کروم را به‌روز کن.",
    insecure: "این صفحه امن نیست؛ مدل محلی فقط روی HTTPS اجرا می‌شود.",
    unsupportedBrowser: "فقط کروم و اندروید جدید از مدل محلی پشتیبانی می‌کنند.",
    failed: "بارگذاری مدل محلی انجام نشد. اتصال اینترنت و حافظهٔ دستگاه را بررسی کن.",
  },
  en: {
    title: "Model on this device",
    lead: "Answers run in this browser with WebGPU. No key, no credits, and your text is not sent to the server.",
    size: "First download about",
    start: "Turn on the local model",
    stop: "Turn off", open: "Details", close: "Close",
    placeholder: "Ask a short question…",
    send: "Ask the local model",
    loading: "Preparing",
    hidden: "This device is not supported:",
    noWebgpu: "The browser has no WebGPU. A new Chrome is needed.",
    oldBrowser: "Chrome is too old. Update Chrome.",
    insecure: "This page is not secure; the local model needs HTTPS.",
    unsupportedBrowser: "Only recent Chrome and Android support the local model.",
    failed: "The local model did not load. Check the connection and device memory.",
  },
  tr: {
    title: "Cihazdaki model",
    lead: "Yanıtlar bu tarayıcıda WebGPU ile üretilir. Anahtar yok, kredi yok; metin sunucuya gitmez.",
    size: "İlk indirme yaklaşık",
    start: "Yerel modeli aç",
    stop: "Kapat", open: "Ayrıntılar", close: "Kapat",
    placeholder: "Kısa bir soru yazın…",
    send: "Yerel modele sor",
    loading: "Hazırlanıyor",
    hidden: "Bu cihaz desteklenmiyor:",
    noWebgpu: "Tarayıcıda WebGPU yok. Yeni Chrome gerekir.",
    oldBrowser: "Chrome çok eski. Chrome'u güncelleyin.",
    insecure: "Sayfa güvenli değil; yerel model HTTPS ister.",
    unsupportedBrowser: "Yerel modeli yalnızca yeni Chrome ve Android destekler.",
    failed: "Yerel model yüklenemedi. Bağlantıyı ve belleği kontrol edin.",
  },
};

const reasonText = (language: Language, reason: string): string => {
  if (reason === "no-webgpu") return strings[language].noWebgpu;
  if (reason === "old-browser") return strings[language].oldBrowser;
  if (reason === "insecure") return strings[language].insecure;
  return strings[language].unsupportedBrowser;
};

/**
 * The local model card. It is hidden completely on devices without WebGPU, so nobody downloads
 * a large model on a phone that cannot run it.
 */
export default function LocalModelPanel({ language }: { language: Language }) {
  const t = strings[language];
  const support = useRef(detectLocalSupport()).current;
  const [open, setOpen] = useState(false);
  const [engine, setEngine] = useState<LocalEngine | null>(null);
  const [progress, setProgress] = useState<{ percent: number; text: string } | null>(null);
  const [error, setError] = useState("");
  const [input, setInput] = useState("");
  const [turns, setTurns] = useState<Array<{ role: "user" | "assistant"; text: string }>>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => () => { setEngine(null); }, []);
  if (!support.supported) return null;

  const start = async () => {
    setError("");
    setProgress({ percent: 0, text: t.loading });
    try {
      setEngine(await createLocalEngine((percent, text) => setProgress({ percent, text })));
      setProgress(null);
    } catch {
      setProgress(null);
      setError(t.failed);
    }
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
    } catch {
      setError(t.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`local-model-card${open ? " is-open" : ""}`}>
      <div className="local-model-head">
        <strong><Cpu size={15} /> {t.title}</strong>
        <span className="local-model-size">{Math.round(support.downloadMb)} MB</span>
        <button type="button" className="local-model-toggle" aria-expanded={open}
          onClick={() => { if (engine) { setEngine(null); setOpen(false); return; } setOpen(value => !value); }}>
          {engine ? t.stop : open ? t.close : t.open}
        </button>
      </div>
      {open && (
        <div className="local-model-body">
          <p className="local-model-lead">{t.lead}</p>
          {!engine && !progress && (
            <div className="local-model-row">
              <p className="local-model-size">{t.size} {Math.round(support.downloadMb)} MB · {support.label}</p>
              <button type="button" className="local-model-start" onClick={() => void start()}>{t.start}</button>
            </div>
          )}
          {progress && (
            <div className="local-model-progress" role="status">
              <Loader2 size={14} className="spin" /> {progress.text} · {progress.percent}%
              <div className="local-model-bar"><span style={{ width: `${Math.min(progress.percent, 100)}%` }} /></div>
            </div>
          )}
          {error && <p className="local-model-error">{error}</p>}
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
