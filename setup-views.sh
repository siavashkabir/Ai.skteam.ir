#!/bin/bash

echo "Creating View components..."

cat > client/src/components/views/WorkspacesView.tsx << 'EOF'
import { useState, useEffect } from "react";
import { FolderKanban, Plus, Files, GitBranch, ArrowUpRight, ShieldCheck, MoreHorizontal } from "lucide-react";
import { authenticatedFetch } from "../../lib/api";
import { useUiLanguage } from "../../contexts/LanguageContext";
import { tr } from "../../lib/i18n";

export default function WorkspacesView() {
  const language = useUiLanguage();
  const [workspaces, setWorkspaces] = useState<any[]>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  
  const load = async () => { const res = await authenticatedFetch("/api/workspaces"); if (res.ok) setWorkspaces((await res.json()).workspaces); };
  useEffect(() => { void load(); }, []);
  
  const create = async () => { if (!name.trim()) return; const res = await authenticatedFetch("/api/workspaces", { method: "POST", body: JSON.stringify({ name, slug: name, description }) }); if (res.ok) { setName(""); setDescription(""); setShowCreate(false); await load(); } };
  
  return (
    <div className="page-view">
      <div className="section-heading"><div><div className="eyebrow">فضای شخصی</div><h1>workspaceها</h1></div><button className="sk-primary" onClick={() => setShowCreate(!showCreate)}><Plus size={16} /> {tr("newWorkspace", language)}</button></div>
      {showCreate && <div className="settings-panel"><div className="auth-form"><input placeholder="نام" value={name} onChange={e => setName(e.target.value)} /><input placeholder="توضیح" value={description} onChange={e => setDescription(e.target.value)} /><button className="sk-primary" onClick={create}>{tr("createWorkspace", language)}</button></div></div>}
      <div className="workspace-grid">{workspaces.map((w, i) => <div className="workspace-card" key={w.id}><div className={`workspace-cover ${["coral", "mint", "gold", "violet"][i % 4]}`}><div className="cover-grid" /><div className="workspace-cover-top"><span className="workspace-tag">PRIVATE</span></div><div className="cover-icon"><FolderKanban size={22} /></div></div><div className="workspace-card-body"><div className="workspace-card-title"><div><h3>{w.name}</h3><span>{w.slug}</span></div></div><p>{w.description || "بدون توضیح"}</p><div className="workspace-card-foot"><span className="text-link">باز کردن <ArrowUpRight size={14} /></span><span>مالک</span></div></div></div>)}</div>
    </div>
  );
}
EOF

cat > client/src/components/views/FilesView.tsx << 'EOF'
import { useState, useEffect, useRef } from "react";
import { UploadCloud, Search, SlidersHorizontal, ChevronDown, LockKeyhole, FileText, Download, MoreHorizontal, Database } from "lucide-react";
import { supabase } from "../../lib/supabase";
import { authenticatedFetch } from "../../lib/api";
import { useUiLanguage } from "../../contexts/LanguageContext";
import { tr } from "../../lib/i18n";

export default function FilesView() {
  const language = useUiLanguage();
  const [files, setFiles] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  
  const load = async () => { if (!supabase) return; const { data } = await supabase.from("files").select("*").order("created_at", { ascending: false }); setFiles(data ?? []); };
  useEffect(() => { void load(); }, []);
  
  return (
    <div className="page-view">
      <div className="section-heading"><div><h1>فایل‌ها و رسانه‌ها</h1></div><button className="sk-primary" onClick={() => inputRef.current?.click()} disabled={busy}><UploadCloud size={16} /> بارگذاری</button></div>
      <div className="file-table"><div className="file-row file-header"><span>نام فایل</span><span>نوع</span><span>حجم</span><span>تاریخ</span><span /></div>{files.map(f => <div className="file-row" key={f.id}><div className="file-name"><span className="file-icon mint"><FileText size={17} /></span><div><strong>{f.original_name}</strong></div></div><span>{f.mime_type}</span><span>{(f.size_bytes / 1024).toFixed(1)} KB</span><span>{new Date(f.created_at).toLocaleDateString("fa-IR")}</span></div>)}</div>
    </div>
  );
}
EOF

cat > client/src/components/views/InboxView.tsx << 'EOF'
import { useState, useEffect } from "react";
import { Inbox, ShieldCheck, Bot, LockKeyhole, Send } from "lucide-react";
import { authenticatedFetch } from "../../lib/api";
import { useUiLanguage } from "../../contexts/LanguageContext";

export default function InboxView() {
  const [inbox, setInbox] = useState<any[]>([]);
  const [selected, setSelected] = useState<string>();
  
  useEffect(() => { void authenticatedFetch("/api/inbox").then(async res => { if (res.ok) { const p = await res.json(); setInbox(p.messages); setSelected(p.messages[0]?.id); } }); }, []);
  const current = inbox.find(i => i.id === selected) || inbox[0];

  return (
    <div className="page-view">
      <div className="section-heading"><div><h1>صندوق پیام</h1></div></div>
      {!current ? <div className="empty-note"><Inbox size={18} /><div><strong>صندوق خالی است</strong></div></div> : <div className="inbox-layout"><div className="inbox-list">{inbox.map(i => <button className={`inbox-item ${selected === i.id ? "selected" : ""}`} onClick={() => setSelected(i.id)} key={i.id}><strong>{i.title}</strong><p>{i.body}</p></button>)}</div><div className="inbox-detail"><h2>{current.title}</h2><p>{current.body}</p></div></div>}
    </div>
  );
}
EOF

cat > client/src/components/views/UsageView.tsx << 'EOF'
import { useState, useEffect } from "react";
import { Zap, Activity, Clock3, WalletCards, Download, Check, AlertTriangle } from "lucide-react";
import { authenticatedFetch } from "../../lib/api";
import { useUiLanguage } from "../../contexts/LanguageContext";

export default function UsageView() {
  const [balance, setBalance] = useState<number | null>(null);
  const [entries, setEntries] = useState<any[]>([]);
  
  useEffect(() => { void authenticatedFetch("/api/usage").then(async res => { if (res.ok) { const p = await res.json(); setBalance(p.balance); setEntries(p.entries); } }); }, []);

  return (
    <div className="page-view">
      <div className="section-heading"><div><h1>اعتبار و مصرف</h1></div></div>
      <div className="metrics-grid"><div className="metric-card metric-coral"><div className="metric-top"><span>اعتبار</span><Zap size={16} /></div><strong>{balance === null ? "..." : balance}</strong></div></div>
    </div>
  );
}
EOF

cat > client/src/components/views/AdminView.tsx << 'EOF'
import { useState } from "react";
import { LayoutDashboard, ServerCog, Database, SlidersHorizontal, ShieldCheck, Bot, Wand2, Music2, Users } from "lucide-react";
import { useUiLanguage } from "../../contexts/LanguageContext";

export default function AdminView() {
  const language = useUiLanguage();
  const [tab, setTab] = useState("overview");
  const tabs = [{ id: "overview", icon: LayoutDashboard, label: "نمای کلی" }, { id: "models", icon: ServerCog, label: "مدل‌ها" }, { id: "catalog", icon: Database, label: "کاتالوگ" }];

  return (
    <div className="page-view admin-view">
      <div className="section-heading"><div><h1>پنل مدیریت</h1></div></div>
      <div className="admin-tabs">{tabs.map(t => <button className={tab === t.id ? "active" : ""} onClick={() => setTab(t.id)} key={t.id}><t.icon size={16} />{t.label}</button>)}</div>
      <div className="admin-panel" style={{ padding: 20 }}>
        <h2>پنل مدیریت در حال بازسازی...</h2>
        <p>کدهای کامل پنل در سند بعدی Fable اعمال خواهد شد.</p>
      </div>
    </div>
  );
}
EOF

cat > client/src/components/views/SettingsView.tsx << 'EOF'
import { useUiLanguage } from "../../contexts/LanguageContext";
import { Languages, Bot, GitBranch, Check } from "lucide-react";
import { tr } from "../../lib/i18n";

export default function SettingsView({ language, onLanguageChange }: { language: any, onLanguageChange: any }) {
  return (
    <div className="page-view">
      <div className="section-heading"><div><h1>تنظیمات</h1></div></div>
      <div className="settings-panel"><h2>زبان رابط</h2><div className="language-options">
        {(['fa', 'en', 'tr'] as const).map(l => <button key={l} className={language === l ? "selected" : ""} onClick={() => onLanguageChange(l)}>{l === 'fa' ? 'فارسی' : l === 'en' ? 'English' : 'Türkçe'}{language === l && <Check size={15} />}</button>)}
      </div></div>
    </div>
  );
}
EOF
echo "All views created successfully!"
