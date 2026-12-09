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
