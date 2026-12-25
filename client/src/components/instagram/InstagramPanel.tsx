import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Instagram, LockKeyhole, RefreshCw, Send, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { authenticatedFetch } from "@/lib/api";

type Entitlement = {
  allowed: boolean; subscribed: boolean; reason: string; message: string | null;
  planCode: string | null; status: string | null; tokenLimit: number; tokensUsed: number; remaining: number;
};
type Consent = { accepted: boolean; acceptedAt: string | null; warningVersion: string; warningText: string };
type Account = { id: string; username: string | null; displayName: string | null; status: string; active: boolean; connectedAt: string | null; lastError: string | null };
type MediaQuota = { quotaMb: number; usedBytes: number; remainingBytes: number; warningText?: string; maxBytes?: number };
type StatusPayload = { entitlement: Entitlement; consent: Consent; account: Account | null; assistant: { autoPublish: boolean }; media?: MediaQuota };
type ActionCost = { textTokens: number; promptTokens: number; completionTokens: number; imageCount: number; totalTokens: number; calls: number };
type Action = {
  id: string; actionType: string; status: string; title: string | null; caption: string | null;
  targetRef: string | null; scheduledAt: string | null; publishedAt: string | null; error: string | null;
  result: { url?: string | null } | null; cost: ActionCost | null;
};
type PreviewAction = {
  id: string; actionType: string; status: string; title: string | null; caption: string | null;
  scheduledAt: string | null; publishedAt: string | null; error: string | null; url: string | null;
};
type ChatMessage = {
  id: string; role: string; content: string; toolName: string | null; model: string | null;
  totalTokens: number; createdAt: string; actionId: string | null; action: PreviewAction | null;
};
type CostTotals = { promptTokens: number; completionTokens: number; textTokens: number; imageCount: number; totalTokens: number; calls: number };

const FREE_LOCK_MESSAGE = "این بخش برای پلن‌های اشتراکی است";
const ACTION_LABELS: Record<string, string> = {
  post: "پست", story: "استوری", profile_update: "ویرایش پروفایل", comment: "کامنت", dm: "دایرکت", like: "لایک", follow: "فالو",
};
const STATUS_LABELS: Record<string, string> = {
  draft: "پیش‌نویس", queued: "در صف انتشار", scheduled: "زمان‌بندی‌شده", publishing: "در حال انتشار",
  published: "منتشرشده", failed: "ناموفق", needs_review: "نیازمند بررسی",
};

export default function InstagramPanel({ isGuest = false }: { isGuest?: boolean }) {
  const [status, setStatus] = useState<StatusPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [actions, setActions] = useState<Action[]>([]);
  const [totals, setTotals] = useState<CostTotals | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [consentChecked, setConsentChecked] = useState(false);
  const [connectMode, setConnectMode] = useState<"sessionid" | "cookie" | "web">("sessionid");
  const [secretInput, setSecretInput] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [pendingId, setPendingId] = useState("");
  const [challengeCode, setChallengeCode] = useState("");
  const [actionType, setActionType] = useState("post");
  const [title, setTitle] = useState("");
  const [caption, setCaption] = useState("");
  const [targetRef, setTargetRef] = useState("");
  const [scheduledAt, setScheduledAt] = useState("");
  const [mediaName, setMediaName] = useState("");
  const [mediaBase64, setMediaBase64] = useState("");
  const [mediaType, setMediaType] = useState("image/jpeg");
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadChecked, setUploadChecked] = useState(false);
  const [uploadDestination, setUploadDestination] = useState<"feed" | "story">("feed");
  const [uploadTitle, setUploadTitle] = useState("");
  const [uploadCaption, setUploadCaption] = useState("");
  const [uploadDate, setUploadDate] = useState("");
  const [uploadTime, setUploadTime] = useState("");
  const [uploadName, setUploadName] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const uploadRef = useRef<HTMLInputElement>(null);

  const readError = async (response: Response) => {
    const payload = await response.json().catch(() => ({})) as { error?: string; message?: string };
    return payload.message || payload.error || `HTTP_${response.status}`;
  };

  const loadSocial = useCallback(async () => {
    const [statusResponse, actionsResponse, costsResponse, messagesResponse] = await Promise.all([
      authenticatedFetch("/api/instagram/status"),
      authenticatedFetch("/api/instagram/actions"),
      authenticatedFetch("/api/instagram/cost"),
      authenticatedFetch("/api/instagram/assistant/messages"),
    ]);
    if (statusResponse.ok) {
      const payload = await statusResponse.json() as StatusPayload;
      setStatus({ ...payload, assistant: { autoPublish: payload.assistant?.autoPublish === true } });
      setConsentChecked(payload.consent.accepted);
      if (actionsResponse.ok) setActions(((await actionsResponse.json()) as { actions: Action[] }).actions);
      if (costsResponse.ok) setTotals(((await costsResponse.json()) as { totals: CostTotals }).totals);
      if (messagesResponse.ok) setMessages(((await messagesResponse.json()) as { messages: ChatMessage[] }).messages);
    } else if (statusResponse.status === 401) {
      setError("برای استفاده از مدیریت اینستاگرام وارد حساب شو.");
    } else {
      setError(await readError(statusResponse));
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    if (isGuest) { setLoading(false); return; }
    void loadSocial();
  }, [isGuest, loadSocial]);

  const saveConsent = async () => {
    if (!consentChecked) { setError("برای ادامه باید هشدار غیررسمی را تأیید کنی."); return; }
    setBusy(true); setError(null); setNotice("");
    const response = await authenticatedFetch("/api/instagram/consent", {
      method: "POST", body: JSON.stringify({ accepted: true, warningVersion: status?.consent.warningVersion }),
    });
    if (response.ok) { setNotice("هشدار غیررسمی با زمان ثبت شد."); await loadSocial(); }
    else setError(await readError(response));
    setBusy(false);
  };

  const connect = async () => {
    setBusy(true); setError(null); setNotice("");
    let response: Response;
    if (connectMode === "web") {
      response = await authenticatedFetch("/api/instagram/login/start", { method: "POST", body: JSON.stringify({ username, password }) });
    } else {
      response = await authenticatedFetch("/api/instagram/connect", {
        method: "POST",
        body: JSON.stringify(connectMode === "cookie" ? { cookie: secretInput } : { sessionid: secretInput }),
      });
    }
    const payload = await response.json().catch(() => ({})) as { error?: string; message?: string; status?: string; pendingId?: string };
    if (response.ok && payload.status === "challenge" && payload.pendingId) {
      setPendingId(payload.pendingId);
      setNotice("کد تأیید دومرحله‌ای را وارد کن.");
    } else if (response.ok) {
      setSecretInput(""); setPassword(""); setNotice("پیج با موفقیت وصل شد.");
      await loadSocial();
    } else setError(payload.message || payload.error || `HTTP_${response.status}`);
    setBusy(false);
  };

  const submitChallenge = async () => {
    setBusy(true); setError(null);
    const response = await authenticatedFetch("/api/instagram/login/challenge", { method: "POST", body: JSON.stringify({ pendingId, code: challengeCode }) });
    if (response.ok) { setPendingId(""); setChallengeCode(""); setNotice("ورود تأیید شد و پیج وصل شد."); await loadSocial(); }
    else setError(await readError(response));
    setBusy(false);
  };

  const disconnect = async () => {
    setBusy(true); setError(null);
    const response = await authenticatedFetch("/api/instagram/disconnect", { method: "POST", body: "{}" });
    if (response.ok) { setNotice("پیج قطع شد. تاریخچه و گزارش هزینه باقی می‌ماند."); await loadSocial(); }
    else setError(await readError(response));
    setBusy(false);
  };

  const chooseFile = (file?: File) => {
    if (!file) { setMediaBase64(""); setMediaName(""); return; }
    if (file.size > 8 * 1024 * 1024) { setError("حجم تصویر بیشتر از ۸ مگابایت است."); return; }
    const reader = new FileReader();
    reader.onload = () => {
      setMediaBase64(typeof reader.result === "string" ? reader.result : "");
      setMediaType(file.type || "image/jpeg");
      setMediaName(file.name);
    };
    reader.readAsDataURL(file);
  };

  const createAction = async () => {
    setBusy(true); setError(null); setNotice("");
    if ((actionType === "post" || actionType === "story") && !mediaBase64) {
      setError("برای پست یا استوری، فایل تصویر لازم است."); setBusy(false); return;
    }
    const params: Record<string, unknown> = {};
    if (actionType === "profile_update") params.biography = caption;
    const response = await authenticatedFetch("/api/instagram/actions", {
      method: "POST",
      body: JSON.stringify({
        actionType, title: title || undefined, caption: caption || undefined, targetRef: targetRef || undefined,
        scheduledAt: scheduledAt || undefined, mediaBase64: mediaBase64 || undefined, mediaType,
        params,
      }),
    });
    if (response.ok) {
      setTitle(""); setCaption(""); setTargetRef(""); setScheduledAt(""); setMediaBase64(""); setMediaName("");
      if (fileRef.current) fileRef.current.value = "";
      const payload = await response.json() as { action?: Action };
      setNotice(payload.action?.status === "scheduled" ? "کار ساخته و زمان‌بندی شد." : "کار ساخته شد.");
      await loadSocial();
    } else setError(await readError(response));
    setBusy(false);
  };

  const generateImage = async (action: Action) => {
    const prompt = (action.caption || action.title || "").trim();
    if (!prompt) { setError("برای ساخت عکس، اول کپشن یا عنوان کار را بنویس."); return; }
    setBusy(true); setError(null); setNotice("");
    const response = await authenticatedFetch(`/api/instagram/actions/${action.id}/image`, { method: "POST", body: JSON.stringify({ prompt }) });
    const payload = await response.json().catch(() => ({})) as { error?: string; message?: string };
    if (response.ok) setNotice("عکس ساخته شد و در گزارش هزینهٔ همین کار ثبت شد.");
    else setError(payload.message || payload.error || `HTTP_${response.status}`);
    await loadSocial();
    setBusy(false);
  };

  const publish = async (id: string) => {
    setBusy(true); setError(null); setNotice("");
    const response = await authenticatedFetch(`/api/instagram/actions/${id}/publish`, { method: "POST", body: "{}" });
    const payload = await response.json().catch(() => ({})) as { error?: string; message?: string; outcome?: { status?: string; message?: string } };
    if (!response.ok) setError(payload.message || payload.error || `HTTP_${response.status}`);
    else if (payload.outcome?.status === "failed" || payload.outcome?.status === "needs_review") setError(payload.outcome.message || "انتشار کامل نشد.");
    else setNotice("انتشار انجام شد.");
    await loadSocial();
    setBusy(false);
  };

  const saveAutoPublish = async (next: boolean) => {
    setBusy(true); setError(null); setNotice("");
    const response = await authenticatedFetch("/api/instagram/settings", { method: "POST", body: JSON.stringify({ autoPublish: next }) });
    const payload = await response.json().catch(() => ({})) as { autoPublish?: boolean; error?: string; message?: string };
    if (response.ok) {
      const saved = payload.autoPublish === true;
      setStatus(prev => prev ? { ...prev, assistant: { autoPublish: saved } } : prev);
      setNotice(saved ? "انتشار خودکار روشن شد." : "انتشار خودکار خاموش شد.");
    } else setError(payload.message || payload.error || `HTTP_${response.status}`);
    setBusy(false);
  };

  const cancelDraft = async (id: string) => {
    setBusy(true); setError(null); setNotice("");
    const response = await authenticatedFetch(`/api/instagram/actions/${id}`, { method: "DELETE" });
    if (response.ok) setNotice("پیش‌نویس لغو شد.");
    else setError(await readError(response));
    await loadSocial();
    setBusy(false);
  };

  const chooseUploadFile = (file?: File) => {
    if (!file) { setUploadFile(null); setUploadName(""); return; }
    const allowed = ["image/jpeg", "image/png", "image/webp", "video/mp4", "video/quicktime"];
    if (!allowed.includes(file.type || "")) { setError("فقط عکس JPG/PNG/WebP یا ویدیو MP4/MOV قبول می‌شود."); return; }
    if (file.size > 25 * 1024 * 1024) { setError("حجم فایل بیشتر از ۲۵ مگابایت است."); return; }
    setError(null);
    setUploadFile(file);
    setUploadName(file.name);
  };

  // Upload the file first, then schedule it on the server. No model tokens are used.
  const uploadAndSchedule = async () => {
    setError(null); setNotice("");
    if (!uploadChecked) { setError("برای آپلود باید هشدار را تأیید کنی."); return; }
    if (!uploadFile) { setError("اول عکس یا ویدیو را انتخاب کن."); return; }
    if (!uploadDate || !uploadTime) { setError("تاریخ و ساعت انتشار به وقت تهران لازم است."); return; }
    setBusy(true);
    const uploadResponse = await authenticatedFetch("/api/instagram/uploads", {
      method: "POST",
      headers: { "Content-Type": uploadFile.type || "application/octet-stream", "X-File-Name": encodeURIComponent(uploadFile.name) },
      body: uploadFile,
    });
    const uploadPayload = await uploadResponse.json().catch(() => ({})) as { upload?: { id?: string }; error?: string; message?: string };
    if (!uploadResponse.ok || !uploadPayload.upload?.id) {
      setError(uploadPayload.message || uploadPayload.error || `HTTP_${uploadResponse.status}`);
      setBusy(false);
      return;
    }
    const scheduleResponse = await authenticatedFetch("/api/instagram/schedule", {
      method: "POST",
      body: JSON.stringify({
        uploadId: uploadPayload.upload.id, destination: uploadDestination,
        title: uploadTitle || undefined, caption: uploadCaption || undefined,
        scheduledAt: `${uploadDate}T${uploadTime}`,
      }),
    });
    const schedulePayload = await scheduleResponse.json().catch(() => ({})) as { action?: Action; error?: string; message?: string };
    if (scheduleResponse.ok) {
      setNotice(`فایل آپلود شد و برای ${new Date(`${uploadDate}T${uploadTime}:00+03:30`).toLocaleString("fa-IR")} (به وقت تهران) زمان‌بندی شد. فایل بعد از انتشار خودکار پاک می‌شود. این کار صفر توکن مصرف کرد.`);
      setUploadTitle(""); setUploadCaption(""); setUploadDate(""); setUploadTime(""); setUploadFile(null); setUploadName("");
      if (uploadRef.current) uploadRef.current.value = "";
      await loadSocial();
    } else setError(schedulePayload.message || schedulePayload.error || `HTTP_${scheduleResponse.status}`);
    setBusy(false);
  };

  const sendChat = async () => {
    const message = chatInput.trim();
    if (!message || busy) return;
    setBusy(true); setError(null); setNotice(""); setChatInput("");
    const response = await authenticatedFetch("/api/instagram/assistant", { method: "POST", body: JSON.stringify({ message }) });
    const payload = await response.json().catch(() => ({})) as { error?: string; message?: string; reply?: string; usage?: { totalTokens?: number } };
    if (response.ok) {
      setNotice(`پاسخ دستیار آماده شد · ${payload.usage?.totalTokens ?? 0} توکن این نوبت`);
      await loadSocial();
    } else setError(payload.message || payload.error || `HTTP_${response.status}`);
    setBusy(false);
  };

  if (isGuest) {
    return <div className="page-view"><div className="settings-panel"><span className="eyebrow">مدیریت اینستاگرام</span><h2>ورود لازم است</h2><p>برای استفاده از بخش مدیریت اینستاگرام وارد حساب شو.</p></div></div>;
  }
  if (loading) return <div className="page-view"><div className="settings-panel"><p>در حال خواندن وضعیت اینستاگرام…</p></div></div>;
  if (!status) {
    return <div className="page-view"><div className="settings-panel"><h2>مدیریت اینستاگرام</h2><p role="alert">{error || "وضعیت خوانده نشد."}</p><Button onClick={() => void loadSocial()}>تلاش دوباره</Button></div></div>;
  }
  if (!status.entitlement.allowed) {
    return <div className="page-view">
      <div className="settings-panel" role="alert">
        <div className="card-title-row"><div><span className="eyebrow">مدیریت اینستاگرام</span><h2>{FREE_LOCK_MESSAGE}</h2></div><LockKeyhole size={22} /></div>
        <p>{status.entitlement.reason === "TOKEN_LIMIT_REACHED" || status.entitlement.reason === "EXPIRED" ? (status.entitlement.message ?? FREE_LOCK_MESSAGE) : FREE_LOCK_MESSAGE}</p>
        <p>این بخش فقط برای کاربرانی باز است که پلن اشتراکی فعال با توکن دارند.</p>
      </div>
    </div>;
  }

  const account = status.account;
  const mediaQuota = status.media ?? { quotaMb: 100, usedBytes: 0, remainingBytes: 100 * 1024 * 1024 };
  const mb = (bytes: number) => (bytes / (1024 * 1024)).toLocaleString("fa-IR", { maximumFractionDigits: 1 });
  const visibleMessages = messages.slice(-30);
  const pendingDrafts: Record<string, PreviewAction[]> = {};
  let draftQueue: PreviewAction[] = [];
  for (const message of visibleMessages) {
    if (message.role === "user") { draftQueue = []; continue; }
    if (message.role === "tool" && (message.toolName === "create_post" || message.toolName === "create_story") && message.action) {
      if (!draftQueue.some(item => item.id === message.action!.id)) draftQueue.push(message.action);
      continue;
    }
    if (message.role === "assistant" && message.content.trim() && draftQueue.length > 0) {
      pendingDrafts[message.id] = draftQueue;
      draftQueue = [];
    }
  }
  return <div className="page-view">
    <div className="section-heading"><div><span className="eyebrow">اتصال غیررسمی · با مسئولیت خودت</span><h1>مدیریت اینستاگرام</h1><p>ساخت و انتشار پست و استوری، حافظهٔ پیوستهٔ دستیار، زمان‌بندی سمت سرور و گزارش واقعی مصرف.</p></div><Button variant="outline" onClick={() => void loadSocial()} disabled={busy}><RefreshCw size={15} />به‌روزرسانی</Button></div>
    {error && <div className="save-notice" role="alert">{error}</div>}
    {notice && <div className="save-notice">{notice}</div>}

    <div className="admin-panel">
      <div className="card-title-row"><div><span className="eyebrow">پلن اشتراکی</span><h2>{status.entitlement.planCode ?? "پلن فعال"}</h2></div><span className="status-pill">{status.entitlement.tokenLimit - status.entitlement.tokensUsed} توکن باقی‌مانده</span></div>
      <p>{status.entitlement.tokensUsed} از {status.entitlement.tokenLimit} توکن مصرف شده است.</p>
    </div>

    <div className="admin-panel">
      <div className="card-title-row"><div><span className="eyebrow">هشدار غیررسمی</span><h2>تأیید اجباری پیش از اتصال</h2></div><ShieldAlert size={20} /></div>
      <p><AlertTriangle size={15} /> {status.consent.warningText}</p>
      {status.consent.accepted ? <p>هشدار در {new Date(status.consent.acceptedAt || "").toLocaleString("fa-IR")} تأیید شده است.</p> : <>
        <label className="switch-line"><input type="checkbox" checked={consentChecked} onChange={e => setConsentChecked(e.target.checked)} />هشدار را خواندم و مسئولیت اتصال غیررسمی را می‌پذیرم.</label>
        <Button onClick={() => void saveConsent()} disabled={busy || !consentChecked}>ثبت تأیید با زمان</Button>
      </>}
    </div>

    {status.consent.accepted && (!account || !account.active) && <div className="admin-panel">
      <div className="card-title-row"><div><span className="eyebrow">اتصال پیج</span><h2>sessionid، کوکی یا ورود وب</h2></div><Instagram size={20} /></div>
      <p>هر عضو فقط یک پیج فعال دارد؛ برای تعویض، اول پیج قبلی را قطع کن. sessionid یا کوکی هرگز در پاسخ‌ها و لاگ‌ها برنمی‌گردد.</p>
      <div className="admin-tabs">
        <button className={connectMode === "sessionid" ? "active" : ""} onClick={() => setConnectMode("sessionid")}>sessionid</button>
        <button className={connectMode === "cookie" ? "active" : ""} onClick={() => setConnectMode("cookie")}>کوکی</button>
        <button className={connectMode === "web" ? "active" : ""} onClick={() => setConnectMode("web")}>ورود وب</button>
      </div>
      {connectMode === "web" ? <>
        <input placeholder="نام کاربری اینستاگرام" value={username} onChange={e => setUsername(e.target.value)} />
        <input type="password" placeholder="رمز عبور (فقط برای همین درخواست؛ ذخیره نمی‌شود)" value={password} onChange={e => setPassword(e.target.value)} />
      </> : <input type={connectMode === "cookie" ? "text" : "password"} placeholder={connectMode === "cookie" ? "کوکی کامل مرورگر (شامل sessionid=...)" : "sessionid"} value={secretInput} onChange={e => setSecretInput(e.target.value)} autoComplete="off" />}
      <div className="form-actions"><Button onClick={() => void connect()} disabled={busy}>{connectMode === "web" ? "ورود به اینستاگرام" : "اتصال پیج"}</Button></div>
      {pendingId && <div className="auth-form"><p>کد تأیید دومرحله‌ای را وارد کن:</p><input value={challengeCode} onChange={e => setChallengeCode(e.target.value)} /><Button onClick={() => void submitChallenge()} disabled={busy || !challengeCode.trim()}>تأیید کد</Button></div>}
    </div>}

    {account && account.active && <div className="admin-panel">
      <div className="card-title-row"><div><span className="eyebrow">پیج فعال</span><h2>@{account.username ?? account.id}</h2><small>{account.displayName ?? ""} · وضعیت: {account.status === "connected" ? "وصل" : account.status === "session_expired" ? "سشن تمام شده" : account.status}</small></div><Button variant="outline" onClick={() => void disconnect()} disabled={busy}>قطع پیج</Button></div>
      {account.status === "session_expired" && <p role="alert">سشن تمام شده، دوباره وصل کن</p>}
      {account.lastError && account.status !== "session_expired" && <p role="alert">{account.lastError}</p>}
    </div>}

    {account && account.active && <>
      <div className="admin-panel">
        <div className="card-title-row"><div><span className="eyebrow">دستیار با حافظهٔ پیوسته</span><h2>پیشنهاد بعدی را از وضعیت فعلی بده</h2></div><Send size={18} /></div>
        <p>دستیار اول وضعیت پیج را می‌خواند: پست‌های منتشرشده، پیش‌نویس‌ها، کارهای نیمه‌کاره، زمان‌بندی‌ها و آخرین پیشنهادها. فقط مدل اول مسیریابی با پشتیبانی ابزار استفاده می‌شود.</p>
        <label className="switch-line"><input type="checkbox" checked={status.assistant.autoPublish} onChange={e => void saveAutoPublish(e.target.checked)} disabled={busy} />انتشار خودکار توسط دستیار</label>
        <p>{status.assistant.autoPublish ? "روشن: دستیار با درخواست تو خودش تا انتشار انجام می‌دهد." : "خاموش: دستیار فقط پیش‌نویس می‌سازد و انتشار با دکمهٔ «تأیید و انتشار» انجام می‌شود."}</p>
        <div className="rule-list">{visibleMessages.length === 0 ? <p>هنوز پیامی نیست. مثلاً بنویس: «وضعیت پیج را بگو و پیشنهاد بده».</p> : visibleMessages.map(message => <Fragment key={message.id}>
          <div><strong>{message.role === "user" ? "تو" : message.role === "assistant" ? "دستیار" : "ابزار"}:</strong> {message.role === "tool" ? `نتیجهٔ ${message.toolName ?? "ابزار"}` : message.content}</div>
          {(pendingDrafts[message.id] ?? []).filter(draft => ["draft", "queued", "scheduled"].includes(draft.status)).map(draft => <section className="approval-card" key={draft.id}>
            <h3>{ACTION_LABELS[draft.actionType] ?? draft.actionType}{draft.title ? ` · ${draft.title}` : ""}</h3>
            {draft.caption && <p>{draft.caption}</p>}
            <small>{draft.scheduledAt ? new Date(draft.scheduledAt).toLocaleString("fa-IR") : "فوری"}</small>
            <p style={{ display: "flex", gap: "8px", marginTop: "4px" }}>
              <Button size="sm" onClick={() => void publish(draft.id)} disabled={busy}>تأیید و انتشار</Button>
              <Button size="sm" variant="outline" onClick={() => void cancelDraft(draft.id)} disabled={busy}>لغو</Button>
            </p>
          </section>)}
        </Fragment>)}</div>
        <div className="auth-form"><textarea placeholder="مثلاً: وضعیت پیج را بخوان و بپرس می‌خواهی الان پست بگذاری؟" value={chatInput} onChange={e => setChatInput(e.target.value)} rows={3} /><Button onClick={() => void sendChat()} disabled={busy || !chatInput.trim()}>ارسال به دستیار</Button></div>
      </div>

      <div className="admin-panel">
        <div className="card-title-row"><div><span className="eyebrow">آپلود فایل و زمان‌بندی انتشار</span><h2>عکس یا ویدیو را برای فید یا استوری زمان‌بندی کن</h2></div><Instagram size={18} /></div>
        <p>سهمیهٔ حجمی تو: <strong>{mb(mediaQuota.usedBytes)}</strong> مصرف‌شده از <strong>{mediaQuota.quotaMb.toLocaleString("fa-IR")}</strong> مگابایت · باقی‌مانده: {mb(mediaQuota.remainingBytes)} مگابایت. برای حجم بیشتر، حجم اضافه را از پنل مدیر بگیر.</p>
        <div className="warning-card">
          <p><AlertTriangle size={15} /> {mediaQuota.warningText || "فایل آپلودشده فقط تا لحظهٔ انتشار روی سرور نگه داشته می‌شود و بعد از انتشار خودکار پاک می‌شود. آپلود و زمان‌بندی هیچ توکنی مصرف نمی‌کند. مسئولیت محتوا و حق نشر با خودت است."}</p>
          <label className="switch-line"><input type="checkbox" checked={uploadChecked} onChange={e => setUploadChecked(e.target.checked)} />این هشدار را خواندم و تأیید می‌کنم.</label>
        </div>
        <div className="auth-form">
          <label>فایل عکس یا ویدیو (حداکثر ۲۵ مگابایت):<input ref={uploadRef} type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime" onChange={e => chooseUploadFile(e.target.files?.[0])} disabled={!uploadChecked} /></label>
          {uploadName && <small>فایل انتخابی: {uploadName}</small>}
          <label>مقصد انتشار:<select value={uploadDestination} onChange={e => setUploadDestination(e.target.value === "story" ? "story" : "feed")}><option value="feed">فید (پست)</option><option value="story">استوری</option></select></label>
          {uploadDestination === "feed" && <input placeholder="عنوان پست (اختیاری)" value={uploadTitle} onChange={e => setUploadTitle(e.target.value)} />}
          <textarea placeholder="کپشن" value={uploadCaption} onChange={e => setUploadCaption(e.target.value)} rows={3} />
          <label>تاریخ انتشار (به وقت تهران):<input type="date" value={uploadDate} onChange={e => setUploadDate(e.target.value)} /></label>
          <label>ساعت انتشار (به وقت تهران):<input type="time" value={uploadTime} onChange={e => setUploadTime(e.target.value)} /></label>
          <Button onClick={() => void uploadAndSchedule()} disabled={busy || !uploadChecked || !uploadFile}>آپلود و زمان‌بندی انتشار</Button>
          <small>انتشار با کرون دقیقه‌ای سرور انجام می‌شود؛ صفحهٔ تو لازم نیست باز بماند. زمان‌بندی به وقت تهران است.</small>
        </div>
      </div>

      <div className="admin-panel">
        <div className="card-title-row"><div><span className="eyebrow">ساخت و انتشار</span><h2>پست، استوری، پروفایل، کامنت، دایرکت، لایک و فالو</h2></div><Instagram size={18} /></div>
        <div className="auth-form">
          <select value={actionType} onChange={e => setActionType(e.target.value)}>{Object.entries(ACTION_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
          {(actionType === "post" || actionType === "story") && <>
            <input placeholder="عنوان (اختیاری)" value={title} onChange={e => setTitle(e.target.value)} />
            <input ref={fileRef} type="file" accept="image/*" onChange={e => chooseFile(e.target.files?.[0])} />
            {mediaName && <small>فایل انتخابی: {mediaName}</small>}
          </>}
          <textarea placeholder={actionType === "profile_update" ? "بیوگرافی جدید" : actionType === "comment" || actionType === "dm" ? "متن" : "کپشن"} value={caption} onChange={e => setCaption(e.target.value)} rows={3} />
          {["comment", "dm", "like", "follow"].includes(actionType) && <input placeholder={actionType === "comment" || actionType === "like" ? "شناسهٔ پست (media id)" : "شناسهٔ کاربر (user id)"} value={targetRef} onChange={e => setTargetRef(e.target.value)} />}
          <input type="datetime-local" value={scheduledAt} onChange={e => setScheduledAt(e.target.value)} title="زمان‌بندی به وقت تهران" />
          <Button onClick={() => void createAction()} disabled={busy}>{scheduledAt ? "ساخت و زمان‌بندی" : "ساخت پیش‌نویس"}</Button>
        </div>
      </div>

      <div className="admin-panel">
        <div className="card-title-row"><div><span className="eyebrow">تاریخچه و هزینهٔ واقعی</span><h2>کارها</h2></div><span>{totals ? `${totals.totalTokens} توکن متن · ${totals.imageCount} عکس` : ""}</span></div>
        {actions.length === 0 ? <p>هنوز کاری ثبت نشده است.</p> : <div className="catalog-table">{actions.map(action => <div className="catalog-row" key={action.id}>
          <div className="catalog-row-main">
            <strong>{ACTION_LABELS[action.actionType] ?? action.actionType} · {action.title || action.caption || action.targetRef || "بدون عنوان"}</strong>
            <small>وضعیت: {STATUS_LABELS[action.status] ?? action.status}{action.scheduledAt ? ` · زمان: ${new Date(action.scheduledAt).toLocaleString("fa-IR")}` : ""}{action.cost ? ` · ${action.cost.textTokens} توکن متن · ${action.cost.imageCount} عکس` : ""}{action.error ? ` · خطا: ${action.error}` : ""}</small>
          </div>
          {action.status !== "published" && action.status !== "publishing" && <div className="row-actions"><Button size="sm" variant="outline" onClick={() => void generateImage(action)} disabled={busy}>ساخت عکس</Button><Button size="sm" variant="outline" onClick={() => void publish(action.id)} disabled={busy}>انتشار فوری</Button></div>}
        </div>)}</div>}
        <p>قیمت‌گذاری بعداً انجام می‌شود؛ اعداد بالا مصرف واقعی توکن متن و تعداد عکس هر کار است.</p>
      </div>
    </>}
  </div>;
}
