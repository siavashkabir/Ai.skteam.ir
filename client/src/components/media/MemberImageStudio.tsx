import { useEffect, useRef, useState } from "react";
import { Download, Image as ImageIcon, Loader2, Sparkles, UploadCloud } from "lucide-react";
import { authenticatedFetch } from "@/lib/api";
import { mediaReadyMessage } from "@/lib/mediaReady";
import { uploadFile, uploadMessage, UploadError } from "@/lib/upload";
import { shrinkImageForEdit } from "@/lib/shrinkImage";
import { IMAGE_EDIT_NOT_CONFIGURED_FA, isImageEditRequest } from "@/lib/imageEdit";

const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED = ["image/png", "image/jpeg", "image/webp"];

type Output = { id: string; kind: string; mime_type: string; url: string | null };
type Picked = { file: File; preview: string };
type RefKey = "person" | "product";

/** Image work for a member: upload photos, edit a photo with reference photos, make a new image. */
export default function MemberImageStudio({ isGuest = false }: { isGuest?: boolean }) {
  const [ready, setReady] = useState<{ ready: boolean; reason: string | null } | null>(null);
  const [editReady, setEditReady] = useState<{ ready: boolean; reason?: string | null; hint?: string | null } | null>(null);
  const [guestExhausted, setGuestExhausted] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [person, setPerson] = useState<Picked | null>(null);
  const [product, setProduct] = useState<Picked | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [outputs, setOutputs] = useState<Output[]>([]);
  const personRef = useRef<HTMLInputElement | null>(null);
  const productRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isGuest) { setReady({ ready: true, reason: null }); return; }
    void authenticatedFetch("/api/media/ready?kind=image").then(async response => {
      if (response.ok) setReady((await response.json()) as { ready: boolean; reason: string | null });
      else setReady({ ready: false, reason: "SERVER_NOT_CONFIGURED" });
    });
    void authenticatedFetch("/api/media/ready?kind=image.edit").then(async response => {
      if (response.ok) setEditReady((await response.json()) as { ready: boolean; reason?: string | null; hint?: string | null });
    }).catch(() => undefined);
  }, [isGuest]);

  useEffect(() => () => {
    if (person?.preview) URL.revokeObjectURL(person.preview);
    if (product?.preview) URL.revokeObjectURL(product.preview);
  }, [person?.preview, product?.preview]);

  const pick = (key: RefKey, picked: File | null) => {
    setNotice("");
    if (!picked) return;
    if (!ALLOWED.includes(picked.type)) { setNotice("فقط عکس PNG، JPG یا WebP انتخاب کن."); return; }
    if (picked.size > MAX_BYTES) { setNotice("حجم عکس باید کمتر از ۵ مگابایت باشد."); return; }
    const next = { file: picked, preview: URL.createObjectURL(picked) };
    if (key === "person") {
      if (person?.preview) URL.revokeObjectURL(person.preview);
      setPerson(next);
    } else {
      if (product?.preview) URL.revokeObjectURL(product.preview);
      setProduct(next);
    }
  };

  const refs = [person, product].filter((item): item is Picked => Boolean(item));
  const editMode = refs.length > 0 && isImageEditRequest(prompt, refs.length);
  const wantsEditWithoutPhoto = refs.length === 0 && /(این لباس|لباس .* تن|تن .* کن|بپوش|ویرایش عکس|ادیت عکس|edit (?:this|the) (?:photo|image)|put .* on)/i.test(prompt);

  const generate = async () => {
    if (!prompt.trim()) { setNotice("توضیح عکس را بنویس؛ مثلاً «لباس عکس دوم را تن آدم عکس اول کن»."); return; }
    if (wantsEditWithoutPhoto) { setNotice("برای ویرایش عکس، اول عکس مدل/آدم و عکس لباس/محصول را آپلود کن."); return; }
    if (isGuest && refs.length > 0) {
      setNotice("برای ویرایش عکس با عکس آپلودی باید یک حساب رایگان بسازی یا وارد شوی.");
      return;
    }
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
      let referenceIds: string[] = [];
      if (editMode) {
        try {
          const uploaded = [];
          for (const ref of refs) uploaded.push(await uploadFile(await shrinkImageForEdit(ref.file)));
          referenceIds = uploaded.map(item => item.id);
        } catch (error) {
          setNotice(error instanceof UploadError ? uploadMessage("fa", error.code) : "آپلود عکس‌ها انجام نشد؛ دوباره تلاش کن.");
          return;
        }
      }
      const created = await authenticatedFetch("/api/media/jobs", {
        method: "POST",
        body: JSON.stringify({
          kind: editMode ? "image.edit" : "image",
          idempotencyKey: crypto.randomUUID(),
          prompt: prompt.trim(),
          ...(referenceIds.length > 0 ? { attachmentIds: referenceIds, referenceFileIds: referenceIds } : {}),
        }),
      });
      if (!created.ok) {
        const payload = await created.json().catch(() => ({})) as { error?: string; detail?: string };
        const message = payload.detail
          ?? (payload.error === "IMAGE_EDIT_NOT_CONFIGURED"
            ? IMAGE_EDIT_NOT_CONFIGURED_FA
            : payload.error === "INSUFFICIENT_CREDITS"
              ? "اعتبار حساب برای ساخت عکس کافی نیست. اعتبار شارژ کن و دوباره تلاش کن."
              : payload.error === "INVALID_MEDIA_KIND"
                ? "نوع درخواست عکس معتبر نیست. صفحه را تازه کن و دوباره تلاش کن."
                : "ساخت عکس شروع نشد؛ کمی بعد دوباره تلاش کن.");
        setNotice(message);
        return;
      }
      const { job } = (await created.json()) as { job: { id: string; status?: string } };
      if (job.status !== "succeeded") {
        const run = await authenticatedFetch(`/api/media/jobs/${job.id}/run`, { method: "POST" });
        if (!run.ok) {
          const payload = await run.json().catch(() => ({})) as { error?: string; detail?: string };
          setNotice(payload.detail
            ?? (payload.error === "IMAGE_EDIT_NOT_CONFIGURED" || payload.error === "MEDIA_PROVIDER_NOT_READY"
              ? IMAGE_EDIT_NOT_CONFIGURED_FA
              : "ساخت عکس انجام نشد؛ دوباره تلاش کن."));
          return;
        }
      }
      const listed = await authenticatedFetch(`/api/media/jobs/${job.id}/outputs`);
      if (listed.ok) {
        const payload = (await listed.json()) as { outputs: Output[] };
        setOutputs(payload.outputs ?? []);
        if ((payload.outputs ?? []).length === 0) setNotice("عکسی برنگشت؛ دوباره تلاش کن.");
        else if (editMode) setNotice("عکس ویرایش شد و در فایل‌های من ذخیره شد.");
      }
    } catch {
      setNotice("اتصال قطع شد؛ دوباره تلاش کن.");
    } finally {
      setBusy(false);
    }
  };

  const renderSlot = (key: RefKey, label: string, hint: string, picked: Picked | null, inputRef: React.RefObject<HTMLInputElement | null>) => (
    <div className="member-media-slot">
      <h4>{label}</h4>
      <input ref={inputRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={event => { pick(key, event.target.files?.[0] ?? null); event.target.value = ""; }} />
      <button className="sk-ghost catalog-btn" onClick={() => inputRef.current?.click()}>{picked ? "تغییر عکس" : "انتخاب عکس"}</button>
      <p className="pane-hint">{hint}</p>
      {picked && (
        <figure className="member-media-preview">
          <img src={picked.preview} alt={label} />
          <figcaption>{picked.file.name}</figcaption>
        </figure>
      )}
    </div>
  );

  return (
    <div className="page-view member-media" dir="rtl">
      <div className="card-title-row">
        <div><span className="eyebrow">رسانه</span><h2>ساخت و ویرایش عکس</h2></div>
        <span className="shared-badge"><ImageIcon size={13} /> برای عضو</span>
      </div>
      <p className="panel-lead">
        برای ویرایش عکس، عکس مدل/آدم و عکس لباس/محصول را آپلود کن و بنویس چه تغییری می‌خواهی؛ مثلاً «لباس عکس دوم را تن آدم عکس اول کن».
        برای ساخت عکس تازه، فقط توضیح صحنه را بنویس. نتیجه در فایل‌های تو ذخیره می‌شود.
      </p>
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
            <h3>عکس‌های مرجع برای ویرایش</h3>
            {renderSlot("person", "۱) عکس مدل/آدم", "عکسی که آدم داخلش است.", person, personRef)}
            {renderSlot("product", "۲) عکس لباس/محصول", "عکسی که لباس یا محصول داخلش است.", product, productRef)}
            {refs.length > 0 && editReady && !editReady.ready && (
              <div className="save-notice" role="alert">{editReady.hint ?? IMAGE_EDIT_NOT_CONFIGURED_FA}</div>
            )}
          </div>
        </section>

        <section className="settings-panel">
          <div className="panel-icon gold"><Sparkles size={18} /></div>
          <div className="settings-panel-body">
            <h3>{editMode ? "ویرایش عکس با عکس‌های آپلودی" : "ساخت عکس تازه"}</h3>
            <textarea
              value={prompt}
              onChange={event => setPrompt(event.target.value)}
              rows={3}
              maxLength={2000}
              placeholder="مثلاً: لباس عکس دوم را تن آدم عکس اول کن، پس‌زمینه را عوض کن…"
            />
            {editMode && <p className="settings-message" role="note">حالت ویرایش تصویر تشخیص داده شد؛ درخواست به مدل تصویری قابل ویرایش (image-to-image) فرستاده می‌شود.</p>}
            <button className="sk-primary" onClick={() => void generate()} disabled={busy || (editMode ? false : ready?.ready === false)}>
              {busy ? <Loader2 size={14} className="spin" /> : <Sparkles size={14} />}
              {busy ? (editMode ? "در حال ویرایش…" : "در حال ساخت…") : (editMode ? "ویرایش عکس" : "ساخت عکس")}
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
