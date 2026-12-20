import { useCallback, useEffect, useRef, useState } from "react";
import { Clock3, Download, FolderPlus, RefreshCw, Sparkles, XCircle, X } from "lucide-react";
import { authenticatedFetch } from "@/lib/api";
import type { JobState, StudioModeProps } from "@/types/studio";
import { uploadFile, uploadMessage, UploadError } from "@/lib/upload";
import { shrinkImageForEdit } from "@/lib/shrinkImage";
import { isImageEditRequest } from "@/lib/imageEdit";

export interface MediaField {
  name: string;
  label: string;
  type: "text" | "textarea" | "number" | "select";
  options?: Array<{ value: string; label: string }>;
  placeholder?: string;
}

interface Props extends StudioModeProps {
  title: string;
  intro: string;
  fields: MediaField[];
  submitLabel: string;
  disabledNote: string;
  kind: "image.generate" | "video.generate" | "music.generate";
  specFields?: MediaField[];
  isGuest?: boolean;
}

type MediaJob = { id: string; status: string; progress: number; error: string | null; estimated_credits: number | null; kind: string; created_at?: string };
type Output = { id: string; kind: string; mime_type: string; size_bytes: number | null; url: string | null; width?: number | null; height?: number | null; duration_seconds?: number | null };
type MediaOrder = { id: string; kind: string; status: string; priceMinor: number; currency: string; createdAt: string; error: string | null };
const ORDER_STATUS_FA: Record<string, string> = {
  pending_owner_approval: "در انتظار تأیید مالک", approved: "تأییدشده — در حال ساخت", rejected: "ردشده",
  completed: "آماده شد", failed: "ساخت انجام نشد",
};

const strings = {
  fa: {
    statusQueued: "در صف اجرا", statusRunning: "در حال ساخت", statusSucceeded: "آماده شد", statusFailed: "ساخت انجام نشد", statusCancelled: "لغو شد", statusReserved: "رزرو اعتبار",
    cancel: "لغو کار", retry: "بررسی دوباره", estimate: "هزینهٔ تخمینی", credits: "اعتبار", download: "دانلود", save: "ذخیره در فایل‌های من", saved: "در فایل‌های من ذخیره شد.",
    empty: "هنوز کاری در این بخش نیست.", queue: "کارهای اخیر", formError: "درخواست ثبت نشد. دوباره تلاش کنید.", network: "ارتباط برقرار نشد.",
    noOutput: "فایلی برای این کار ثبت نشده است.", providerOff: "ارائه‌دهندهٔ این بخش متصل نیست؛ دکمهٔ ساخت تا اتصال غیرفعال است.",
    attach: "افزودن عکس مرجع", attached: "عکس مرجع", removeFile: "حذف فایل", output: "خروجی", duration: "مدت", size: "حجم",
    editDetected: "حالت ویرایش عکس با تصاویر مرجع تشخیص داده شد؛ خروجی از مدل تصویری قابل ویرایش (image-to-image) ساخته می‌شود.", maxImages: "حداکثر دو عکس مرجع: یکی عکس مدل/آدم و یکی عکس لباس/محصول.",
    refPerson: "عکس مدل/آدم", refProduct: "عکس لباس/محصول",
  },
  en: {
    statusQueued: "Queued", statusRunning: "Creating", statusSucceeded: "Ready", statusFailed: "Creation failed", statusCancelled: "Cancelled", statusReserved: "Reserving credits",
    cancel: "Cancel job", retry: "Check again", estimate: "Estimated cost", credits: "credits", download: "Download", save: "Save to my files", saved: "Saved to your files.",
    empty: "No jobs in this section yet.", queue: "Recent jobs", formError: "The request was not created. Try again.", network: "The connection failed.",
    noOutput: "No file was recorded for this job.", providerOff: "The provider for this section is not connected; the create button stays disabled until it is.",
    attach: "Add reference photo", attached: "Reference photo", removeFile: "Remove file", output: "Output", duration: "Duration", size: "Size",
    editDetected: "Image edit with reference photos detected; the result comes from an image-to-image model.", maxImages: "At most two reference photos: the person/model photo and the clothing/product photo.",
    refPerson: "Person/model photo", refProduct: "Clothing/product photo",
  },
  tr: {
    statusQueued: "Sırada", statusRunning: "Oluşturuluyor", statusSucceeded: "Hazır", statusFailed: "Oluşturma başarısız", statusCancelled: "İptal edildi", statusReserved: "Kredi ayrılıyor",
    cancel: "İşi iptal et", retry: "Tekrar kontrol et", estimate: "Tahmini maliyet", credits: "kredi", download: "İndir", save: "Dosyalarıma kaydet", saved: "Dosyalarınıza kaydedildi.",
    empty: "Bu bölümde henüz iş yok.", queue: "Son işler", formError: "İstek oluşturulamadı. Tekrar deneyin.", network: "Bağlantı kurulamadı.",
    noOutput: "Bu iş için dosya kaydedilmedi.", providerOff: "Bu bölümün sağlayıcısı bağlı değil; bağlanana kadar oluştur düğmesi kapalıdır.",
    attach: "Referans fotoğraf ekle", attached: "Referans fotoğraf", removeFile: "Dosyayı kaldır", output: "Çıktı", duration: "Süre", size: "Boyut",
    editDetected: "Referans fotoğraflarla görsel düzenleme algılandı; sonuç görselden görsele modelden gelir.", maxImages: "En fazla iki referans fotoğraf: kişi/model ve kıyafet/ürün.",
    refPerson: "Kişi/model fotoğrafı", refProduct: "Kıyafet/ürün fotoğrafı",
  },
} as const;

function formatBytes(bytes: number | null | undefined): string {
  const value = Number(bytes ?? 0);
  if (!value) return "—";
  if (value >= 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} MB`;
  if (value >= 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${value} B`;
}

export function MediaModeBase({ language, title, intro, fields, specFields = [], submitLabel, disabledNote, kind, isGuest = false }: Props) {
  const t = (key: keyof (typeof strings)["fa"]) => strings[language][key] ?? strings.fa[key];
  // Video and music are paid by their own invoice, not by the token/credit balance.
  const paidKind = kind !== "image.generate";
  const [values, setValues] = useState<Record<string, string>>({});
  const [spec, setSpec] = useState<Record<string, string>>({});
  const [state, setState] = useState<JobState>("idle");
  const [job, setJob] = useState<MediaJob | null>(null);
  const [outputs, setOutputs] = useState<Output[]>([]);
  const [queue, setQueue] = useState<MediaJob[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [estimate, setEstimate] = useState<number | null>(null);
  const [orderPrice, setOrderPrice] = useState<{ priceMinor: number; currency: string } | null>(null);
  const [orders, setOrders] = useState<MediaOrder[]>([]);
  const [invoice, setInvoice] = useState<MediaOrder | null>(null);
  const [busy, setBusy] = useState(false);
  // Live readiness from the server: which provider and model will run, or what is missing.
  const [readiness, setReadiness] = useState<{ ready: boolean; reason?: string | null; hint?: string | null; provider?: string | null; model?: string | null } | null>(null);
  // Image edit needs a different provider capability than plain image generation.
  const [editReadiness, setEditReadiness] = useState<{ ready: boolean; reason?: string | null; hint?: string | null; provider?: string | null; model?: string | null } | null>(null);
  const [sources, setSources] = useState<Array<{ id: string; name: string }>>([]);
  const fileRef = useRef<HTMLInputElement>(null);

  const loadQueue = useCallback(async () => {
    if (paidKind) {
      const response = await authenticatedFetch("/api/media/orders");
      if (!response.ok) return;
      const payload = (await response.json()) as { orders: MediaOrder[] };
      setOrders(payload.orders.slice(0, 8));
      return;
    }
    const response = await authenticatedFetch("/api/media/jobs");
    if (!response.ok) return;
    const payload = (await response.json()) as { jobs: MediaJob[] };
    setQueue(payload.jobs.slice(0, 8));
  }, [paidKind]);

  const loadOutputs = useCallback(async (jobId: string) => {
    const response = await authenticatedFetch(`/api/media/jobs/${jobId}/outputs`);
    if (!response.ok) return;
    const payload = (await response.json()) as { outputs: Output[] };
    setOutputs(payload.outputs);
  }, []);

  const refresh = useCallback(async (jobId: string) => {
    const response = await authenticatedFetch(`/api/media/jobs/${jobId}`);
    if (!response.ok) return;
    const payload = (await response.json()) as { job: MediaJob };
    setJob(payload.job);
    if (payload.job.status === "succeeded") { setState("succeeded"); void loadOutputs(jobId); }
    else if (payload.job.status === "failed") { setState("failed"); setNotice(payload.job.error ?? t("statusFailed")); }
    else if (payload.job.status === "cancelled") { setState("failed"); setNotice(t("statusCancelled")); }
    else if (payload.job.status === "running") setState("running");
    else setState("queued");
  }, [loadOutputs, t]);

  useEffect(() => { void loadQueue(); }, [loadQueue]);

  const readReady = useCallback(async (queryKind: string) => {
    try {
      const response = await authenticatedFetch(`/api/media/ready?kind=${queryKind}`);
      if (!response.ok) return null;
      return (await response.json()) as { ready: boolean; reason?: string | null; hint?: string | null; provider?: string | null; model?: string | null };
    } catch { return null; }
  }, []);

  useEffect(() => {
    let alive = true;
    void readReady(kind).then(payload => { if (alive && payload) setReadiness(payload); });
    if (kind === "image.generate" && !isGuest) {
      void readReady("image.edit").then(payload => { if (alive && payload) setEditReadiness(payload); });
    }
    return () => { alive = false; };
  }, [kind, isGuest, readReady]);

  // The prompt the server needs: the explicit one, or the music fields joined.
  const promptForRequest = () => {
    if (values.prompt?.trim()) return values.prompt.trim();
    return [values.style, values.mood, values.bpm ? `${values.bpm} BPM` : "", values.lyrics]
      .map(part => (part ?? "").trim())
      .filter(Boolean)
      .join(" · ");
  };

  useEffect(() => {
    void (async () => {
      if (paidKind) {
        const response = await authenticatedFetch("/api/media/order-quote");
        if (!response.ok) return;
        const payload = (await response.json()) as { quotes: { video: { priceMinor: number; currency: string }; music: { priceMinor: number; currency: string } } };
        const quote = kind === "video.generate" ? payload.quotes.video : payload.quotes.music;
        setOrderPrice({ priceMinor: quote.priceMinor, currency: quote.currency });
        return;
      }
      const response = await authenticatedFetch(`/api/media/estimate?kind=${kind}&variants=1`);
      if (!response.ok) return;
      const payload = (await response.json()) as { credits: number };
      setEstimate(payload.credits);
    })();
  }, [kind, paidKind]);

  useEffect(() => {
    if (!job?.id) return;
    if (["succeeded", "failed", "cancelled"].includes(job.status)) return;
    const timer = window.setInterval(() => void refresh(job.id), 3000);
    return () => window.clearInterval(timer);
  }, [job?.id, job?.status, refresh]);

  const attach = async (file?: File) => {
    if (!file) return;
    try {
      // Image references go to FLUX.2, which accepts only small (<512px) photos; shrink before upload.
      const prepared = kind === "image.generate" && file.type.startsWith("image/") ? await shrinkImageForEdit(file) : file;
      const uploaded = await uploadFile(prepared);
      if (kind === "image.generate") {
        setSources(current => {
          if (current.length >= 2) { setNotice(t("maxImages")); return current; }
          return [...current, { id: uploaded.id, name: uploaded.name }];
        });
      } else {
        setSources([{ id: uploaded.id, name: uploaded.name }]);
      }
    } catch (error) {
      setNotice(error instanceof UploadError ? uploadMessage(language, error.code) : t("network"));
    }
  };

  const attachMany = async (files?: FileList | null) => {
    const list = Array.from(files ?? []);
    if (kind !== "image.generate") { await attach(list[0]); return; }
    const room = Math.max(0, 2 - sources.length);
    if (list.length > room) setNotice(t("maxImages"));
    for (const file of list.slice(0, room)) await attach(file);
  };

  const submit = async () => {
    const prompt = promptForRequest();
    if (!prompt) { setNotice("توضیح کار را بنویس."); return; }
    const editMode = kind === "image.generate" && sources.length > 0 && isImageEditRequest(prompt, sources.length);
    if (paidKind) {
      if (isGuest) {
        setNotice("برای ثبت فاکتور فیلم و آهنگ باید وارد حساب شوی. ساخت حساب رایگان است.");
        return;
      }
      setBusy(true);
      setNotice(null);
      try {
        const response = await authenticatedFetch("/api/media/orders", {
          method: "POST",
          body: JSON.stringify({
            kind,
            prompt,
            ...values,
            spec: { ...spec, ...(values.seconds ? { seconds: values.seconds } : {}) },
          }),
        });
        const payload = (await response.json().catch(() => ({}))) as { order?: MediaOrder; error?: string; messageFa?: string };
        if (!response.ok || !payload.order) {
          setNotice(payload.error === "SERVER_NOT_CONFIGURED" ? "سرور رسانه هنوز تنظیم نشده است." : "ثبت فاکتور انجام نشد؛ دوباره تلاش کن.");
          return;
        }
        setInvoice(payload.order);
        setNotice(payload.messageFa ?? "فاکتور ثبت شد و در انتظار تأیید مالک است.");
        void loadQueue();
      } catch {
        setNotice(t("network"));
      } finally {
        setBusy(false);
      }
      return;
    }
    if (isGuest) {
      if (editMode || sources.length > 0) {
        setNotice("برای ویرایش عکس با عکس آپلودی باید یک حساب رایگان بسازی یا وارد شوی.");
        return;
      }
      // Guest image: same small free guest credit, no account and no media job row.
      setState("running");
      setNotice(null);
      setOutputs([]);
      setBusy(true);
      try {
        const response = await authenticatedFetch("/api/guest/media", {
          method: "POST",
          body: JSON.stringify({ kind: "image", prompt, spec: { ...spec, ...(values.seconds ? { seconds: values.seconds } : {}) }, ...values }),
        });
        const payload = (await response.json().catch(() => ({}))) as { output?: { id: string; mime_type: string; size_bytes: number | null; url: string | null }; error?: string; detail?: string };
        if (!response.ok || !payload.output) {
          setState("failed");
          setNotice(payload.detail ?? (payload.error === "GUEST_CREDIT_EXHAUSTED" ? "اعتبار رایگان مهمان تمام شد. برای ادامه یک حساب رایگان بساز." : "ساخت عکس انجام نشد؛ دوباره تلاش کن."));
          return;
        }
        setOutputs([{ id: payload.output.id, kind: "image", mime_type: payload.output.mime_type, size_bytes: payload.output.size_bytes, url: payload.output.url }]);
        setState("succeeded");
      } catch {
        setState("failed");
        setNotice(t("network"));
      } finally {
        setBusy(false);
      }
      return;
    }
    setState("queued");
    setNotice(null);
    setOutputs([]);
    setBusy(true);
    try {
      // One path for image, video and music: create the job (credits reserved), then run it now.
      const response = await authenticatedFetch("/api/media/jobs", {
        method: "POST",
        body: JSON.stringify({
          kind: editMode ? "image.edit" : kind,
          prompt,
          ...values,
          ...spec,
          spec: { ...spec, ...(values.seconds ? { seconds: values.seconds } : {}) },
          attachmentIds: sources.length > 0 ? sources.map(item => item.id) : undefined,
          referenceFileIds: sources.length > 0 ? sources.map(item => item.id) : undefined,
          idempotencyKey: crypto.randomUUID(),
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as { job?: MediaJob; error?: string; detail?: string; output?: { id: string } };
      if (!response.ok || !payload.job || payload.job.status === "failed" && payload.error) {
        setState("failed");
        // A clear reason instead of a bare "request failed": credit, provider and server answers.
        const reason = payload.detail
          ?? (payload.error === "INSUFFICIENT_CREDITS"
            ? (language === "en" ? "Not enough credits. Charge your account and try again." : language === "tr" ? "Yeterli kredi yok. Hesabınıza kredi yükleyip tekrar deneyin." : "اعتبار حساب کافی نیست. اعتبار شارژ کن و دوباره تلاش کن.")
            : payload.error === "SERVER_NOT_CONFIGURED"
              ? (language === "en" ? "The media server is not configured yet." : language === "tr" ? "Medya sunucusu henüz yapılandırılmadı." : "سرور رسانه هنوز تنظیم نشده است.")
              : payload.error === "IMAGE_EDIT_NOT_CONFIGURED"
                ? (payload.detail ?? "مدل یا ارائه‌دهندهٔ ویرایش تصویر تنظیم نشده است.")
                : payload.error
                  ? `${t("statusFailed")} (${payload.error})`
                  : null);
        setNotice(reason ?? t("formError"));
        return;
      }
      setJob(payload.job);
      if (payload.job.status === "succeeded") {
        setState("succeeded");
        await loadOutputs(payload.job.id);
        if (editMode) setNotice("خروجی ویرایش در فایل‌های من ذخیره شد.");
      } else if (payload.job.status === "failed") {
        setState("failed");
        setNotice(payload.job.error ?? t("statusFailed"));
      } else {
        setState("queued");
      }
      void loadQueue();
    } catch {
      setState("failed");
      setNotice(t("network"));
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    if (!job?.id) return;
    const response = await authenticatedFetch(`/api/media/jobs/${job.id}/cancel`, { method: "POST" });
    if (response.ok) { setState("failed"); setNotice(t("statusCancelled")); void loadQueue(); }
  };

  const saveToFiles = async (outputId: string) => {
    if (!job?.id) return;
    const response = await authenticatedFetch(`/api/media/jobs/${job.id}/outputs/${outputId}/save`, { method: "POST" });
    setNotice(response.ok ? t("saved") : t("formError"));
  };

  const statusText = {
    idle: "", queued: t("statusQueued"), running: t("statusRunning"), waiting: t("statusReserved"),
    succeeded: t("statusSucceeded"), failed: t("statusFailed"),
  }[state] ?? "";
  const currentPrompt = promptForRequest();
  const editMode = kind === "image.generate" && sources.length > 0 && isImageEditRequest(currentPrompt, sources.length);
  const activeReadiness = editMode ? editReadiness : readiness;

  const renderField = (field: MediaField, value: string, onChange: (next: string) => void, keyPrefix = "") => (
    <div className="sk-studio-field" key={`${keyPrefix}${field.name}`}>
      <label htmlFor={`${keyPrefix}${field.name}`}>{field.label}</label>
      {field.type === "textarea" ? (
        <textarea id={`${keyPrefix}${field.name}`} rows={3} placeholder={field.placeholder ?? ""} value={value} onChange={event => onChange(event.target.value)} />
      ) : field.type === "select" ? (
        <select id={`${keyPrefix}${field.name}`} value={value} onChange={event => onChange(event.target.value)}>
          <option value="">—</option>
          {field.options?.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      ) : (
        <input id={`${keyPrefix}${field.name}`} type={field.type} placeholder={field.placeholder ?? ""} value={value} onChange={event => onChange(event.target.value)} />
      )}
    </div>
  );

  return (
    <div className="sk-media-mode">
      <div className="sk-media-mode-head"><strong>{title}</strong><p>{intro}</p></div>

      <div className="sk-media-mode-form">
        {fields.map(field => renderField(field, values[field.name] ?? "", next => setValues({ ...values, [field.name]: next })))}

        {specFields.length > 0 && (
          <fieldset className="sk-media-spec">
            <legend>{language === "en" ? "Output format" : language === "tr" ? "Çıktı biçimi" : "فرمت خروجی"}</legend>
            {specFields.map(field => renderField(field, spec[field.name] ?? "", next => setSpec({ ...spec, [field.name]: next }), "spec-"))}
          </fieldset>
        )}

        <input ref={fileRef} type="file" hidden multiple={kind === "image.generate"} accept={kind === "image.generate" ? "image/png,image/jpeg,image/webp" : kind === "video.generate" ? "video/*" : "audio/*"} onChange={event => { void attachMany(event.target.files); event.target.value = ""; }} />
        {sources.length > 0 && (
          <div className="sk-media-sources">
            {sources.map((item, index) => (
              <div className="sk-media-source" key={item.id}>
                <span>{kind === "image.generate" ? (index === 0 ? t("refPerson") : t("refProduct")) : t("attached")}: {item.name}</span>
                <button onClick={() => setSources(current => current.filter(row => row.id !== item.id))} aria-label={t("removeFile")}><X size={13} /></button>
              </div>
            ))}
          </div>
        )}
        {kind !== "image.generate" || sources.length < 2 ? (
          <button className="sk-ghost" onClick={() => fileRef.current?.click()}>{t("attach")}</button>
        ) : null}
        {kind === "image.generate" && <p className="sk-media-hint">{t("maxImages")}</p>}
        {editMode && <p className="sk-media-notice" role="note">{t("editDetected")}</p>}

        {activeReadiness && (
          <div className={`sk-media-ready ${activeReadiness.ready ? "is-ok" : "is-missing"}`} role="status">
            {activeReadiness.ready
              ? `${language === "en" ? "Ready" : language === "tr" ? "Hazır" : "آماده"}: ${activeReadiness.provider ?? "provider"}${activeReadiness.model ? ` · ${activeReadiness.model}` : ""}`
              : (activeReadiness.hint ?? disabledNote)}
          </div>
        )}

        <div className="sk-media-actions">
          <button className="sk-primary" disabled={busy || state === "queued" || state === "running" || (activeReadiness !== null && !activeReadiness.ready)} onClick={() => void submit()}>
            <Sparkles size={15} />{editMode ? (language === "en" ? "Edit image" : language === "tr" ? "Görseli düzenle" : "ویرایش عکس") : submitLabel}
          </button>
          {!paidKind && estimate !== null && <span className="sk-media-cost">{t("estimate")}: <strong>{estimate.toLocaleString(language === "fa" ? "fa-IR" : language)}</strong> {t("credits")}</span>}
          {paidKind && orderPrice && (
            <span className="sk-media-cost">
              هزینهٔ جدا از اعتبار: <strong>{orderPrice.priceMinor.toLocaleString(language === "fa" ? "fa-IR" : language)}</strong> {language === "en" ? "IRR" : "ریال"}
            </span>
          )}
        </div>

        {paidKind && (
          <p className="sk-media-notice" role="note">
            ساخت فیلم و آهنگ از اعتبار توکن/اعتبار جدا حساب می‌شود. با زدن دکمه، فاکتور ثبت می‌شود و کار فقط بعد از پرداخت و تأیید مالک برای حساب تو شروع می‌شود.
            {orderPrice ? ` هزینهٔ این کار ${orderPrice.priceMinor.toLocaleString("fa-IR")} ریال است.` : ""}
          </p>
        )}
        {invoice && (
          <div className="sk-media-progress is-waiting" role="status">
            <Clock3 size={15} />
            <span>فاکتور {invoice.priceMinor.toLocaleString("fa-IR")} ریالی ثبت شد · {ORDER_STATUS_FA[invoice.status] ?? invoice.status}</span>
          </div>
        )}

        {state !== "idle" && (
          <div className={`sk-media-progress is-${state}`} role="status">
            <Clock3 size={15} className={state === "running" ? "spin" : ""} />
            <span>{statusText}</span>
            <progress max={100} value={job?.progress ?? 0} />
            {(state === "queued" || state === "running") && job && (
              <button className="sk-ghost" onClick={() => void cancel()}><XCircle size={13} />{t("cancel")}</button>
            )}
            {job && <button className="sk-ghost" onClick={() => void refresh(job.id)} aria-label={t("retry")}><RefreshCw size={13} /></button>}
          </div>
        )}

        {notice && <div className="sk-media-notice" role="alert">{notice}</div>}

        {state === "succeeded" && (
          <div className="sk-media-results">
            {outputs.length === 0 && <p className="sk-media-notice">{t("noOutput")}</p>}
            {outputs.map(output => (
              <article className="sk-media-card" key={output.id}>
                <div className="sk-media-preview">
                  {output.mime_type.startsWith("image/") && output.url && <img src={output.url} alt={t("output")} loading="lazy" />}
                  {output.mime_type.startsWith("video/") && output.url && <video src={output.url} controls playsInline preload="metadata" />}
                  {output.mime_type.startsWith("audio/") && output.url && <audio src={output.url} controls preload="metadata" />}
                </div>
                <div className="sk-media-meta">
                  <small>{output.mime_type} · {formatBytes(output.size_bytes)}{output.width && output.height ? ` · ${output.width}×${output.height}` : ""}{output.duration_seconds ? ` · ${Math.round(output.duration_seconds)}s` : ""}</small>
                  <div className="sk-media-buttons">
                    {output.url
                      ? <a className="sk-primary" href={output.url} download target="_blank" rel="noreferrer"><Download size={14} />{t("download")}</a>
                      : <span className="sk-media-notice">{t("noOutput")}</span>}
                    <button className="sk-ghost" onClick={() => void saveToFiles(output.id)}><FolderPlus size={14} />{t("save")}</button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      <div className="sk-media-queue">
        <strong>{paidKind ? "فاکتورهای فیلم و آهنگ" : t("queue")}</strong>
        {paidKind ? (
          orders.length === 0 ? <p className="sk-media-notice">هنوز فاکتوری ثبت نشده است.</p> : orders.map(row => (
            <div className="sk-job-row" key={row.id}>
              <span>{row.kind === "video.generate" ? "فیلم" : "آهنگ"}</span>
              <span>{ORDER_STATUS_FA[row.status] ?? row.status}</span>
              <span>{row.priceMinor.toLocaleString("fa-IR")} ریال</span>
            </div>
          ))
        ) : (
          <>
            {queue.length === 0 && <p className="sk-media-notice">{t("empty")}</p>}
            {queue.map(row => (
              <div className="sk-job-row" key={row.id}>
                <span>{row.kind}</span>
                <span className={`sk-chip is-${row.status}`}>{row.status === "succeeded" ? t("statusSucceeded") : row.status === "failed" ? t("statusFailed") : row.status === "running" ? t("statusRunning") : t("statusQueued")}</span>
                <span>{formatBytes(null)}</span>
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  );
}
