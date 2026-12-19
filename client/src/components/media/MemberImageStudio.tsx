import { useEffect, useRef, useState } from "react";
import { Download, Image as ImageIcon, Loader2, Sparkles, UploadCloud } from "lucide-react";
import { authenticatedFetch } from "@/lib/api";
import { mediaReadyMessage } from "@/lib/mediaReady";

const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED = ["image/png", "image/jpeg", "image/webp"];

type Output = { id: string; kind: string; mime_type: string; url: string | null };

/** Image work for a member: upload a photo, see it, make a new image, download the result. */
export default function MemberImageStudio({ isGuest = false }: { isGuest?: boolean }) {
  const [ready, setReady] = useState<{ ready: boolean; reason: string | null } | null>(null);
  const [guestExhausted, setGuestExhausted] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [outputs, setOutputs] = useState<Output[]>([]);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isGuest) { setReady({ ready: true, reason: null }); return; }
    void authenticatedFetch("/api/media/ready?kind=image").then(async response => {
      if (response.ok) setReady((await response.json()) as { ready: boolean; reason: string | null });
      else setReady({ ready: false, reason: "SERVER_NOT_CONFIGURED" });
    });
  }, [isGuest]);

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  const pick = (picked: File | null) => {
    setNotice("");
    if (!picked) return;
    if (!ALLOWED.includes(picked.type)) { setNotice("فقط عکس PNG، JPG یا WebP انتخاب کن."); return; }
    if (picked.size > MAX_BYTES) { setNotice("حجم عکس باید کمتر از ۵ مگابایت باشد."); return; }
    if (preview) URL.revokeObjectURL(preview);
    setFile(picked);
    setPreview(URL.createObjectURL(picked));
  };

  const generate = async () => {
    if (!prompt.trim()) { setNotice("توضیح عکس را بنویس؛ مثلاً «یک گربهٔ نارنجی روی میز»."); return; }
    setBusy(true);
    setNotice("");
    setOutputs([]);
    try {
      if (isGuest) {
        const guestResponse = await authenticatedFetch("/api/guest/media", {
          method: "POST",
          body: JSON.stringify({ kind: "image", prompt: prompt.trim() }),
        });
        const payload = await guestResponse.json().catch(() => ({})) as { output?: Output; error?: string; detail?: string };
        if (!guestResponse.ok || !payload.output) {
          if (payload.error === "GUEST_CREDIT_EXHAUSTED" || payload.error === "GUEST_IP_LIMIT") setGuestExhausted(true);
          setNotice(payload.detail ?? (payload.error === "GUEST_CREDIT_EXHAUSTED" ? "اعتبار رایگان مهمان تمام شد. برای ادامه یک حساب رایگان بساز." : "ساخت عکس انجام نشد؛ کمی بعد دوباره تلاش کن."));
          return;
        }
        setOutputs([payload.output]);
        return;
      }
      const created = await authenticatedFetch("/api/media/jobs", {
        method: "POST",
        body: JSON.stringify({ kind: "image", idempotencyKey: crypto.randomUUID(), prompt: prompt.trim() }),
      });
      if (!created.ok) {
        const payload = await created.json().catch(() => ({})) as { error?: string; detail?: string };
        setNotice(payload.detail
          ?? (payload.error === "INSUFFICIENT_CREDITS"
            ? "اعتبار حساب برای ساخت عکس کافی نیست. اعتبار شارژ کن و دوباره تلاش کن."
            : payload.error === "INVALID_MEDIA_KIND"
              ? "نوع درخواست عکس معتبر نیست. صفحه را تازه کن و دوباره تلاش کن."
              : "ساخت عکس شروع نشد؛ کمی بعد دوباره تلاش کن."));
        return;
      }
      const { job } = (await created.json()) as { job: { id: string } };
      const run = await authenticatedFetch(`/api/media/jobs/${job.id}/run`, { method: "POST" });
      if (!run.ok) {
        const payload = await run.json().catch(() => ({})) as { error?: string };
        setNotice(payload.error === "MEDIA_PROVIDER_NOT_READY"
          ? "سرویس ساخت عکس الان آماده نیست. به مدیر اطلاع بده تا کلید رسانه را بررسی کند."
          : "ساخت عکس انجام نشد؛ دوباره تلاش کن.");
        return;
      }
      const listed = await authenticatedFetch(`/api/media/jobs/${job.id}/outputs`);
      if (listed.ok) {
        const payload = (await listed.json()) as { outputs: Output[] };
        setOutputs(payload.outputs ?? []);
        if ((payload.outputs ?? []).length === 0) setNotice("عکسی برنگشت؛ دوباره تلاش کن.");
      }
    } catch {
      setNotice("اتصال قطع شد؛ دوباره تلاش کن.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page-view member-media" dir="rtl">
      <div className="card-title-row">
        <div><span className="eyebrow">رسانه</span><h2>ساخت عکس</h2></div>
        <span className="shared-badge"><ImageIcon size={13} /> برای عضو</span>
      </div>
      <p className="panel-lead">یک عکس از گالری یا دوربین انتخاب کن و پیش‌نمایشش را ببین، یا با نوشتن توضیح، عکس تازه بساز. نتیجه را می‌توانی دانلود کنی.</p>
      {isGuest && (
        <div className="guest-banner" role="status">
          <span>{guestExhausted ? "اعتبار رایگان مهمان تمام شد. برای ادامه یک حساب رایگان بساز." : "حالت مهمان: چند پاسخ رایگان برای ساخت عکس داری."}</span>
          <a href="/signup">ساخت حساب رایگان</a>
          <a href="/login">ورود</a>
        </div>
      )}

      {ready && !ready.ready && (
        <div className="save-notice" role="alert">{mediaReadyMessage(ready.reason)}</div>
      )}

      <div className="member-media-grid">
        <section className="settings-panel">
          <div className="panel-icon mint"><UploadCloud size={18} /></div>
          <div className="settings-panel-body">
            <h3>عکس از گالری یا دوربین</h3>
            <input ref={inputRef} type="file" accept="image/png,image/jpeg,image/webp" capture="environment" hidden onChange={event => pick(event.target.files?.[0] ?? null)} />
            <button className="sk-ghost catalog-btn" onClick={() => inputRef.current?.click()}>انتخاب عکس</button>
            <p className="pane-hint">فقط PNG، JPG یا WebP تا ۵ مگابایت.</p>
            {preview && (
              <figure className="member-media-preview">
                <img src={preview} alt="پیش‌نمایش عکس انتخابی" />
                <figcaption>{file?.name}</figcaption>
              </figure>
            )}
          </div>
        </section>

        <section className="settings-panel">
          <div className="panel-icon gold"><Sparkles size={18} /></div>
          <div className="settings-panel-body">
            <h3>ساخت عکس تازه</h3>
            <textarea value={prompt} onChange={event => setPrompt(event.target.value)} rows={3} maxLength={2000} placeholder="توضیح عکس را بنویس…" />
            <button className="sk-primary" onClick={() => void generate()} disabled={busy || ready?.ready === false}>
              {busy ? <Loader2 size={14} className="spin" /> : <Sparkles size={14} />} {busy ? "در حال ساخت…" : "ساخت عکس"}
            </button>
            {notice && <p className="settings-message" role="status">{notice}</p>}
          </div>
        </section>
      </div>

      {outputs.length > 0 && (
        <section className="member-media-results">
          <h3>نتیجه</h3>
          <div className="member-media-outputs">
            {outputs.map(output => (
              <figure key={output.id}>
                {output.url ? <img src={output.url} alt="عکس ساخته‌شده" /> : <p className="pane-hint">فایل آماده نیست.</p>}
                {output.url && <a className="sk-ghost catalog-btn" href={output.url} download={`sk-image-${output.id.slice(0, 8)}.png`}><Download size={14} /> دانلود</a>}
              </figure>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
