import { useEffect, useMemo, useState } from "react";
import {
  FolderKanban, Files, Inbox, WalletCards, MessageSquare,
  Settings2, LogOut, LayoutDashboard, ChevronDown, Menu, X,
  Languages, CircleDot, ArrowUpRight, MoreHorizontal,
} from "lucide-react";
<<<<<<< HEAD
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { authenticatedFetch } from "@/lib/api";
import ChatWorkspace from "@/components/chat/ChatWorkspace";
=======
import { LanguageContext } from "@/contexts/LanguageContext";
import { tr, languageLabels, type Language } from "@/lib/i18n";
import UnifiedStudio from "@/components/studio/UnifiedStudio";
>>>>>>> 9081800 (Apply Unified Studio, Dark Theme, and Views)

// ──────────────────────────────────────────────────────────────────────────────
// VIEW IMPORTS — کامپوننت‌های زیر را از Home.tsx قدیمی به این مسیرها cut کن.
// تا زمان انتقال، stub موقت نمایش می‌دهد.
// ──────────────────────────────────────────────────────────────────────────────
let WorkspacesView: React.ComponentType, FilesView: React.ComponentType,
    InboxView: React.ComponentType, UsageView: React.ComponentType,
    AdminView: React.ComponentType,
    SettingsView: React.ComponentType<{ language: Language; onLanguageChange: (l: Language) => void }>;

function Stub({ name }: { name: string }) {
  return (
    <div className="sk-empty" style={{ marginTop: 40 }}>
      <span style={{ fontSize: 13 }}>
        کامپوننت <code>{name}</code> را از <code>Home.tsx</code> قدیمی به{" "}
        <code>client/src/components/views/{name}.tsx</code> منتقل کن.
      </span>
    </div>
  );
}

try { WorkspacesView = require("@/components/views/WorkspacesView").default; } catch { WorkspacesView = () => <Stub name="WorkspacesView" />; }
try { FilesView      = require("@/components/views/FilesView").default;      } catch { FilesView      = () => <Stub name="FilesView" />; }
try { InboxView      = require("@/components/views/InboxView").default;      } catch { InboxView      = () => <Stub name="InboxView" />; }
try { UsageView      = require("@/components/views/UsageView").default;      } catch { UsageView      = () => <Stub name="UsageView" />; }
try { AdminView      = require("@/components/views/AdminView").default;      } catch { AdminView      = () => <Stub name="AdminView" />; }
try { SettingsView   = require("@/components/views/SettingsView").default;   } catch { SettingsView   = ({ language }) => <Stub name={`SettingsView (${language})`} />; }

// ──────────────────────────────────────────────────────────────────────────────
type ViewKey = "studio" | "workspaces" | "files" | "inbox" | "usage" | "admin" | "settings";

const navItems: Array<{ key: ViewKey; icon: typeof MessageSquare; fa: string; en: string; tr: string }> = [
  { key: "studio",     icon: MessageSquare, fa: "استودیو",       en: "Studio",   tr: "Stüdyo" },
  { key: "workspaces", icon: FolderKanban,  fa: "پروژه‌ها",      en: "Projects", tr: "Projeler" },
  { key: "files",      icon: Files,         fa: "فایل‌ها",       en: "Files",    tr: "Dosyalar" },
  { key: "inbox",      icon: Inbox,         fa: "صندوق پیام",    en: "Inbox",    tr: "Gelen kutusu" },
  { key: "usage",      icon: WalletCards,   fa: "اعتبار و مصرف", en: "Usage",    tr: "Kullanım" },
];

function getLabel(item: { fa: string; en: string; tr: string }, language: Language) {
  return language === "en" ? item.en : language === "tr" ? item.tr : item.fa;
}

export default function Home({
  isAdmin = false,
  onSignOut,
}: {
  isAdmin?: boolean;
  onSignOut: () => void;
}) {
  const [language, setLanguage] = useState<Language>(
    () => (localStorage.getItem("sk-language") as Language) || "fa"
  );
<<<<<<< HEAD
}

function MetricCard({ label, value, detail, tone = "neutral", icon: Icon }: { label: string; value: string; detail: string; tone?: string; icon: typeof Activity }) {
  return (
    <div className={`metric-card metric-${tone}`}>
      <div className="metric-top"><span>{label}</span><span className="metric-icon"><Icon size={16} /></span></div>
      <strong>{value}</strong>
      <small>{detail}</small>
    </div>
  );
}

function ChatView({ language }: { language: Language; onOpenSettings: () => void }) {
  return <ChatWorkspace language={language} />;
}

function MessageBubble({ message }: { message: Message }) {
  const language = useUiLanguage();
  const isUser = message.role === "user";
  const isSystem = message.role === "system";
  return <div className={`message-row ${isUser ? "message-user" : isSystem ? "message-system" : ""}`}><div className={`message-avatar ${isUser ? "avatar-user" : isSystem ? "avatar-system" : "avatar-assistant"}`}>{isUser ? <UserRound size={15} /> : isSystem ? <Shield size={15} /> : <Bot size={16} />}</div><div className="message-content"><div className="message-meta"><strong>{isUser ? tr("user", language) : isSystem ? tr("executionGuard", language) : tr("assistant", language)}</strong><span>{message.time}</span>{message.status && <StatusPill status="disabled" label={message.status} />}</div><div className="message-bubble">{message.text}</div>{!isUser && !isSystem && <div className="message-actions"><button><Copy size={13} /> {tr("copy", language)}</button><button><RefreshCw size={13} /> {tr("continue", language)}</button></div>}</div></div>;
}

function ApprovalModal({ onClose }: { onClose: () => void }) {
  const language = useUiLanguage();
  return <div className="modal-backdrop" role="dialog" aria-modal="true"><div className="approval-modal"><button className="modal-close" onClick={onClose}><X size={18} /></button><div className="modal-icon"><ShieldCheck size={22} /></div><span className="eyebrow">{tr("approvalCard", language)}</span><h2>{tr("connectGithub", language)}</h2><p>این اقدام می‌تواند دسترسی خواندن وضعیت Git و ارسال تغییرات پیشنهادی را ایجاد کند. تا انتخاب حساب و scope، هیچ اتصال واقعی ساخته نمی‌شود.</p><div className="approval-summary"><div><span>{tr("scope", language)}</span><strong>فضای کاری: اتاق فرمان SK</strong></div><div><span>{tr("impact", language)}</span><strong>دسترسی به یک مخزن خصوصی</strong></div><div><span>{tr("currentStatus", language)}</span><strong className="text-coral">{tr("noCredential", language)}</strong></div></div><div className="modal-actions"><Button variant="outline" onClick={onClose}>{tr("later", language)}</Button><Button disabled>{tr("approveContinue", language)}</Button></div></div></div>;
}

function WorkspacesView() {
  const language = useUiLanguage();
  const [workspaces, setWorkspaces] = useState<Array<{ id: string; name: string; slug: string; description: string | null }>>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const load = async () => { const response = await authenticatedFetch("/api/workspaces"); if (response.ok) { const payload = await response.json() as { workspaces: typeof workspaces }; setWorkspaces(payload.workspaces); } };
  useEffect(() => { void load(); }, []);
  const create = async () => { const trimmed = name.trim(); if (!trimmed) return; const response = await authenticatedFetch("/api/workspaces", { method: "POST", body: JSON.stringify({ name: trimmed, slug: trimmed, description }) }); if (response.ok) { setName(""); setDescription(""); setShowCreate(false); await load(); } };
  return <div className="page-view"><SectionHeading eyebrow="فضای شخصی" title="workspaceها" description="هر پروژه، فایل و دستور پایدار خودش را دارد؛ خروجی‌ها بین اعضا و پروژه‌ها نشت نمی‌کنند." action={<Button onClick={() => setShowCreate((value) => !value)}><Plus size={16} /> {tr("newWorkspace", language)}</Button>} />{showCreate && <div className="settings-panel"><div><h2>{tr("newWorkspace", language)}</h2><p>{tr("workspaceHint", language)}</p></div><div className="auth-form"><input placeholder={tr("workspaceName", language)} value={name} onChange={(event) => setName(event.target.value)} /><input placeholder={tr("shortDescription", language)} value={description} onChange={(event) => setDescription(event.target.value)} /><Button onClick={create} disabled={!name.trim()}>{tr("createWorkspace", language)}</Button></div></div>}<div className="workspace-grid">{workspaces.map((workspace, index) => <div className="workspace-card" key={workspace.id}><div className={`workspace-cover ${["coral", "mint", "gold", "violet"][index % 4]}`}><div className="cover-grid" /><div className="workspace-cover-top"><span className="workspace-tag">PRIVATE</span><MoreHorizontal size={17} /></div><div className="cover-icon"><FolderKanban size={22} /></div></div><div className="workspace-card-body"><div className="workspace-card-title"><div><h3>{workspace.name}</h3><span>{workspace.slug}</span></div><StatusPill status="ready" label="خصوصی" /></div><p>{workspace.description || tr("noDescription", language)}</p><div className="workspace-card-meta"><span><Files size={14} /> {tr("privateApiFiles", language)}</span><span><GitBranch size={14} /> {tr("noRemote", language)}</span></div><div className="workspace-card-foot"><button className="text-link">{tr("open", language)} <ArrowUpRight size={14} /></button><span>{tr("currentOwner", language)}</span></div></div></div>)}</div>{workspaces.length === 0 && <div className="empty-note"><div className="note-icon"><ShieldCheck size={18} /></div><div><strong>{tr("noWorkspace", language)}</strong><p>{tr("workspaceStored", language)}</p></div></div>}</div>;
}

function FilesView() {
  const language = useUiLanguage();
  const [files, setFiles] = useState<Array<{ id: string; object_key: string; original_name: string; mime_type: string; size_bytes: number; created_at: string }>>([]);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const load = async () => { if (!supabase) return; const { data } = await supabase.from("files").select("id,object_key,original_name,mime_type,size_bytes,created_at").order("created_at", { ascending: false }).limit(100); setFiles(data ?? []); };
  useEffect(() => { void load(); }, []);
  const upload = async (file?: File) => {
    if (!file || !supabase) return;
    setBusy(true);
    try {
      // 1) ask the server for a one-time signed upload URL (it checks size, type and quota)
      const type = file.type || "application/octet-stream";
      const issued = await authenticatedFetch("/api/v1/files/upload-url", { method: "POST", body: JSON.stringify({ name: file.name, type, size: file.size }) });
      if (!issued.ok) throw new Error(((await issued.json().catch(() => ({}))) as { error?: string }).error ?? "UPLOAD_URL_FAILED");
      const ticket = (await issued.json()) as { path: string; token: string };
      // 2) the browser sends the bytes straight to Supabase Storage (they never pass through the Worker)
      const uploaded = await supabase.storage.from("sk-private-files").uploadToSignedUrl(ticket.path, ticket.token, file, { contentType: type });
      if (uploaded.error) throw uploaded.error;
      // 3) the server verifies the stored object and records its metadata
      const recorded = await authenticatedFetch("/api/v1/files", { method: "POST", body: JSON.stringify({ path: ticket.path, name: file.name, type, size: file.size }) });
      if (!recorded.ok) throw new Error(((await recorded.json().catch(() => ({}))) as { error?: string }).error ?? "FILE_RECORD_FAILED");
      await load();
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const download = async (objectKey: string) => { if (!supabase) return; const { data } = await supabase.storage.from("sk-private-files").createSignedUrl(objectKey, 300); if (data?.signedUrl) window.open(data.signedUrl, "_blank", "noopener,noreferrer"); };
  return <div className="page-view"><input ref={inputRef} type="file" hidden onChange={(event) => void upload(event.target.files?.[0])} /><SectionHeading eyebrow="محتوای خصوصی" title="فایل‌ها و رسانه‌ها" description="فایل‌ها در bucket خصوصی Supabase و با مسیر مالک ذخیره می‌شوند. ZIP ناشناخته در backend اصلی extract یا اجرا نمی‌شود." action={<Button onClick={() => inputRef.current?.click()} disabled={busy}><UploadCloud size={16} /> {busy ? "در حال بارگذاری…" : "بارگذاری فایل"}</Button>} /><div className="file-toolbar"><div className="search-box"><Search size={16} /><input placeholder={tr("searchFiles", language)} /></div><div className="filter-chip"><SlidersHorizontal size={15} /> {tr("allTypes", language)} <ChevronDown size={14} /></div><StatusPill status="private" label={tr("privateContent", language)} /></div><div className="file-table"><div className="file-row file-header"><span>{tr("fileName", language)}</span><span>{tr("type", language)}</span><span>{tr("size", language)}</span><span>{tr("lastChange", language)}</span><span /></div>{files.map((file) => <div className="file-row" key={file.id}><div className="file-name"><span className="file-icon mint"><FileText size={17} /></span><div><strong>{file.original_name}</strong><small>{file.mime_type}</small></div></div><span>{file.mime_type.split("/")[0]}</span><span>{(Number(file.size_bytes) / 1024).toFixed(1)} KB</span><span>{new Date(file.created_at).toLocaleDateString("fa-IR")}</span><div className="row-actions"><button onClick={() => void download(file.object_key)} aria-label={tr("download", language)}><Download size={15} /></button><button aria-label={tr("options", language)}><MoreHorizontal size={15} /></button></div></div>)}</div>{files.length === 0 && <div className="storage-card"><div><span className="eyebrow">{tr("storage", language)}</span><strong>{tr("noFiles", language)}</strong><p>{tr("fileHint", language)}</p></div><Database size={30} /></div>}</div>;
}

function InboxView() {
  const language = useUiLanguage();
  const [selected, setSelected] = useState<string>();
  const [inbox, setInbox] = useState<Array<{ id: string; title: string; body: string; sender_kind: string; read_at: string | null; created_at: string }>>([]);
  useEffect(() => { void authenticatedFetch("/api/inbox").then(async (response) => { if (response.ok) { const payload = await response.json() as { messages: typeof inbox }; setInbox(payload.messages); setSelected(payload.messages[0]?.id); } }); }, []);
  const current = inbox.find((item) => item.id === selected) || inbox[0];
  return <div className="page-view"><SectionHeading eyebrow="ارتباط مستقیم" title="صندوق پیام" description="پیام‌های مدیر از پاسخ‌های دستیار جدا هستند و وضعیت خوانده‌شدنشان ثبت می‌شود." action={<Button variant="outline"><Archive size={16} /> {tr("archived", language)}</Button>} />{!current ? <div className="empty-note"><div className="note-icon"><Inbox size={18} /></div><div><strong>{tr("emptyInbox", language)}</strong><p>{tr("emptyInboxHint", language)}</p></div></div> : <div className="inbox-layout"><div className="inbox-list">{inbox.map((item) => <button className={`inbox-item ${selected === item.id ? "selected" : ""}`} onClick={() => { setSelected(item.id); if (!item.read_at) void authenticatedFetch(`/api/inbox/${item.id}/read`, { method: "POST" }); }} key={item.id}><div className="inbox-item-top"><span className="message-type">{item.sender_kind === "admin" ? <ShieldCheck size={14} /> : <Bot size={14} />}{item.sender_kind === "admin" ? tr("adminMessage", language) : tr("system", language)}</span>{!item.read_at && <span className="unread-dot" />}</div><strong>{item.title}</strong><small>{new Date(item.created_at).toLocaleString("fa-IR")}</small><p>{item.body}</p></button>)}</div><div className="inbox-detail"><div className="detail-head"><div><span className="eyebrow">{current.sender_kind === "admin" ? tr("adminMessage", language) : tr("system", language)}</span><h2>{current.title}</h2></div><StatusPill status={current.read_at ? "done" : "waiting"} label={current.read_at ? tr("read", language) : tr("unread", language)} /></div><div className="detail-body"><p>{current.body}</p><div className="detail-note"><LockKeyhole size={16} /><span>{tr("privateMessage", language)}</span></div></div><div className="reply-box"><textarea placeholder={tr("replyDisabled", language)} disabled /><Button size="sm" disabled>{tr("reply", language)} <Send size={14} /></Button></div></div></div>}</div>;
}

function UsageView() {
  const language = useUiLanguage();
  const [balance, setBalance] = useState<number | null>(null);
  const [entries, setEntries] = useState<Array<{ id: string; kind: string; amount: number; note: string | null; created_at: string }>>([]);
  const [orders, setOrders] = useState<Array<{ id: string; status: string; package_code: string; created_at: string }>>([]);
  useEffect(() => { void Promise.all([authenticatedFetch("/api/usage"), authenticatedFetch("/api/orders")]).then(async ([usageResponse, ordersResponse]) => { if (usageResponse.ok) { const payload = await usageResponse.json() as { balance: number; entries: typeof entries }; setBalance(payload.balance); setEntries(payload.entries); } if (ordersResponse.ok) { const payload = await ordersResponse.json() as { orders: typeof orders }; setOrders(payload.orders); } }); }, []);
  return <div className="page-view"><SectionHeading eyebrow="دفترکل شفاف" title="اعتبار و مصرف" description="مقدار سهمیه تا تعیین مدیر حدس زده نمی‌شود؛ این صفحه فقط وضعیت ثبت‌شده را نشان می‌دهد." action={<Button variant="outline" disabled><CreditCard size={16} />{tr("cart", language)}</Button>} /><div className="metrics-grid"><MetricCard icon={Zap} label="اعتبار قابل استفاده" value={balance === null ? "در حال بارگذاری" : balance.toLocaleString("fa-IR")} detail={balance === null ? "در انتظار دادهٔ Supabase" : "بر اساس جمع دفترکل"} tone="coral" /><MetricCard icon={Activity} label="رکوردهای مصرف" value={entries.length.toLocaleString("fa-IR")} detail="ثبت‌شده در دفترکل" tone="mint" /><MetricCard icon={Clock3} label="سفارش‌های در انتظار" value={orders.filter((order) => order.status === "pending").length.toLocaleString("fa-IR")} detail="تأیید دستی مدیر" tone="gold" /></div><div className="usage-layout"><div className="ledger-card"><div className="card-title-row"><div><span className="eyebrow">{tr("ledger", language)}</span><h2>{tr("creditHistory", language)}</h2></div><Button variant="ghost" size="sm" disabled><Download size={15} /> دریافت</Button></div>{entries.length === 0 ? <div className="ledger-empty"><div className="ledger-orbit"><WalletCards size={23} /></div><strong>{tr("noLedger", language)}</strong><p>{tr("ledgerHint", language)}</p></div> : <div className="rule-list">{entries.map((entry) => <div key={entry.id}><Check size={14} />{entry.kind} · {Number(entry.amount).toLocaleString("fa-IR")} · {new Date(entry.created_at).toLocaleDateString("fa-IR")}</div>)}</div>}</div><div className="warning-card"><div className="warning-icon"><AlertTriangle size={18} /></div><div><strong>{tr("orders", language)}</strong>{orders.length === 0 ? <p>{tr("noOrders", language)}</p> : <div className="rule-list">{orders.slice(0, 5).map((order) => <div key={order.id}><Clock3 size={14} />{order.package_code} · {order.status === "pending" ? tr("pending", language) : order.status === "paid" ? tr("completed", language) : (language === "en" ? "Rejected" : language === "tr" ? "Reddedildi" : "ردشده")}</div>)}</div>}<p>{tr("paymentNotConfigured", language)}</p></div></div></div></div>;
}


function AdminAiProfile() {
  const language = useUiLanguage();
  const text = (fa: string, en: string, trText: string) => language === "en" ? en : language === "tr" ? trText : fa;
  const [profile, setProfile] = useState({ assistantName: "دستیار هوشمند SK", systemPrompt: "", responseStyle: "balanced", languagePolicy: "user-language", enabledTools: [] as string[] });
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { void authenticatedFetch("/api/admin/ai-profile").then(async r => { if (r.ok) { const p = (await r.json() as { profile: any }).profile; if (p) setProfile({ assistantName: p.assistant_name ?? "دستیار هوشمند SK", systemPrompt: p.system_prompt ?? "", responseStyle: p.response_style ?? "balanced", languagePolicy: p.language_policy ?? "user-language", enabledTools: Array.isArray(p.enabled_tools) ? p.enabled_tools : [] }); } }); }, []);
  const save = async () => { setBusy(true); const r = await authenticatedFetch("/api/admin/ai-profile", { method: "PUT", body: JSON.stringify(profile) }); setNotice(r.ok ? text("پروفایل شخصیت ذخیره شد.", "شخصیت هوش مصنوعی profile saved.", "Yapay zeka kişilik profili kaydedildi.") : text("ذخیره انجام نشد.", "Save failed.", "Kaydetme başarısız.")); setBusy(false); };
  const tools = ["chat", "coding", "workspace_read", "workspace_write", "terminal", "web_search", "media_generation"];
  return <div className="admin-grid single-wide"><div className="admin-panel ai-profile-panel"><div className="card-title-row"><div><span className="eyebrow">شخصیت هوش مصنوعی</span><h2>{text("شخصیت و کارکرد دستیار", "شخصیت هوش مصنوعی and behavior", "Yapay zeka kişiliği ve davranışı")}</h2></div><Wand2 size={19} /></div><p className="panel-lead">{text("این تنظیمات مستقل از تنظیمات عمومی عضو است و فقط برای اجرای دستیار در پنل اعمال می‌شود.", "These controls are separate from member settings and apply only to the assistant runtime.", "Bu ayarlar üye ayarlarından ayrıdır ve yalnızca asistan çalışma zamanına uygulanır.")}</p><div className="form-grid"><label><span>{text("نام نمایشی داخلی", "Internal assistant name", "Dahili asistan adı")}</span><input value={profile.assistantName} onChange={e => setProfile({ ...profile, assistantName: e.target.value })} /></label><label><span>{text("سبک پاسخ", "Response style", "Yanıt stili")}</span><select value={profile.responseStyle} onChange={e => setProfile({ ...profile, responseStyle: e.target.value })}><option value="balanced">Balanced / متعادل</option><option value="concise">Concise / کوتاه</option><option value="detailed">Detailed / کامل</option><option value="professional">Professional / حرفه‌ای</option></select></label><label><span>{text("سیاست زبان", "Language policy", "Dil politikası")}</span><select value={profile.languagePolicy} onChange={e => setProfile({ ...profile, languagePolicy: e.target.value })}><option value="user-language">زبان کاربر / User language</option><option value="fa">فارسی</option><option value="en">English</option><option value="tr">Türkçe</option></select></label></div><label className="wide-field"><span>{text("دستورهای پایدار و شخصیت", "Persistent instructions and personality", "Kalıcı talimatlar ve kişilik")}</span><textarea rows={9} value={profile.systemPrompt} onChange={e => setProfile({ ...profile, systemPrompt: e.target.value })} placeholder={text("قواعد پاسخ، لحن، محدودهٔ کار و محدودیت‌های ایمنی را بنویسید…", "Define tone, behavior, scope and safety boundaries…", "Ton, davranış, kapsam ve güvenlik sınırlarını tanımlayın…")} /></label><div className="tool-permissions"><strong>{text("ابزارهای مجاز", "Allowed tools", "İzin verilen araçlar")}</strong><div className="tool-checks">{tools.map(tool => <label key={tool}><input type="checkbox" checked={profile.enabledTools.includes(tool)} onChange={e => setProfile({ ...profile, enabledTools: e.target.checked ? [...profile.enabledTools, tool] : profile.enabledTools.filter(x => x !== tool) })} />{tool}</label>)}</div></div><div className="form-actions"><Button onClick={() => void save()} disabled={busy}><Save size={15} />{text("ذخیره تنظیمات شخصیت", "Save personality settings", "Kişilik ayarlarını kaydet")}</Button>{notice && <span className="save-notice">{notice}</span>}</div></div></div>;
}

function AdminModelCatalog() {
  const language = useUiLanguage();
  const text = (fa: string, en: string, trText: string) => language === "en" ? en : language === "tr" ? trText : fa;
  type Model = { id: string; catalog_key: string; category: string; availability_status: string; source: string; enabled: boolean; visible_to_member: boolean; discovered_at: string | null; description: string | null };
  const [models, setModels] = useState<Model[]>([]); const [busy, setBusy] = useState(false); const [notice, setNotice] = useState("");
  const load = async () => { const r = await authenticatedFetch("/api/admin/models/catalog"); if (r.ok) setModels((await r.json() as { models: Model[] }).models); };
  useEffect(() => { void load(); }, []);
  const discover = async () => { setBusy(true); const r = await authenticatedFetch("/api/admin/models/discover", { method: "POST" }); const p = await r.json().catch(() => ({})) as { discovered?: number }; setNotice(r.ok ? text(`${p.discovered ?? 0} مدل شناسایی شد.`, `${p.discovered ?? 0} models discovered.`, `${p.discovered ?? 0} model keşfedildi.`) : text("کشف مدل انجام نشد؛ credential و endpoint را بررسی کنید.", "Discovery failed; check credentials and endpoints.", "Keşif başarısız; kimlik bilgilerini ve uç noktaları kontrol edin.")); await load(); setBusy(false); };
  const groups = [{ key: "chat", label: text("چت", "Chat", "Sohbet") }, { key: "coding", label: text("کدنویسی", "Coding", "Kodlama") }, { key: "image-media", label: text("تصویر و مدیا", "Image & media", "Görüntü ve medya") }, { key: "voice-music", label: text("صوت و موسیقی", "Voice & music", "Ses ve müzik") }];
  return <div className="admin-grid single-wide"><div className="admin-panel"><div className="card-title-row"><div><span className="eyebrow">ثبت مدل‌ها</span><h2>{text("catalog مدل‌ها و قابلیت‌ها", "Model catalog and capabilities", "Model kataloğu ve yetenekler")}</h2></div><Button variant="outline" size="sm" onClick={() => void discover()} disabled={busy}><RefreshCw size={15} />{busy ? text("در حال شناسایی…", "Discovering…", "Keşfediliyor…") : text("شناسایی خودکار", "Discover models", "Modelleri keşfet")}</Button></div><p className="panel-lead">{text("فقط مدل‌های ارائه‌دهنده‌های فعال و دارای credential معتبر بررسی می‌شوند. نام مدل هرگز در رابط عضو نمایش داده نمی‌شود.", "Only enabled providers with valid credentials are checked. Exact model names never appear in the member UI.", "Yalnızca geçerli kimlik bilgilerine sahip etkin sağlayıcılar kontrol edilir. Kesin model adları üye arayüzünde görünmez.")}</p>{notice && <div className="empty-note"><CheckCircle2 size={17} /><span>{notice}</span></div>}<div className="catalog-groups">{groups.map(group => <div className="catalog-group" key={group.key}><div className="catalog-group-head"><strong>{group.label}</strong><span>{models.filter(m => m.category === group.key).length}</span></div>{models.filter(m => m.category === group.key).map(model => <div className="catalog-model" key={model.id}><div><strong>{model.catalog_key}</strong><small>{model.source} · {model.availability_status}</small></div><div className="model-flags"><StatusPill status={model.availability_status === "available" ? "ready" : "disabled"} label={model.availability_status === "available" ? text("آماده", "Ready", "Hazır") : text("نیازمند بررسی", "Needs review", "İnceleme gerekli")} /><span className="model-toggle">{model.enabled ? "فعال" : "غیرفعال"}</span></div></div>)}{models.filter(m => m.category === group.key).length === 0 && <div className="catalog-empty">{text("مدلی در این دسته ثبت نشده است.", "No model in this category yet.", "Bu kategoride henüz model yok.")}</div>}</div>)}</div></div></div>;
}

function AdminMediaStudio() {
  const language = useUiLanguage();
  const text = (fa: string, en: string, trText: string) => language === "en" ? en : language === "tr" ? trText : fa;
  const [settings, setSettings] = useState({ musicProvider: "", voiceProvider: "", imageProvider: "", enabled: false, voiceConsentRequired: true }); const [notice, setNotice] = useState("");
  useEffect(() => { void authenticatedFetch("/api/admin/media-settings").then(async r => { if (r.ok) { const s = (await r.json() as { settings: any }).settings; if (s) setSettings({ musicProvider: s.music_provider ?? "", voiceProvider: s.voice_provider ?? "", imageProvider: s.image_provider ?? "", enabled: s.enabled === true, voiceConsentRequired: s.voice_consent_required !== false }); } }); }, []);
  const save = async () => { const r = await authenticatedFetch("/api/admin/media-settings", { method: "PUT", body: JSON.stringify(settings) }); setNotice(r.ok ? text("تنظیمات رسانه ذخیره شد.", "Media settings saved.", "Medya ayarları kaydedildi.") : text("ذخیره انجام نشد.", "Save failed.", "Kaydetme başarısız.")); };
  return <div className="admin-grid single-wide"><div className="admin-panel media-studio-panel"><div className="card-title-row"><div><span className="eyebrow">استودیوی صدا و موسیقی</span><h2>{text("استودیوی صدا و موسیقی", "Voice and music studio", "Ses ve müzik stüdyosu")}</h2></div><Music2 size={19} /></div><p className="panel-lead">{text("جریان کاری شبیه ابزارهای تولید موسیقی آماده است، اما تا انتخاب provider واقعی و credential معتبر فقط در حالت پیکربندی نمایش داده می‌شود.", "The creation flow is configuration-ready, but remains disabled until a real provider and credential are selected.", "Üretim akışı yapılandırmaya hazırdır; gerçek sağlayıcı ve kimlik bilgisi seçilene kadar devre dışıdır.")}</p><div className="media-status"><StatusPill status={settings.enabled && settings.musicProvider ? "ready" : "disabled"} label={settings.enabled && settings.musicProvider ? text("تولید متصل", "Generation connected", "Üretim bağlı") : text("نیازمند provider موسیقی", "Music provider required", "Müzik sağlayıcısı gerekli")} /><span>{text("نمونه صدای کاربر فقط با رضایت صریح و در storage خصوصی نگهداری می‌شود.", "User voice samples require explicit consent and private storage.", "Kullanıcı ses örnekleri açık rıza ve özel depolama gerektirir.")}</span></div><div className="form-grid"><label><span>{text("provider موسیقی", "Music provider", "Müzik sağlayıcısı")}</span><input placeholder="Suno / Sono adapter (configuration-ready)" value={settings.musicProvider} onChange={e => setSettings({ ...settings, musicProvider: e.target.value })} /></label><label><span>{text("provider صدا و TTS", "Voice / TTS provider", "Ses / TTS sağlayıcısı")}</span><input placeholder="TTS adapter" value={settings.voiceProvider} onChange={e => setSettings({ ...settings, voiceProvider: e.target.value })} /></label></div><div className="studio-form-preview"><div className="studio-field"><label>{text("توضیح آهنگ", "Music description", "Müzik açıklaması")}</label><textarea rows={3} placeholder={text("مثلاً: قطعه سینمایی آرام با اوج احساسی…", "For example: cinematic, calm track with an emotional build…", "Örnek: duygusal yükselişli sakin sinematik parça…")} /></div><div className="studio-field"><label>{text("متن ترانه", "Lyrics", "Şarkı sözleri")}</label><textarea rows={5} placeholder={text("متن ترانه را وارد کنید…", "Enter lyrics…", "Şarkı sözlerini girin…")} /></div><div className="studio-options"><input placeholder={text("سبک", "Style", "Stil")} /><input placeholder={text("حال‌وهوا", "Mood", "Ruh hali")} /><input placeholder={text("سازها", "Instruments", "Enstrümanlar")} /><input placeholder={text("Tempo / BPM", "Tempo / BPM", "Tempo / BPM")} /><input placeholder={text("مدت (ثانیه)", "Duration (seconds)", "Süre (saniye)")} /></div><label className="consent-check"><input type="checkbox" checked={settings.voiceConsentRequired} onChange={e => setSettings({ ...settings, voiceConsentRequired: e.target.checked })} />{text("برای نمونه صدای شخصی، رضایت صریح و تأیید مالکیت صدا الزامی است.", "Explicit consent and voice ownership confirmation are required for personal voice samples.", "Kişisel ses örnekleri için açık rıza ve ses sahipliği onayı gereklidir.")}</label><div className="form-actions"><Button disabled={!settings.enabled || !settings.musicProvider}><Music2 size={15} />{text("تولید فایل (پس از اتصال provider)", "Generate file (after provider setup)", "Dosya üret (sağlayıcı kurulumundan sonra)")}</Button><Button variant="outline" onClick={() => void save()}><Save size={15} />{text("ذخیره تنظیمات", "Save settings", "Ayarları kaydet")}</Button>{notice && <span className="save-notice">{notice}</span>}</div></div></div></div>;
}


function AdminModelRouting() {
  const language = useUiLanguage();
  const text = (fa: string, en: string, trText: string) => language === "en" ? en : language === "tr" ? trText : fa;
  type Model = { id: string; catalog_key: string; category: string; availability_status: string; enabled: boolean };
  type Policy = { category: string; selection_mode: "auto" | "manual"; selected_model_id: string | null; fallback_model_id: string | null; enabled: boolean };
  const categories = [{ key: "content", label: text("تولید محتوا", "Content", "İçerik") }, { key: "chat", label: text("گفت‌وگو", "Chat", "Sohbet") }, { key: "coding", label: text("کدنویسی", "Coding", "Kodlama") }, { key: "image", label: text("تصویر", "Image", "Görüntü") }, { key: "media", label: text("ویدیو و مدیا", "Video & media", "Video ve medya") }, { key: "voice", label: text("صدا و TTS", "Voice & TTS", "Ses ve TTS") }, { key: "music", label: text("موسیقی و آهنگ", "Music", "Müzik") }, { key: "other", label: text("سایر فعالیت‌ها", "Other", "Diğer") }];
  const [models, setModels] = useState<Model[]>([]); const [policies, setPolicies] = useState<Policy[]>([]); const [refresh, setRefresh] = useState({ enabled: true, runsPerDay: 3, lastCompletedAt: null as string | null, lastDiscoveredCount: 0 }); const [notice, setNotice] = useState(""); const [busy, setBusy] = useState(false);
  const load = async () => { const [catalog, routing] = await Promise.all([authenticatedFetch("/api/admin/models/catalog"), authenticatedFetch("/api/admin/models/routing")]); if (catalog.ok) setModels((await catalog.json() as { models: Model[] }).models); if (routing.ok) { const p = await routing.json() as { policies: Policy[]; refresh: any }; setPolicies(p.policies); if (p.refresh) setRefresh({ enabled: p.refresh.enabled, runsPerDay: p.refresh.runs_per_day, lastCompletedAt: p.refresh.last_completed_at, lastDiscoveredCount: p.refresh.last_discovered_count ?? 0 }); } };
  useEffect(() => { void load(); }, []);
  const policyFor = (key: string) => policies.find(p => p.category === key) ?? { category: key, selection_mode: "auto" as const, selected_model_id: null, fallback_model_id: null, enabled: true };
  const update = (key: string, patch: Partial<Policy>) => setPolicies(current => current.some(p => p.category === key) ? current.map(p => p.category === key ? { ...p, ...patch } : p) : [...current, { ...policyFor(key), ...patch }]);
  const save = async () => { setBusy(true); const r = await authenticatedFetch("/api/admin/models/routing", { method: "PUT", body: JSON.stringify({ policies, refresh }) }); setNotice(r.ok ? text("سیاست انتخاب و زمان‌بندی ذخیره شد.", "Routing and refresh settings saved.", "Yönlendirme ve yenileme ayarları kaydedildi.") : text("ذخیره انجام نشد.", "Save failed.", "Kaydetme başarısız.")); setBusy(false); };
  const refreshNow = async () => { setBusy(true); const r = await authenticatedFetch("/api/admin/models/refresh-now", { method: "POST" }); setNotice(r.ok ? text("درخواست بروزرسانی همه providerها اجرا شد.", "Refresh requested for all providers.", "Tüm sağlayıcılar için yenileme istendi.") : text("بروزرسانی انجام نشد.", "Refresh failed.", "Yenileme başarısız.")); await load(); setBusy(false); };
  return <div className="admin-grid single-wide"><div className="admin-panel"><div className="card-title-row"><div><span className="eyebrow">مسیریابی بر اساس قابلیت</span><h2>{text("انتخاب مدل بر اساس رستهٔ کاری", "Model مسیریابی بر اساس قابلیت", "Yeteneğe göre model yönlendirme")}</h2></div><Button variant="outline" size="sm" onClick={() => void refreshNow()} disabled={busy}><RefreshCw size={15} />{text("بروزرسانی همه", "Refresh all", "Tümünü yenile")}</Button></div><p className="panel-lead">{text("در هر بخش، گزینهٔ اول «خودکار؛ بهترین مدل» است. در صورت نیاز می‌توانید مدل دستی و fallback را تعیین کنید.", "Each category defaults to Auto; best available model. Manual and fallback choices are available below it.", "Her kategori varsayılan olarak Otomatik; en iyi model seçeneğini kullanır. Manuel ve yedek seçimleri aşağıdadır.")}</p><div className="routing-grid">{categories.map(category => { const policy = policyFor(category.key); const available = models.filter(model => model.enabled && model.availability_status === "available" && (model.category === category.key || (category.key === "content" && model.category === "chat") || (category.key === "image" && model.category === "image-media") || (category.key === "media" && model.category === "image-media") || (category.key === "voice" && model.category === "voice-music") || (category.key === "music" && model.category === "voice-music"))); return <div className="routing-card" key={category.key}><div className="routing-card-head"><strong>{category.label}</strong><span>{available.length} {text("مدل آماده", "ready", "hazır")}</span></div><label className="auto-choice"><input type="radio" checked={policy.selection_mode === "auto"} onChange={() => update(category.key, { selection_mode: "auto" })} />{text("خودکار؛ بهترین مدل برای کار", "Auto; best model for this task", "Otomatik; bu iş için en iyi model")}</label><label className="manual-choice"><input type="radio" checked={policy.selection_mode === "manual"} onChange={() => update(category.key, { selection_mode: "manual" })} />{text("انتخاب دستی", "Manual selection", "Manuel seçim")}</label>{policy.selection_mode === "manual" && <select value={policy.selected_model_id ?? ""} onChange={e => update(category.key, { selected_model_id: e.target.value || null })}><option value="">{text("انتخاب مدل…", "Choose a model…", "Model seç…")}</option>{available.map(model => <option key={model.id} value={model.id}>{model.catalog_key}</option>)}</select>}<select value={policy.fallback_model_id ?? ""} onChange={e => update(category.key, { fallback_model_id: e.target.value || null })}><option value="">{text("Fallback خودکار", "Auto fallback", "Otomatik yedek")}</option>{available.map(model => <option key={model.id} value={model.id}>{text("Fallback: ", "Fallback: ", "Yedek: ")}{model.catalog_key}</option>)}</select></div>; })}</div><div className="refresh-settings"><div><strong>{text("بروزرسانی خودکار catalog", "Automatic catalog refresh", "Otomatik katalog yenileme")}</strong><small>{text("همه ارائه‌دهنده‌های فعال بررسی و مدل‌ها در رستهٔ مناسب قرار می‌گیرند.", "All enabled providers are checked and models are categorized.", "Tüm etkin sağlayıcılar kontrol edilir ve modeller kategorilere ayrılır.")}</small></div><label className="switch-line"><input type="checkbox" checked={refresh.enabled} onChange={e => setRefresh({ ...refresh, enabled: e.target.checked })} />{text("فعال", "Enabled", "Etkin")}</label><select value={refresh.runsPerDay} onChange={e => setRefresh({ ...refresh, runsPerDay: Number(e.target.value) === 2 ? 2 : 3 })}><option value={3}>{text("۳ بار در روز", "3 times daily", "Günde 3 kez")}</option><option value={2}>{text("۲ بار در روز", "2 times daily", "Günde 2 kez")}</option></select><span className="last-refresh">{refresh.lastCompletedAt ? `${text("آخرین اجرا: ", "Last run: ", "Son çalışma: ")}${new Date(refresh.lastCompletedAt).toLocaleString()}` : text("هنوز اجرا نشده", "Not run yet", "Henüz çalışmadı")}</span></div><div className="form-actions"><Button onClick={() => void save()} disabled={busy}><Save size={15} />{text("ذخیره routing و زمان‌بندی", "Save routing and schedule", "Yönlendirme ve zamanlamayı kaydet")}</Button>{notice && <span className="save-notice">{notice}</span>}</div></div></div>;
}

function AdminAiWorkbench() {
  const language = useUiLanguage(); const text = (fa: string, en: string, trText: string) => language === "en" ? en : language === "tr" ? trText : fa;
  const categories = [{ key: "content", label: text("تولید محتوا", "Content", "İçerik"), icon: FileText }, { key: "chat", label: text("گفت‌وگو", "Chat", "Sohbet"), icon: MessageSquare }, { key: "coding", label: text("کدنویسی", "Coding", "Kodlama"), icon: Code2 }, { key: "image", label: text("تصویر", "Image", "Görüntü"), icon: ImageIcon }, { key: "media", label: text("ویدیو و مدیا", "Video & media", "Video ve medya"), icon: Video }, { key: "music", label: text("موسیقی", "Music", "Müzik"), icon: Music2 }];
  const [category, setCategory] = useState("content"); const [prompt, setPrompt] = useState(""); const [result, setResult] = useState(""); const [busy, setBusy] = useState(false);
  const run = async () => { if (!prompt.trim()) return; setBusy(true); const r = await authenticatedFetch("/api/ai/chat", { method: "POST", body: JSON.stringify({ message: prompt.trim(), category, adminMode: true }) }); const payload = await r.json().catch(() => ({})) as { message?: string; error?: string }; setResult(r.ok ? payload.message ?? text("پاسخ خالی بود.", "Empty response.", "Boş yanıt.") : text("provider برای این رسته آماده نیست.", "No provider is ready for this capability.", "Bu yetenek için sağlayıcı hazır değil.")); setBusy(false); };
  return <div className="admin-grid single-wide"><div className="admin-panel"><div className="card-title-row"><div><span className="eyebrow">کارگاه هوش مصنوعی مدیر</span><h2>{text("استفادهٔ مستقیم مدیر از امکانات AI", "Admin کارگاه هوش مصنوعی", "Yönetici yapay zeka çalışma alanı")}</h2></div><Bot size={19} /></div><p className="panel-lead">{text("هر رسته پنل خودش را دارد و انتخاب مدل از routing موضوعی انجام می‌شود؛ نام مدل در خروجی نمایش داده نمی‌شود.", "Each capability has its own workspace and uses the category routing policy; model names are not exposed in output.", "Her yeteneğin kendi çalışma alanı vardır ve kategori yönlendirmesini kullanır; model adları çıktıda gösterilmez.")}</p><div className="workbench-categories">{categories.map(item => <button className={category === item.key ? "active" : ""} onClick={() => setCategory(item.key)} key={item.key}><item.icon size={17} />{item.label}</button>)}</div><div className="workbench-editor"><textarea rows={7} value={prompt} onChange={e => setPrompt(e.target.value)} placeholder={text("درخواست خود را برای این رسته بنویسید…", "Write a request for this capability…", "Bu yetenek için isteğinizi yazın…")} /><div className="form-actions"><Button onClick={() => void run()} disabled={busy || !prompt.trim()}><Send size={15} />{busy ? text("در حال اجرا…", "Running…", "Çalışıyor…") : text("اجرا", "Run", "Çalıştır")}</Button><StatusPill status={busy ? "running" : "disabled"} label={busy ? text("در حال اجرا", "Running", "Çalışıyor") : text("آماده پس از provider", "Ready after provider setup", "Sağlayıcı kurulumu bekleniyor")} /></div>{result && <div className="workbench-result"><span className="eyebrow">{text("نتیجه", "Result", "Sonuç")}</span><p>{result}</p></div>}</div></div></div>;
}

function AdminCapabilities() {
  const language = useUiLanguage();
  const text = (fa: string, en: string, trText: string) => language === "en" ? en : language === "tr" ? trText : fa;
  type Capability = { capability: string; enabled: boolean; availability_status: "ready" | "unconfigured" | "unsupported" | "blocked"; requires_approval: boolean; allowed_roles: string[]; provider_required: string | null };
  const names: Record<string, [string, string, string]> = { chat: ["گفت‌وگو", "Chat", "Sohbet"], content: ["تولید محتوا", "Content generation", "İçerik üretimi"], coding: ["کدنویسی", "Coding", "Kodlama"], image: ["تولید تصویر", "Image generation", "Görüntü üretimi"], media: ["رسانه", "Media", "Medya"], voice: ["صدا و گفتار", "Voice and speech", "Ses ve konuşma"], music: ["موسیقی", "Music", "Müzik"], code_execution: ["اجرای کد", "Code execution", "Kod çalıştırma"], browser_actions: ["اقدام‌های مرورگر", "Browser actions", "Tarayıcı işlemleri"], external_connectors: ["اتصال‌های بیرونی", "External connectors", "Harici bağlantılar"] };
  const statusLabel = (status: Capability["availability_status"]) => ({ ready: text("آماده", "Ready", "Hazır"), unconfigured: text("نیازمند پیکربندی", "Needs setup", "Kurulum gerekli"), unsupported: text("پشتیبانی‌نشده", "Unsupported", "Desteklenmiyor"), blocked: text("مسدود", "Blocked", "Engellendi") })[status];
  const [capabilities, setCapabilities] = useState<Capability[]>([]); const [notice, setNotice] = useState(""); const [busy, setBusy] = useState(false);
  const load = async () => { const response = await authenticatedFetch("/api/admin/capabilities"); if (response.ok) setCapabilities((await response.json() as { capabilities: Capability[] }).capabilities); };
  useEffect(() => { void load(); }, []);
  const update = (capability: string, patch: Partial<Capability>) => setCapabilities(current => current.map(item => item.capability === capability ? { ...item, ...patch } : item));
  const save = async () => { setBusy(true); const response = await authenticatedFetch("/api/admin/capabilities", { method: "PUT", body: JSON.stringify({ capabilities: capabilities.map(item => ({ capability: item.capability, enabled: item.enabled, availabilityStatus: item.availability_status, requiresApproval: item.requires_approval, allowedRoles: item.allowed_roles, providerRequired: item.provider_required })) }) }); setNotice(response.ok ? text("سیاست قابلیت‌ها ذخیره شد.", "Capability policies saved.", "Yetenek politikaları kaydedildi.") : text("ذخیره انجام نشد.", "Save failed.", "Kaydetme başarısız.") ); setBusy(false); };
  return <div className="admin-grid single-wide"><div className="admin-panel"><div className="card-title-row"><div><span className="eyebrow">{text("مجوز قابلیت‌ها", "Capability permissions", "Yetenek izinleri")}</span><h2>{text("ماتریس مستقل قابلیت‌ها", "Independent capability matrix", "Bağımsız yetenek matrisi")}</h2></div><ShieldCheck size={19} /></div><p className="panel-lead">{text("هر قابلیت مستقل از مدل و ارائه‌دهنده وضعیت و مجوز دارد. قابلیت‌های بدون provider واقعی فقط به‌عنوان نیازمند پیکربندی نمایش داده می‌شوند.", "Every capability has its own status and permission, independent of model and provider. Capabilities without a real provider remain setup-only.", "Her yeteneğin model ve sağlayıcıdan bağımsız durumu ve izni vardır. Gerçek sağlayıcısı olmayan yetenekler yalnızca kurulum bekliyor olarak görünür.")}</p><div className="capability-list">{capabilities.map(item => { const label = names[item.capability] ?? [item.capability, item.capability, item.capability]; return <div className="capability-row" key={item.capability}><div className="capability-name"><strong>{text(label[0], label[1], label[2])}</strong><small>{item.provider_required || text("ارائه‌دهنده تعیین نشده", "No provider selected", "Sağlayıcı seçilmedi")}</small></div><select value={item.availability_status} onChange={e => update(item.capability, { availability_status: e.target.value as Capability["availability_status"] })}><option value="ready">{statusLabel("ready")}</option><option value="unconfigured">{statusLabel("unconfigured")}</option><option value="unsupported">{statusLabel("unsupported")}</option><option value="blocked">{statusLabel("blocked")}</option></select><label className="switch-line"><input type="checkbox" checked={item.enabled} onChange={e => update(item.capability, { enabled: e.target.checked })} />{text("فعال", "Enabled", "Etkin")}</label><label className="switch-line"><input type="checkbox" checked={item.requires_approval} onChange={e => update(item.capability, { requires_approval: e.target.checked })} />{text("نیازمند تأیید", "Approval required", "Onay gerekli")}</label></div>; })}</div>{capabilities.length === 0 && <div className="empty-note"><span>{text("سیاستی ثبت نشده است.", "No capability policies found.", "Yetenek politikası bulunamadı.")}</span></div>}<div className="form-actions"><Button onClick={() => void save()} disabled={busy}><Save size={15} />{text("ذخیره سیاست‌ها", "Save policies", "Politikaları kaydet")}</Button>{notice && <span className="save-notice">{notice}</span>}</div></div></div>;
}

function AdminView() {
  const language = useUiLanguage();
  const [tab, setTab] = useState("overview");
  const tabs = [{ id: "overview", icon: LayoutDashboard }, { id: "models", icon: ServerCog }, { id: "catalog", icon: Database }, { id: "routing", icon: SlidersHorizontal }, { id: "capabilities", icon: ShieldCheck }, { id: "workbench", icon: Bot }, { id: "personality", icon: Wand2 }, { id: "media", icon: Music2 }, { id: "members", icon: Users }, { id: "security", icon: ShieldCheck }];
  const tabLabels: Record<string, Record<Language, string>> = { overview: { fa: "نمای کلی", en: "Overview", tr: "Genel bakış" }, models: { fa: "ارائه‌دهنده‌ها و کلیدها", en: "Providers and keys", tr: "Sağlayıcılar ve anahtarlar" }, catalog: { fa: "فهرست مدل‌ها", en: "Model catalog", tr: "Model kataloğu" }, routing: { fa: "مسیریابی موضوعی", en: "Capability routing", tr: "Yetenek yönlendirme" }, capabilities: { fa: "مجوز قابلیت‌ها", en: "Capability permissions", tr: "Yetenek izinleri" }, workbench: { fa: "کارگاه استفاده مدیر", en: "Admin workbench", tr: "Yönetici çalışma alanı" }, personality: { fa: "شخصیت هوش مصنوعی", en: "AI personality", tr: "Yapay zeka kişiliği" }, media: { fa: "صدا و موسیقی", en: "Voice and music", tr: "Ses ve müzik" }, members: { fa: "اعضا و سهمیه", en: "Members and quota", tr: "Üyeler ve kota" }, security: { fa: "امنیت و گزارش رویداد", en: "Security and audit", tr: "Güvenlik ve denetim" } };
  return <div className="page-view admin-view"><SectionHeading eyebrow={language === "en" ? "Owner control room" : language === "tr" ? "Sahip kontrol odası" : "اتاق فرمان مالک"} title="ai.skteam" description={language === "en" ? "Manage providers, models, capabilities, AI behavior and media from one private control room." : language === "tr" ? "Sağlayıcıları, modelleri, yetenekleri, yapay zeka davranışını ve medyayı özel kontrol odasından yönetin." : "ارائه‌دهنده‌ها، مدل‌ها، قابلیت‌ها، رفتار هوش مصنوعی و رسانه را از یک اتاق فرمان خصوصی مدیریت کنید."} action={<div className="admin-signature"><span>{tr("privateSignature", language)}</span><strong>{language === "en" ? "Siavash's virtual spouse" : language === "tr" ? "Siavash'ın sanal eşi" : "همسر مجازی سیاوش"}</strong></div>} /><div className="admin-tabs">{tabs.map((item) => <button className={tab === item.id ? "active" : ""} onClick={() => setTab(item.id)} key={item.id}><item.icon size={16} />{tabLabels[item.id]?.[language] ?? item.id}</button>)}</div>{tab === "overview" && <AdminOverview />}{tab === "models" && <AdminModels />}{tab === "catalog" && <AdminModelCatalog />}{tab === "routing" && <AdminModelRouting />}{tab === "capabilities" && <AdminCapabilities />}{tab === "workbench" && <AdminAiWorkbench />}{tab === "personality" && <AdminAiProfile />}{tab === "media" && <AdminMediaStudio />}{tab === "members" && <AdminMembers />}{tab === "security" && <AdminSecurity />}</div>;
}

function AdminOverview() {
  const language = useUiLanguage();
  return <><div className="metrics-grid admin-metrics"><MetricCard icon={Users} label="اعضای فعال" value="۰" detail="دادهٔ واقعی پس از auth مستقل" tone="coral" /><MetricCard icon={MessageSquare} label="درخواست‌ها" value="۰" detail="بدون اجرای AI ثبت‌شده" tone="mint" /><MetricCard icon={CreditCard} label="سفارش‌های در انتظار" value="۰" detail="درگاه پرداخت فعال نیست" tone="gold" /><MetricCard icon={Shield} label="هشدار امنیتی" value="—" detail="بعد از audit واقعی محاسبه می‌شود" tone="violet" /></div><div className="admin-grid"><div className="admin-panel"><div className="card-title-row"><div><span className="eyebrow">{tr("systemStatus", language)}</span><h2>{tr("activationBoundaries", language)}</h2></div><StatusPill status="disabled" /></div>{[{ icon: KeyRound, title: "Providerهای هوش مصنوعی", text: "کلید API و endpoint برای هیچ provider ثبت نشده است." }, { icon: UploadCloud, title: "Storage خصوصی", text: "آپلود واقعی تا انتخاب storage و policy نگهداری متوقف است." }, { icon: CreditCard, title: "پرداخت", text: "adapter درگاه و webhook معتبر هنوز تعریف نشده‌اند." }].map((item) => <div className="admin-check" key={item.title}><span className="check-icon"><item.icon size={17} /></span><div><strong>{item.title}</strong><small>{item.text}</small></div><ArrowUpRight size={15} /></div>)}</div><div className="admin-panel audit-panel"><div className="card-title-row"><div><span className="eyebrow">audit log</span><h2>{tr("auditBoundary", language)}</h2></div><Activity size={18} /></div><div className="empty-audit"><ShieldCheck size={25} /><strong>{tr("sensitiveEvents", language)}</strong><span>ثبت audit بدون مقدار secret، بعد از فعال‌سازی backend انجام می‌شود.</span></div></div></div></>;
}

function AdminModels() {
  const language = useUiLanguage();
  type Provider = { id: string; providerName: string; displayName: string | null; endpoint: string; apiType: string; defaultModel: string | null; enabled: boolean; healthStatus: string; lastError: string | null; lastTestedAt: string | null; usageTokens: number; usageAmountMinor: number; usageResetAt: string | null; lastUsageAt: string | null; keyConfigured: boolean; metadata: { monthlyLimitTokens?: number | null; monthlyLimitUsd?: number | null } };
  type Backup = { id: string; label: string; created_at: string; restored_at: string | null };
  const [providers, setProviders] = useState<Provider[]>([]);
  const [supported, setSupported] = useState<string[]>([]);
  const [backups, setBackups] = useState<Backup[]>([]);
  const [form, setForm] = useState({ providerName: "Cloudflare", displayName: "", endpoint: "", apiType: "openai-compatible", defaultModel: "", apiKey: "", monthlyLimitTokens: "", monthlyLimitUsd: "" });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [keyInputs, setKeyInputs] = useState<Record<string, string>>({});
  const [modelInputs, setModelInputs] = useState<Record<string, string>>({});
  const [keyBusy, setKeyBusy] = useState<string | null>(null);
  const [keyNotices, setKeyNotices] = useState<Record<string, string>>({});
  const providerEndpoints: Record<string, string> = { Apinex: "https://api.apinex.bond/v1" };
  const load = async () => {
    const [providerResponse, backupResponse] = await Promise.all([authenticatedFetch("/api/admin/providers"), authenticatedFetch("/api/admin/settings/backups")]);
    if (providerResponse.ok) { const payload = await providerResponse.json() as { providers: Provider[]; supportedProviders: string[] }; setProviders(payload.providers); setSupported(payload.supportedProviders); }
    if (backupResponse.ok) { const payload = await backupResponse.json() as { backups: Backup[] }; setBackups(payload.backups); }
  };
  useEffect(() => { void load(); }, []);
  const saveProvider = async () => {
    setBusy(true); setNotice("");
    const response = await authenticatedFetch("/api/admin/providers", { method: "POST", body: JSON.stringify({ ...form, monthlyLimitTokens: form.monthlyLimitTokens ? Number(form.monthlyLimitTokens) : undefined, monthlyLimitUsd: form.monthlyLimitUsd ? Number(form.monthlyLimitUsd) : undefined, enabled: true }) });
    const payload = await response.json().catch(() => ({})) as { error?: string; keyError?: string };
    const error = payload.error || payload.keyError;
    const saved = response.ok && !error;
    const errorText = error === "SERVICE_ROLE_NOT_CONFIGURED" ? "کلید دسترسی سرور Supabase در Cloudflare تنظیم نشده است." : error === "PROVIDER_ENCRYPTION_NOT_CONFIGURED" ? "کلید رمزنگاری Provider در Cloudflare تنظیم نشده است." : error || "خطا در ذخیره provider";
    setNotice(saved ? (language === "en" ? "Provider and API key saved securely." : language === "tr" ? "Sağlayıcı ve API anahtarı güvenli şekilde kaydedildi." : "Provider و کلید API با موفقیت ذخیره شدند.") : errorText);
    if (saved) { setForm({ providerName: "Cloudflare", displayName: "", endpoint: "", apiType: "openai-compatible", defaultModel: "", apiKey: "", monthlyLimitTokens: "", monthlyLimitUsd: "" }); await load(); }
    setBusy(false);
  };
  const saveProviderKey = async (provider: Provider) => {
    const apiKey = keyInputs[provider.id]?.trim();
    if (!apiKey) return;
    setKeyBusy(provider.id);
    setKeyNotices((current) => ({ ...current, [provider.id]: "" }));
    const response = await authenticatedFetch(`/api/admin/providers/${provider.id}`, { method: "PATCH", body: JSON.stringify({ apiKey }) });
    const payload = await response.json().catch(() => ({})) as { error?: string };
    const error = payload.error;
    const message = response.ok ? "کلید با موفقیت ذخیره شد؛ مقدار خام دیگر نمایش داده نمی‌شود." : error === "SERVICE_ROLE_NOT_CONFIGURED" ? "کلید دسترسی سرور Supabase در Cloudflare تنظیم نشده است." : error === "PROVIDER_ENCRYPTION_NOT_CONFIGURED" ? "کلید رمزنگاری Provider در Cloudflare تنظیم نشده است." : error || "ذخیرهٔ کلید انجام نشد.";
    setKeyNotices((current) => ({ ...current, [provider.id]: message }));
    if (response.ok) { setKeyInputs((current) => ({ ...current, [provider.id]: "" })); await load(); }
    setKeyBusy(null);
  };
  const toggleProvider = async (provider: Provider) => { await authenticatedFetch(`/api/admin/providers/${provider.id}`, { method: "PATCH", body: JSON.stringify({ enabled: !provider.enabled }) }); await load(); };
  const deleteProvider = async (provider: Provider) => { if (!window.confirm(language === "en" ? "Delete this provider?" : language === "tr" ? "Bu sağlayıcı silinsin mi?" : "این provider حذف شود؟")) return; await authenticatedFetch(`/api/admin/providers/${provider.id}`, { method: "DELETE" }); await load(); };
  const createBackup = async () => { const response = await authenticatedFetch("/api/admin/settings/backups", { method: "POST", body: JSON.stringify({ label: `admin-settings-${new Date().toISOString()}` }) }); setNotice(response.ok ? "پشتیبان تنظیمات ساخته شد؛ secretها به‌صورت رمزنگاری‌شده نگه‌داری شدند." : "ساخت پشتیبان انجام نشد."); await load(); };
  const restoreBackup = async (backup: Backup) => { if (!window.confirm("تنظیمات provider از این پشتیبان بازیابی شود؟")) return; const response = await authenticatedFetch(`/api/admin/settings/backups/${backup.id}/restore`, { method: "POST" }); setNotice(response.ok ? "تنظیمات بازیابی شد." : "بازیابی انجام نشد."); await load(); };
  return <div className="admin-grid single-wide">
    <div className="admin-panel"><div className="card-title-row"><div><span className="eyebrow">ثبت ارائه‌دهنده</span><h2>{tr("aiProviders", language)}</h2></div><span className="status-pill status-ready">{providers.length} / {supported.length}</span></div><p className="panel-lead">کلیدها فقط با رمزنگاری AES-GCM سمت سرور ذخیره می‌شوند. نام مدل برای اعضا نمایش داده نمی‌شود و کلید خام پس از ثبت دوباره قابل مشاهده نیست.</p>
      <div className="settings-panel"><div className="card-title-row"><h3>افزودن provider یا منبع سفارشی</h3><KeyRound size={17} /></div><div className="auth-form"><div className="form-grid"><select value={form.providerName} onChange={(event) => { const providerName = event.target.value; setForm({ ...form, providerName, endpoint: providerEndpoints[providerName] || form.endpoint }); }}>{supported.map((provider) => <option key={provider}>{provider}</option>)}<option value="custom">Custom provider</option></select><input placeholder="نام نمایشی" value={form.displayName} onChange={(event) => setForm({ ...form, displayName: event.target.value })} /><input placeholder="Endpoint / Base URL" value={form.endpoint} onChange={(event) => setForm({ ...form, endpoint: event.target.value })} /><input required aria-label="شناسه مدل پیش‌فرض" placeholder="شناسه مدل پیش‌فرض (برای چت الزامی)" value={form.defaultModel} onChange={(event) => setForm({ ...form, defaultModel: event.target.value })} /><input type="password" autoComplete="new-password" placeholder="API key — فقط یک‌بار نمایش داده می‌شود" value={form.apiKey} onChange={(event) => setForm({ ...form, apiKey: event.target.value })} /><input placeholder="سقف توکن ماهانه اختیاری" inputMode="numeric" value={form.monthlyLimitTokens} onChange={(event) => setForm({ ...form, monthlyLimitTokens: event.target.value })} /><input placeholder="سقف هزینه ماهانه اختیاری (USD)" inputMode="decimal" value={form.monthlyLimitUsd} onChange={(event) => setForm({ ...form, monthlyLimitUsd: event.target.value })} /></div><Button onClick={() => void saveProvider()} disabled={busy || !form.endpoint || !form.apiKey || !form.defaultModel.trim()}><Plus size={15} /> ثبت امن provider</Button></div></div>{notice && <div className="empty-note provider-submit-notice" role="status"><ShieldCheck size={17} /><span>{notice}</span></div>}
      <div className="provider-grid">{providers.map((provider) => <div className="provider-card" key={provider.id}><div className="provider-logo coral">{provider.providerName.slice(0, 2)}</div><div className="provider-card-main"><strong>{provider.displayName || provider.providerName}</strong><small>{provider.endpoint} · {provider.keyConfigured ? "کلید رمزنگاری‌شده" : "بدون کلید"}</small><div className="provider-model-edit"><input aria-label={`مدل پیش‌فرض برای ${provider.displayName || provider.providerName}`} placeholder={provider.defaultModel || "شناسه مدل (برای چت الزامی)"} value={modelInputs[provider.id] ?? provider.defaultModel ?? ""} onChange={(event) => setModelInputs((current) => ({ ...current, [provider.id]: event.target.value }))} /><Button size="sm" disabled={!(modelInputs[provider.id] ?? provider.defaultModel ?? "").trim()} onClick={async () => { const response = await authenticatedFetch(`/api/admin/providers/${provider.id}`, { method: "PATCH", body: JSON.stringify({ defaultModel: modelInputs[provider.id] ?? provider.defaultModel }) }); if (response.ok) { setModelInputs((current) => ({ ...current, [provider.id]: "" })); await load(); } }}>ذخیره مدل</Button></div>{!provider.enabled && <small className="provider-setup-hint">برای استفاده در چت، Provider را فعال کنید.</small>}<small>مصرف: {Number(provider.usageTokens || 0).toLocaleString("fa-IR")} توکن · {Number(provider.usageAmountMinor || 0).toLocaleString("fa-IR")} واحد هزینه</small>{provider.lastError && <small className="text-coral">{provider.lastError}</small>}<div className="form-grid"><input type="password" autoComplete="new-password" aria-label={`کلید API برای ${provider.displayName || provider.providerName}`} placeholder="افزودن یا جایگزینی کلید API" value={keyInputs[provider.id] || ""} onChange={(event) => setKeyInputs((current) => ({ ...current, [provider.id]: event.target.value }))} /><Button size="sm" disabled={keyBusy === provider.id || !(keyInputs[provider.id] || "").trim()} onClick={() => void saveProviderKey(provider)}>{keyBusy === provider.id ? "در حال ذخیره…" : "ذخیره کلید"}</Button></div>{keyNotices[provider.id] && <small role="status">{keyNotices[provider.id]}</small>}</div><div className="provider-actions"><StatusPill status={provider.enabled ? "ready" : "disabled"} label={provider.enabled ? "فعال" : "غیرفعال"} /><Button variant="ghost" size="sm" onClick={() => void toggleProvider(provider)}>{provider.enabled ? "غیرفعال‌سازی" : "فعال‌سازی"}</Button><Button variant="ghost" size="icon-sm" onClick={() => void deleteProvider(provider)}><Trash2 size={15} /></Button></div></div>)}</div>{providers.length === 0 && <div className="empty-note"><Bot size={20} /><span>هنوز ارائه‌دهنده‌ای ثبت نشده است. کلید واقعی فقط از فرم امن مدیر دریافت می‌شود.</span></div>}
    </div>
    <div className="admin-panel"><div className="card-title-row"><div><span className="eyebrow">پایش مصرف</span><h2>مانیتورینگ اعتبار و مصرف کلیدها</h2></div><Activity size={18} /></div><div className="metrics-grid">{providers.slice(0, 4).map((provider) => <MetricCard key={provider.id} icon={Activity} label={provider.displayName || provider.providerName} value={Number(provider.usageTokens || 0).toLocaleString("fa-IR")} detail={provider.metadata?.monthlyLimitTokens ? `سقف ${Number(provider.metadata.monthlyLimitTokens).toLocaleString("fa-IR")} توکن` : "سقف مصرف تعیین نشده"} tone="mint" />)}</div><p className="panel-lead">مصرف از ledger و گزارش‌های provider در اینجا جمع می‌شود. اگر provider جزئیات اعتبار را ارائه نکند، وضعیت «نامشخص» نمایش داده می‌شود و مقدار حدس زده نمی‌شود.</p></div>
    <div className="admin-panel"><div className="card-title-row"><div><span className="eyebrow">پشتیبان تنظیمات</span><h2>پشتیبان‌گیری و بازیابی تنظیمات</h2></div><Button variant="outline" size="sm" onClick={() => void createBackup()}><Database size={15} /> ساخت پشتیبان</Button></div><p className="panel-lead">پشتیبان شامل endpoint، وضعیت و secret رمزنگاری‌شده است؛ هیچ کلید خامی در پاسخ API یا فایل خروجی قرار نمی‌گیرد.</p>{backups.length === 0 ? <div className="empty-note"><Archive size={18} /><span>هنوز پشتیبانی ساخته نشده است.</span></div> : <div className="rule-list">{backups.map((backup) => <div key={backup.id}><Archive size={14} /><strong>{backup.label}</strong><span>{new Date(backup.created_at).toLocaleString("fa-IR")}</span><Button variant="ghost" size="sm" onClick={() => void restoreBackup(backup)}>بازیابی</Button></div>)}</div>}</div>
  </div>;
}
function AdminMembers() {
  const language = useUiLanguage();
  const [members, setMembers] = useState<Array<{ id: string; display_name: string | null; role: string; email_verified_at: string | null; suspended_at: string | null }>>([]);
  useEffect(() => { void authenticatedFetch("/api/admin/members").then(async (response) => { if (response.ok) { const payload = await response.json() as { members: typeof members }; setMembers(payload.members); } }); }, []);
  return <div className="admin-grid single-wide"><div className="admin-panel"><div className="card-title-row"><div><span className="eyebrow">مدیریت اعضا</span><h2>{tr("membersQuota", language)}</h2></div><div className="search-box compact"><Search size={15} /><input placeholder="جست‌وجوی عضو" /></div></div>{members.length === 0 ? <div className="member-empty"><div className="empty-avatar"><Users size={22} /></div><strong>{tr("noMembers", language)}</strong><p>عضوهای واقعی پس از ثبت‌نام و تأیید ایمیل از Supabase خوانده می‌شوند.</p></div> : <div className="rule-list">{members.map((member) => <div key={member.id}><Users size={14} /><strong>{member.display_name || "بدون نام"}</strong><span>{member.role} · {member.suspended_at ? "تعلیق‌شده" : member.email_verified_at ? "تأییدشده" : "در انتظار تأیید"}</span></div>)}</div>}</div><div className="admin-panel"><div className="card-title-row"><div><span className="eyebrow">policy</span><h2>{tr("defaultQuota", language)}</h2></div><Settings2 size={18} /></div><div className="policy-placeholder"><span>{tr("initialAmount", language)}</span><strong>{tr("notSet", language)}</strong><span>{tr("renewalCycle", language)}</span><strong>{tr("notSet", language)}</strong><span>{tr("warningThreshold", language)}</span><strong>{tr("notSet", language)}</strong></div><p className="panel-lead">شارژ دستی از API مدیر فقط با مقدار صحیح و دلیل اجباری انجام می‌شود و در ledger/audit ثبت می‌گردد.</p></div></div>;
}

function AdminSecurity() {
  const language = useUiLanguage();
  const [events, setEvents] = useState<Array<{ id: string; action: string; created_at: string }>>([]);
  useEffect(() => { void authenticatedFetch("/api/admin/audit").then(async (response) => { if (response.ok) { const payload = await response.json() as { events: typeof events }; setEvents(payload.events); } }); }, []);
  return <div className="admin-grid single-wide"><div className="admin-panel"><div className="card-title-row"><div><span className="eyebrow">وضعیت امنیت</span><h2>{tr("securityPosture", language)}</h2></div><ShieldCheck size={18} /></div>{[{ icon: LockKeyhole, title: "حساب مدیر", text: "۲FA و ورود بدون رمز پیش‌فرض هنوز نیازمند فعال‌سازی در Supabase Auth است." }, { icon: KeyRound, title: "Vault کلیدها", text: "کلید provider فقط از runtime سرور خوانده می‌شود و در bundle، چت یا audit وارد نمی‌شود." }, { icon: TerminalSquare, title: "اجرای sandbox", text: "اجرای کد و ZIP در backend اصلی انجام نمی‌شود؛ محیط ایزوله هنوز انتخاب نشده." }].map((item) => <div className="security-row" key={item.title}><span className="security-icon"><item.icon size={17} /></span><div><strong>{item.title}</strong><small>{item.text}</small></div><StatusPill status="disabled" /></div>)}</div><div className="admin-panel"><div className="card-title-row"><div><span className="eyebrow">مرز گزارش رویداد</span><h2>{tr("auditBoundary", language)}</h2></div><FileText size={18} /></div>{events.length === 0 ? <div className="empty-audit"><ShieldCheck size={25} /><strong>{tr("sensitiveEvents", language)}</strong><span>بعد از عملیات مدیریتی، رویداد بدون secret در اینجا ثبت می‌شود.</span></div> : <div className="rule-list">{events.map((event) => <div key={event.id}><Check size={14} />{event.action} · {new Date(event.created_at).toLocaleString("fa-IR")}</div>)}</div>}</div></div>;
}

function SettingsView({ language, onLanguageChange }: { language: Language; onLanguageChange: (language: Language) => void }) {
  const chooseLanguage = (value: Language) => { onLanguageChange(value); void authenticatedFetch("/api/profile", { method: "PATCH", body: JSON.stringify({ preferredLanguage: value }) }); };
  return <div className="page-view"><SectionHeading eyebrow="ترجیحات و اتصال‌ها" title="تنظیمات" description="زبان، حریم نمایش مدل و اتصال‌های شخصی از اینجا کنترل می‌شوند." /><div className="settings-grid"><div className="settings-panel"><div className="panel-icon coral"><Languages size={18} /></div><div><h2>{tr("interfaceLanguage", language)}</h2><p>انتخاب زبان در حساب عضو ذخیره می‌شود و در ورود بعدی قابل بازیابی است.</p></div><div className="language-options">{([['fa', 'فارسی'], ['en', 'English'], ['tr', 'Türkçe']] as const).map(([value, label]) => <button key={value} className={language === value ? "selected" : ""} onClick={() => chooseLanguage(value)}>{label}{language === value && <Check size={15} />}</button>)}</div></div><div className="settings-panel"><div className="panel-icon mint"><Bot size={18} /></div><div><h2>{tr("modelNamePrivacy", language)}</h2><p>در نمای عضو فقط عبارت «دستیار هوشمند SK» و وضعیت کلی کار نمایش داده می‌شود.</p></div><StatusPill status="ready" label="فعال" /></div><div className="settings-panel"><div className="panel-icon gold"><GitBranch size={18} /></div><div><h2>{tr("externalConnections", language)}</h2><p>GitHub، Cloudflare، Turso و Supabase فقط با OAuth یا credential رمزگذاری‌شده و مجوز محدود متصل می‌شوند.</p></div><Button variant="outline" size="sm" disabled>{tr("addConnection", language)}</Button></div></div></div>;
}

export default function Home({ isAdmin: adminAccess = false, onSignOut }: { isAdmin?: boolean; onSignOut: () => void }) {
  const [language, setLanguage] = useState<Language>(() => (localStorage.getItem("sk-language") as Language) || "fa");
  const [activeView, setActiveView] = useState<ViewKey>("chat");
=======
  const [activeView, setActiveView] = useState<ViewKey>("studio");
>>>>>>> 9081800 (Apply Unified Studio, Dark Theme, and Views)
  const [sidebarOpen, setSidebarOpen] = useState(false);

  useEffect(() => {
    localStorage.setItem("sk-language", language);
    document.documentElement.lang = language;
    document.documentElement.dir = language === "fa" ? "rtl" : "ltr";
    document.documentElement.classList.add("sk-dark");
  }, [language]);

  const pageTitle = useMemo(() => {
    if (activeView === "admin")    return tr("adminPanel", language);
    if (activeView === "settings") return tr("settings", language);
    return getLabel(navItems.find((i) => i.key === activeView) ?? navItems[0], language);
  }, [activeView, language]);

  const navigate = (view: ViewKey) => {
    setActiveView(view);
    setSidebarOpen(false);
  };

<<<<<<< HEAD
  return <LanguageContext.Provider value={language}><div className="app-shell neon-dashboard">
    <aside className={`sidebar ${sidebarOpen ? "open" : ""}`}>
      <div className="brand"><div className="brand-mark"><img src="/skteam-ring.png" alt="SK Team" /></div><div><strong>ai.skteam</strong><small>{language === "en" ? "فضای کار هوشمند" : language === "tr" ? "akıllı çalışma alanı" : "فضای کار هوشمند"}</small></div><button className="sidebar-close" onClick={() => setSidebarOpen(false)}><X size={18} /></button></div>
      <div className="workspace-switcher"><div className="workspace-switcher-icon"><FolderKanban size={16} /></div><div><small>{tr("activeWorkspace", language)}</small><strong>{language === "en" ? "SK Control Room" : language === "tr" ? "SK Kontrol Odası" : "اتاق فرمان SK"}</strong></div><ChevronDown size={15} /></div>
      <nav className="main-nav"><span className="nav-label">{tr("workArea", language)}</span>{navItems.map((item) => <button key={item.key} className={activeView === item.key ? "active" : ""} onClick={() => navigate(item.key)}><item.icon size={17} /><span>{getLabel(item, language)}</span>{item.key === "inbox" && <em>۱</em>}</button>)}{isAdmin && <><span className="nav-label nav-admin-label">{tr("ownerPreview", language)}</span><button className={activeView === "admin" ? "active" : ""} onClick={() => navigate("admin")}><LayoutDashboard size={17} /><span>{tr("admin", language)}</span><span className="admin-badge">پیش‌نمایش</span></button></>}</nav>
      <div className="sidebar-bottom"><div className="quota-mini"><div className="quota-head"><span>{tr("usage", language)}</span><StatusPill status="disabled" label={tr("unconfigured", language)} /></div><strong>—</strong><small>{tr("quotaNotConfigured", language)}</small></div><button className="sidebar-link" onClick={() => navigate("settings")}><Settings2 size={16} /> {tr("settings", language)}</button><button className="sidebar-link"><CircleDot size={16} /> {tr("help", language)} <ArrowUpRight size={13} /></button><button className="sidebar-link" onClick={onSignOut}><LogOut size={16} /> {tr("signOut", language)}</button></div>
      <div className="profile-chip"><div className="profile-avatar">س</div><div><strong>سیاوش</strong><small>{tr("ownerAccount", language)}</small></div><MoreHorizontal size={16} /></div>
    </aside>
    {sidebarOpen && <button className="sidebar-overlay" aria-label={tr("closeMenu", language)} onClick={() => setSidebarOpen(false)} />}
    <main className="main-area">
      <header className="topbar"><div className="topbar-left"><button className="mobile-menu" onClick={() => setSidebarOpen(true)}><Menu size={20} /></button><div className="breadcrumb"><span>SK</span><span>/</span><strong>{pageTitle}</strong></div></div><div className="topbar-actions"><div className="secure-status"><span className="secure-dot" /> {tr("privateEnvironment", language)}</div><div className="language-select"><Languages size={15} /><select value={language} onChange={(event) => setLanguage(event.target.value as Language)} aria-label={tr("language", language)}><option value="fa">{languageLabels.fa}</option><option value="en">{languageLabels.en}</option><option value="tr">{languageLabels.tr}</option></select><ChevronDown size={13} /></div><button className="notification-button"><Inbox size={18} /><span /></button><button className="top-avatar">س</button></div></header>
      <div className="page-content">{activeView === "chat" && <ChatView language={language} onOpenSettings={() => navigate("admin")} />}{activeView === "workspaces" && <WorkspacesView />}{activeView === "files" && <FilesView />}{activeView === "inbox" && <InboxView />}{activeView === "usage" && <UsageView />}{activeView === "admin" && <AdminView />}{activeView === "settings" && <SettingsView language={language} onLanguageChange={setLanguage} />}</div>
    </main>
  </div></LanguageContext.Provider>;
=======
  return (
    <LanguageContext.Provider value={language}>
      <div className="app-shell sk-dark">

        {/* ── Sidebar ── */}
        <aside className={`sidebar ${sidebarOpen ? "open" : ""}`}>
          <div className="brand">
            <div className="brand-mark"><span>S</span><span>K</span></div>
            <div>
              <strong>ai.skteam</strong>
              <small>
                {language === "en" ? "intelligent workspace"
                  : language === "tr" ? "akıllı çalışma alanı"
                  : "فضای کار هوشمند"}
              </small>
            </div>
            <button className="sidebar-close" aria-label="close" onClick={() => setSidebarOpen(false)}>
              <X size={18} />
            </button>
          </div>

          <div className="workspace-switcher">
            <div className="workspace-switcher-icon"><FolderKanban size={16} /></div>
            <div>
              <small>{tr("activeWorkspace", language)}</small>
              <strong>
                {language === "en" ? "SK Control Room"
                  : language === "tr" ? "SK Kontrol Odası"
                  : "اتاق فرمان SK"}
              </strong>
            </div>
            <ChevronDown size={15} />
          </div>

          <nav className="main-nav">
            <span className="nav-label">{tr("workArea", language)}</span>
            {navItems.map((item) => (
              <button
                key={item.key}
                className={activeView === item.key ? "active" : ""}
                onClick={() => navigate(item.key)}
              >
                <item.icon size={17} />
                <span>{getLabel(item, language)}</span>
                {item.key === "inbox" && <em>۱</em>}
              </button>
            ))}
            {isAdmin && (
              <>
                <span className="nav-label nav-admin-label">{tr("ownerPreview", language)}</span>
                <button
                  className={activeView === "admin" ? "active" : ""}
                  onClick={() => navigate("admin")}
                >
                  <LayoutDashboard size={17} />
                  <span>{tr("admin", language)}</span>
                </button>
              </>
            )}
          </nav>

          <div className="sidebar-bottom">
            <button className="sidebar-link" onClick={() => navigate("settings")}>
              <Settings2 size={16} /> {tr("settings", language)}
            </button>
            <button className="sidebar-link">
              <CircleDot size={16} /> {tr("help", language)} <ArrowUpRight size={13} />
            </button>
            <button className="sidebar-link" onClick={onSignOut}>
              <LogOut size={16} /> {tr("signOut", language)}
            </button>
          </div>

          <div className="profile-chip">
            <div className="profile-avatar">س</div>
            <div>
              <strong>سیاوش</strong>
              <small>{tr("ownerAccount", language)}</small>
            </div>
            <MoreHorizontal size={16} />
          </div>
        </aside>

        {sidebarOpen && (
          <button
            className="sidebar-overlay"
            aria-label={tr("closeMenu", language)}
            onClick={() => setSidebarOpen(false)}
          />
        )}

        {/* ── Main ── */}
        <main className="main-area">
          <header className="topbar">
            <div className="topbar-left">
              <button className="mobile-menu" onClick={() => setSidebarOpen(true)}>
                <Menu size={20} />
              </button>
              <div className="breadcrumb">
                <span>SK</span><span>/</span><strong>{pageTitle}</strong>
              </div>
            </div>
            <div className="topbar-actions">
              <div className="secure-status">
                <span className="secure-dot" /> {tr("privateEnvironment", language)}
              </div>
              <div className="language-select">
                <Languages size={15} />
                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value as Language)}
                  aria-label={tr("language", language)}
                >
                  <option value="fa">{languageLabels.fa}</option>
                  <option value="en">{languageLabels.en}</option>
                  <option value="tr">{languageLabels.tr}</option>
                </select>
                <ChevronDown size={13} />
              </div>
              <button className="top-avatar">س</button>
            </div>
          </header>

          <div className="page-content">
            {activeView === "studio"     && <UnifiedStudio language={language} />}
            {activeView === "workspaces" && <WorkspacesView />}
            {activeView === "files"      && <FilesView />}
            {activeView === "inbox"      && <InboxView />}
            {activeView === "usage"      && <UsageView />}
            {activeView === "admin"      && <AdminView />}
            {activeView === "settings"   && (
              <SettingsView language={language} onLanguageChange={setLanguage} />
            )}
          </div>
        </main>

      </div>
    </LanguageContext.Provider>
  );
>>>>>>> 9081800 (Apply Unified Studio, Dark Theme, and Views)
}
