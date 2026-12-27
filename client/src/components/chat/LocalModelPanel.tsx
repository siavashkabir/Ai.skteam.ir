import { useCallback, useEffect, useRef, useState } from "react";
import { Cpu, Loader2, Send, Trash2 } from "lucide-react";
import {
  activeLocalModelJson, allLocalModels, askLocalModel, compatibleFallbackId, createLocalEngine, detectLocalSupport, isImageTaskRequest,
  LOCAL_ACTIVE_KEY, LOCAL_CONTEXT_KEY, LOCAL_CONTEXT_SIZES, LOCAL_ERROR_FA, LOCAL_MODEL_SOURCE_STORAGE, LOCAL_SELECTED_MODEL_KEY,
  parseActiveLocalModel, safeContextSize, safeSourceBase, selectedContextSize, selectedModelId, type LocalEngine,
} from "@/lib/localModel";
import { classifyLoadError, DEFAULT_MODEL_SOURCE, LOCAL_ERROR_FA as LOCAL_ERROR_TEXT, type LocalErrorCode } from "@/lib/localModels";
import { deleteModel, firstResumableModel, isResumableStatus, modelStatus } from "@/lib/modelStore";
import { authenticatedFetch } from "@/lib/api";
import { onAppResume } from "@/lib/resume";
import { userTimeZone } from "@/lib/messageTime";
import { useTypewriter } from "@/lib/useTypewriter";
import { useSessionState } from "@/lib/persistentState";
import GithubModelSearch from "./GithubModelSearch";

type Language = "fa" | "en" | "tr";

const strings: Record<Language, Record<string, string>> = {
  fa: {
    title: "مدل روی دستگاه (فقط گفت‌وگوی متنی)",
    lead: "پاسخ‌ها در همین مرورگر و با WebGPU ساخته می‌شوند. بدون کلید، بدون اعتبار و بدون ارسال متن به سرور. این مدل کوچک ابزار ساخت عکس، ویدیو، موسیقی یا کدنویسی ندارد؛ برای آن‌ها از چت اصلی و بخش‌های پنل استفاده کن.",
    textOnly: "این مدل کوچک فقط متن می‌نویسد. ساخت عکس، ویدیو، موسیقی و کدنویسی در چت اصلی و بخش‌های پنل انجام می‌شود.",
    start: "شروع", resume: "ادامهٔ دانلود", fresh: "از نو", delete: "حذف مدل", stop: "خاموش کردن", open: "جزئیات", close: "بستن", ready: "آماده",
    placeholder: "یک پرسش کوتاه بنویسید…", send: "پرسش از مدل محلی", loading: "در حال آماده‌سازی",
    hidden: "این دستگاه پشتیبانی نمی‌شود:", size: "حجم دانلود", memory: "حافظهٔ لازم",
    failed: "بارگذاری مدل محلی انجام نشد. دوباره امتحان کن.", installed: "نصب‌شده", incomplete: "ناقص",
    source: "منبع دانلود", sourceHint: "پیش‌فرض پروکسی عمومی خود پنل است که از داخل ایران در دسترس است. آدرس https دلخواه هم می‌پذیرد.",
    useServer: "ادامه با مدل سرور", fallbackNote: "اگر مدل محلی بارگذاری نشد، پرسش‌ها را با مدل سرور ادامه بده؛ نیازی به تلاش دوباره نیست.",
    fallbackNotice: "مدل محلی خاموش شد. پرسش‌ها را با مدل سرور ادامه بده.",
    context: "اندازهٔ کانتکست", contextHint: "کانتکست کمتر حافظهٔ GPU کمتری می‌خواهد و ممکن است روی درایور گوشی پایدارتر باشد.",
    tryCompat: "امتحان نسخهٔ سازگار", autoFallback: "مدل سازگار روی این دستگاه فعال شد:",
    thinking: "در حال نوشتن پاسخ…", retrying: "پاسخ انگلیسی بود؛ یک بار دیگر به فارسی درخواست می‌شود…",
    languageFailed: "مدل محلی نتوانست به فارسی پاسخ دهد. یک بار دیگر بپرس، یا از مدل سرور استفاده کن.",
    imageTaskNote: "این مدل روی دستگاه فقط برای گفت‌وگوی متنی است؛ عکس را نمی‌بیند و ویرایش نمی‌کند. برای ساخت یا ویرایش عکس، بخش «رسانه ← ساخت عکس» یا استودیو ← عکس را باز کن و عکس‌ها را همان‌جا آپلود کن. اگر برایت بهتر است، از مدل سرور استفاده کن.",
    timeoutNote: "پاسخ مدل محلی در زمان مقرر تمام نشد و متوقف شد. یک بار دیگر بپرس یا از مدل سرور استفاده کن.",
  },
  en: {
    title: "Model on this device (text chat only)",
    lead: "Answers run in this browser with WebGPU. No key, no credits. This small model has no image, video, music or coding tools; use the main chat and panel sections for those.",
    textOnly: "This small model only writes text. Image, video, music and coding run in the main chat and panel sections.",
    start: "Start", resume: "Resume download", fresh: "Start over", delete: "Delete model", stop: "Turn off", open: "Details", close: "Close", ready: "Ready",
    placeholder: "Ask a short question…", send: "Ask the local model", loading: "Preparing",
    hidden: "This device is not supported:", size: "Download", memory: "Memory",
    failed: "The local model did not load. Try again.", installed: "Installed", incomplete: "Incomplete",
    source: "Download source", sourceHint: "The default is the panel's public proxy, reachable from Iran; any https address also works.",
    useServer: "Continue with the server model", fallbackNote: "If the local model does not load, keep chatting with the server model.",
    fallbackNotice: "The local model is off. Keep chatting with the server model.",
    context: "Context size", contextHint: "A smaller context needs less GPU memory and can be more stable on a phone driver.",
    tryCompat: "Try the compatible version", autoFallback: "A compatible model is now active on this device:",
    thinking: "Writing the answer…", retrying: "The answer was not in English; asking once more…",
    languageFailed: "The local model could not answer in English. Ask again, or use the server model.",
    imageTaskNote: "This on-device model only chats in text; it cannot see or edit pictures. To create or edit an image, open Media → Image or Studio → Image and upload the pictures there. You can also use the server model.",
    timeoutNote: "The local model did not finish in time and was stopped. Ask again or use the server model.",
  },
  tr: {
    title: "Cihazdaki model (yalnızca metin sohbeti)", lead: "Yanıtlar bu tarayıcıda WebGPU ile üretilir. Bu küçük modelin görsel, video, müzik veya kodlama aracı yoktur; bunlar için ana sohbeti ve panel bölümlerini kullan.",
    textOnly: "Bu küçük model yalnızca metin yazar. Görsel, video, müzik ve kodlama ana sohbette ve panel bölümlerinde yapılır.", start: "Başlat",
    resume: "İndirmeyi sürdür", fresh: "Baştan", delete: "Modeli sil", stop: "Kapat", open: "Ayrıntılar", close: "Kapat", ready: "Hazır",
    placeholder: "Kısa bir soru yazın…", send: "Yerel modele sor", loading: "Hazırlanıyor",
    hidden: "Bu cihaz desteklenmiyor:", size: "İndirme", memory: "Bellek",
    failed: "Yerel model yüklenemedi. Yeniden deneyin.", installed: "Kurulu", incomplete: "Eksik",
    source: "İndirme kaynağı", sourceHint: "Varsayılan, panelin İran'dan erişilebilen genel proxy'sidir; herhangi bir https adresi de olur.",
    useServer: "Sunucu modeliyle devam et", fallbackNote: "Yerel model yüklenmezse sunucu modeliyle sohbete devam edin.",
    fallbackNotice: "Yerel model kapatıldı. Sunucu modeliyle sohbete devam edin.",
    context: "Bağlam boyutu", contextHint: "Daha küçük bağlam daha az GPU belleği ister ve telefon sürücüsünde daha kararlı olabilir.",
    tryCompat: "Uyumlu sürümü dene", autoFallback: "Uyumlu model bu cihazda etkinleştirildi:",
    thinking: "Yanıt yazılıyor…", retrying: "Yanıt Türkçe değildi; bir kez daha soruluyor…",
    languageFailed: "Yerel model Türkçe yanıt veremedi. Yeniden sorun veya sunucu modelini kullanın.",
    imageTaskNote: "Bu cihazdaki model yalnızca metin sohbeti içindir; görseli görmez ve düzenlemez. Görsel oluşturmak veya düzenlemek için Medya → Görsel ya da Stüdyo → Görsel bölümünü açıp görselleri oraya yükleyin. Sunucu modelini de kullanabilirsiniz.",
    timeoutNote: "Yerel model zamanında tamamlanmadı ve durduruldu. Yeniden sorun veya sunucu modelini kullanın.",
  },
};

const reasonText = (language: Language, reason: string): string => {
  if (reason === "no-webgpu") return LOCAL_ERROR_FA["no-webgpu"];
  if (reason === "old-browser") return "نسخهٔ کروم قدیمی است. کروم را به‌روز کن.";
  if (reason === "insecure") return "این صفحه امن نیست؛ مدل محلی فقط روی HTTPS اجرا می‌شود.";
  return LOCAL_ERROR_FA.unsupported;
};

/** The local model card: model choice with size and memory, resumable download, clear errors. */
export default function LocalModelPanel({ language, isGuest = false, onUseServer }: { language: Language; isGuest?: boolean; onUseServer?: (message: string) => void }) {
  const t = strings[language];
  const support = detectLocalSupport();
  const [open, setOpen] = useSessionState<boolean>("sk-local-model-open", false);
  const [modelId, setModelId] = useState(() => selectedModelId());
  const [models, setModels] = useState(() => allLocalModels());
  const [installed, setInstalled] = useState<{ bytes: number; complete: boolean } | null>(null);
  const [engine, setEngine] = useState<LocalEngine | null>(null);
  const [progress, setProgress] = useState<{ percent: number; text: string } | null>(null);
  const [error, setError] = useState<LocalErrorCode | null>(null);
  // The real machine error (for example MODEL_FILE_NOT_FOUND or HTTP_403), shown beside the sentence.
  const [errorDetail, setErrorDetail] = useState("");
  const [failedModelId, setFailedModelId] = useState("");
  const [fallbackModelNote, setFallbackModelNote] = useState("");
  const [contextSize, setContextSize] = useState(() => selectedContextSize());
  const [needsFallback, setNeedsFallback] = useState(false);
  // The box is never empty: without a saved choice it shows the reachable default source.
  const [source, setSource] = useState(() => {
    const saved = typeof localStorage === "undefined" ? null : localStorage.getItem(LOCAL_MODEL_SOURCE_STORAGE);
    return safeSourceBase(saved);
  });
  const [input, setInput] = useSessionState<string>("sk-local-model-input", "");
  const [turns, setTurns] = useSessionState<Array<{ role: "user" | "assistant"; text: string }>>("sk-local-model-turns", []);
  const [busy, setBusy] = useState(false);
  // One line under the turns: writing status, retry status, or a clear message when Persian fails.
  const [answerNote, setAnswerNote] = useState("");
  // The server sends the role prompt (owner persona, admin or member prompt) for this device chat.
  // Without it the small model would answer with a fixed generic identity and no owner persona.
  const [persona, setPersona] = useState("");
  useEffect(() => {
    // Guests have no profile; the local model works without this server call.
    if (isGuest) { setPersona(""); return; }
    let alive = true;
    const zone = userTimeZone(false);
    void authenticatedFetch(`/api/v1/chat/profile?timeZone=${encodeURIComponent(zone)}`)
      .then(response => response.ok ? response.json() : null)
      .then((data: { systemPrompt?: unknown } | null) => {
        if (alive && data && typeof data.systemPrompt === "string") setPersona(data.systemPrompt);
      })
      .catch(() => undefined);
    return () => { alive = false; };
  }, [isGuest]);
  const model = models.find(item => item.id === modelId) ?? models[0];
  const reveal = useCallback((_id: string, text: string) => {
    if (!text) return;
    setTurns(current => {
      const last = current[current.length - 1];
      if (last?.role === "assistant") return [...current.slice(0, -1), { role: "assistant", text: last.text + text }];
      return [...current, { role: "assistant", text }];
    });
  }, []);
  const typewriter = useTypewriter(reveal);

  const refresh = async (id = modelId) => {
    const status = await modelStatus(id).catch(() => null);
    setInstalled(status ? { bytes: status.bytes, complete: status.complete } : null);
  };
  const rememberActive = (id: string, size: number) => {
    try { sessionStorage.setItem(LOCAL_ACTIVE_KEY, activeLocalModelJson(id, size)); } catch { /* private mode */ }
  };
  const forgetActive = () => {
    try { sessionStorage.removeItem(LOCAL_ACTIVE_KEY); } catch { /* private mode */ }
  };
  useEffect(() => { void refresh(modelId); }, [modelId]);
  useEffect(() => {
    const sync = () => setModels(allLocalModels());
    window.addEventListener("sk-local-models-changed", sync);
    return () => window.removeEventListener("sk-local-models-changed", sync);
  }, []);

  // Coming back to this tab restores the active local model from the stored chunks; nothing is downloaded again.
  const restoredRef = useRef(false);
  useEffect(() => {
    if (restoredRef.current) return;
    restoredRef.current = true;
    if (!detectLocalSupport().supported) return;
    let raw: string | null = null;
    try { raw = sessionStorage.getItem(LOCAL_ACTIVE_KEY); } catch { raw = null; }
    const active = parseActiveLocalModel(raw);
    if (!active) return;
    let cancelled = false;
    void (async () => {
      setModelId(active.modelId);
      setContextSize(active.contextSize);
      setBusy(true);
      setProgress({ percent: 0, text: t.loading });
      try {
        const status = await modelStatus(active.modelId).catch(() => null);
        if (!status?.complete) { forgetActive(); return; }
        const nextEngine = await createLocalEngine(active.modelId, (percent, text) => {
          if (!cancelled) setProgress({ percent, text });
        }, { contextSize: active.contextSize, allowFallback: true });
        if (cancelled) return;
        setEngine(nextEngine);
        if (nextEngine.modelId !== active.modelId) rememberActive(nextEngine.modelId, active.contextSize);
        await refresh(nextEngine.modelId);
      } catch (caught) {
        if (cancelled) return;
        forgetActive();
        const message = caught instanceof Error ? caught.message : String(caught);
        setError(classifyLoadError(message, navigator.onLine));
        setErrorDetail(message);
        setFailedModelId(active.modelId);
        setNeedsFallback(true);
      } finally {
        if (!cancelled) { setProgress(null); setBusy(false); }
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const fallbackToServer = (_code: LocalErrorCode | null) => {
    setOpen(false);
    setEngine(null);
    forgetActive();
    setError(null);
    setErrorDetail("");
    onUseServer?.(t.fallbackNotice);
  };

  const start = async (overrideId?: string) => {
    const targetId = overrideId ?? modelId;
    forgetActive();
    setError(null);
    setErrorDetail("");
    setFailedModelId("");
    setFallbackModelNote("");
    setNeedsFallback(false);
    setBusy(true);
    setProgress({ percent: 0, text: t.loading });
    try {
      const nextEngine = await createLocalEngine(targetId, (percent, text) => setProgress({ percent, text }), {
        contextSize,
        allowFallback: true,
      });
      setEngine(nextEngine);
      rememberActive(nextEngine.modelId, contextSize);
      if (nextEngine.modelId !== targetId) {
        setModelId(nextEngine.modelId);
        localStorage.setItem(LOCAL_SELECTED_MODEL_KEY, nextEngine.modelId);
        const label = models.find(item => item.id === nextEngine.modelId)?.label ?? nextEngine.modelId;
        setFallbackModelNote(`${t.autoFallback} ${label}`);
      }
      setProgress(null);
      await refresh(nextEngine.modelId);
    } catch (caught) {
      forgetActive();
      setProgress(null);
      const message = caught instanceof Error ? caught.message : String(caught);
      const code = classifyLoadError(message, navigator.onLine);
      const failed = caught && typeof caught === "object" && typeof (caught as { modelId?: unknown }).modelId === "string"
        ? String((caught as { modelId?: string }).modelId)
        : targetId;
      // Leaving the page or losing the network stops the fetch, not the download: stored chunks stay
      // and the panel continues from the same place by itself when the page returns.
      const interrupted = !navigator.onLine || /abort|failed to fetch|network|unreachable|timeout/i.test(message);
      if (interrupted) {
        setError(null);
        setErrorDetail("");
        setFailedModelId("");
        setNeedsFallback(false);
        await refresh(targetId).catch(() => undefined);
      } else {
        setError(code);
        setErrorDetail(message);
        setFailedModelId(failed);
        setNeedsFallback(true);
      }
    } finally {
      setBusy(false);
    }
  };

  const busyRef = useRef(false);
  busyRef.current = busy;
  const engineRef = useRef<LocalEngine | null>(null);
  engineRef.current = engine;
  const startRef = useRef(start);
  startRef.current = start;

  // Auto-resume: on mount and every return to the tab, a half-downloaded model continues without asking.
  useEffect(() => {
    if (!detectLocalSupport().supported) return;
    let cancelled = false;
    const resume = async () => {
      if (cancelled || busyRef.current || engineRef.current) return;
      const current = await modelStatus(modelId).catch(() => null);
      let target: string | null = isResumableStatus(current) ? modelId : null;
      if (!target) target = await firstResumableModel(allLocalModels().map(item => item.id));
      if (!target || cancelled || busyRef.current || engineRef.current) return;
      if (target !== modelId) {
        setModelId(target);
        try { localStorage.setItem(LOCAL_SELECTED_MODEL_KEY, target); } catch { /* private mode */ }
      }
      await startRef.current(target);
    };
    const timer = window.setTimeout(() => { void resume(); }, 400);
    const offResume = onAppResume(() => { void resume(); });
    const onOnline = () => { void resume(); };
    window.addEventListener("online", onOnline);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      offResume();
      window.removeEventListener("online", onOnline);
    };
  }, [modelId]);

  const remove = async () => {
    if (!window.confirm("مدل دانلودشده از این دستگاه حذف شود؟")) return;
    await deleteModel(modelId);
    forgetActive();
    setInstalled(null);
    setEngine(null);
    setError(null);
    setErrorDetail("");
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
    forgetActive();
    setError(null);
    setErrorDetail("");
    setFailedModelId("");
    setFallbackModelNote("");
  };

  const chooseContext = (value: string) => {
    const next = safeContextSize(value);
    setContextSize(next);
    localStorage.setItem(LOCAL_CONTEXT_KEY, String(next));
  };

  const saveSource = (value: string) => {
    const clean = safeSourceBase(value);
    setSource(value);
    localStorage.setItem(LOCAL_MODEL_SOURCE_STORAGE, clean);
  };

  const suggestedFallback = error === "shader" ? compatibleFallbackId(failedModelId || modelId) : null;
  const suggestedModel = suggestedFallback ? models.find(item => item.id === suggestedFallback) ?? null : null;

  // Unsupported device: say why in plain Persian and offer the server model, never hide the card.
  if (!support.supported) {
    return (
      <div className="local-model-card">
        <div className="local-model-head">
          <strong><Cpu size={15} /> {t.title}</strong>
          <button type="button" className="local-model-toggle" onClick={() => fallbackToServer(null)}>{t.useServer}</button>
        </div>
        <p className="local-model-error">{reasonText(language, support.reason)}</p>
      </div>
    );
  }

  const ask = async () => {
    const question = input.trim();
    if (!question || !engine || busy) return;
    // The small text-only model must never answer an image request. Say it plainly and point
    // to the image studio, instead of sending it to the text model.
    if (isImageTaskRequest(question)) {
      setInput("");
      setAnswerNote(t.imageTaskNote);
      return;
    }
    setInput("");
    setBusy(true);
    setAnswerNote(t.thinking);
    const history = turns;
    setTurns(current => [...current, { role: "user", text: question }]);
    try {
      // The answer is checked for language. A non-Persian answer is asked again once with a stronger rule.
      const result = await askLocalModel(engine, language, history, question, {
        onRetry: () => setAnswerNote(t.retrying),
        persona,
      });
      if (!result.ok) {
        if (result.reason === "image-task") {
          setAnswerNote(t.imageTaskNote);
        } else if (result.reason === "timeout") {
          // Free the stuck engine so the next request does not hang behind it.
          forgetActive();
          setEngine(null);
          setNeedsFallback(true);
          setAnswerNote(t.timeoutNote);
        } else {
          setAnswerNote(t.languageFailed);
        }
        return;
      }
      setAnswerNote("");
      typewriter.push("local", result.text);
      await typewriter.wait();
    } catch (caught) {
      typewriter.clear();
      setAnswerNote("");
      const message = caught instanceof Error ? caught.message : String(caught);
      const code = classifyLoadError(message, navigator.onLine);
      setError(code);
      setErrorDetail(message);
      setNeedsFallback(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`local-model-card${open ? " is-open" : ""}`}>
      <div className="local-model-head">
        <strong><Cpu size={15} /> {t.title}</strong>
        <span className="local-model-size">{engine ? `${t.ready} · ` : busy ? `${t.loading} · ` : ""}{model.downloadMb.toLocaleString("fa-IR")} MB</span>
        <button type="button" className="local-model-toggle" aria-expanded={open} onClick={() => setOpen(value => !value)}>
          {open ? t.close : t.open}
        </button>
      </div>
      {open && (
        <div className="local-model-body">
          <p className="local-model-lead">{t.lead}</p>
          <label className="local-model-field">
            <span>مدل</span>
            <select value={modelId} onChange={event => choose(event.target.value)} disabled={busy || Boolean(engine)}>
              {models.map(item => (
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
            <span>{t.context}</span>
            <select value={contextSize} onChange={event => chooseContext(event.target.value)} disabled={busy || Boolean(engine)}>
              {LOCAL_CONTEXT_SIZES.map(size => (
                <option key={size} value={size}>{size.toLocaleString(language === "fa" ? "fa-IR" : "en-US")} {language === "fa" ? "توکن" : "tokens"}</option>
              ))}
            </select>
          </label>
          <p className="local-model-size">{t.contextHint}</p>
          {fallbackModelNote && <p className="local-model-size">{fallbackModelNote}</p>}
          <label className="local-model-field">
            <span>{t.source}</span>
            <input value={source} dir="ltr" placeholder={DEFAULT_MODEL_SOURCE} onChange={event => saveSource(event.target.value)} onBlur={() => setSource(safeSourceBase(source))} />
          </label>
          <p className="local-model-size">{t.sourceHint}</p>
          <GithubModelSearch language={language} />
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
          {error && (
            <div className="local-model-error" role="alert">
              <p>{LOCAL_ERROR_TEXT[error]}</p>
              {errorDetail && <code dir="ltr">{errorDetail}</code>}
              {suggestedModel && (
                <button
                  type="button"
                  className="local-model-start"
                  disabled={busy}
                  onClick={() => { choose(suggestedModel.id); void start(suggestedModel.id); }}
                >
                  {t.tryCompat}: {suggestedModel.label}
                </button>
              )}
              <button type="button" className="local-model-start" onClick={() => fallbackToServer(error)}>{t.useServer}</button>
            </div>
          )}
          {needsFallback && onUseServer && <p className="local-model-size">{t.fallbackNote}</p>}
          {engine && (
            <div className="local-model-row">
              <button type="button" className="local-model-delete" onClick={() => { forgetActive(); setEngine(null); setOpen(false); }}>{t.stop}</button>
            </div>
          )}
          {engine && (
            <div className="local-model-chat">
              <p className="local-model-textonly">{t.textOnly}</p>
              {turns.map((turn, index) => <div key={index} className={`local-turn ${turn.role}`} dir="auto">{turn.text}</div>)}
              {answerNote && <div className="local-turn notice" role="alert" dir="auto">{answerNote}</div>}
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
