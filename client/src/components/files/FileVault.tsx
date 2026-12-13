import { useCallback, useEffect, useRef, useState } from "react";
import { Database, Download, FileArchive, FileText, Image as ImageIcon, Loader2, Music2, RefreshCw, Trash2, UploadCloud, Video, X } from "lucide-react";
import { authenticatedFetch } from "@/lib/api";
import type { Language } from "@/lib/i18n";
import { fileDownloadUrl, fileLimitText, formatBytes, uploadFile, uploadMessage, UploadError } from "@/lib/upload";

type FileRow = { id: string; original_name: string; mime_type: string; size_bytes: number; created_at: string; scan_status?: string | null };

const text: Record<Language, Record<string, string>> = {
  fa: {
    title: "فایل‌ها و رسانه‌ها", desc: "فایل‌ها در فضای خصوصی و امن حساب شما ذخیره می‌شوند. سقف هر فایل ۵۰ مگابایت است.",
    upload: "بارگذاری فایل", uploading: "در حال بارگذاری…", empty: "هنوز فایلی ندارید", emptyHint: "اولین فایل را بارگذاری کنید. عکس، PDF، متن، صدا و ویدیو پشتیبانی می‌شوند.",
    loading: "در حال خواندن فایل‌ها…", failed: "خواندن فهرست فایل‌ها انجام نشد.", retry: "تلاش دوباره", download: "دانلود", remove: "حذف",
    removeConfirm: "این فایل برای همیشه حذف شود؟", search: "جست‌وجوی نام فایل", size: "حجم", type: "نوع", date: "تاریخ", name: "نام فایل",
    done: "فایل بارگذاری شد.", deleted: "فایل حذف شد.",
  },
  en: {
    title: "Files and media", desc: "Files are kept in your private, secure account space. The limit is 50 MB per file.",
    upload: "Upload file", uploading: "Uploading…", empty: "No files yet", emptyHint: "Upload your first file. Images, PDF, text, audio and video are supported.",
    loading: "Loading files…", failed: "The file list could not be loaded.", retry: "Try again", download: "Download", remove: "Delete",
    removeConfirm: "Delete this file permanently?", search: "Search file names", size: "Size", type: "Type", date: "Date", name: "File name",
    done: "The file was uploaded.", deleted: "The file was deleted.",
  },
  tr: {
    title: "Dosyalar ve medya", desc: "Dosyalar özel ve güvenli hesap alanınızda saklanır. Dosya başına sınır 50 MB'tır.",
    upload: "Dosya yükle", uploading: "Yükleniyor…", empty: "Henüz dosya yok", emptyHint: "İlk dosyanızı yükleyin. Görüntü, PDF, metin, ses ve video desteklenir.",
    loading: "Dosyalar yükleniyor…", failed: "Dosya listesi yüklenemedi.", retry: "Tekrar dene", download: "İndir", remove: "Sil",
    removeConfirm: "Bu dosya kalıcı olarak silinsin mi?", search: "Dosya adı ara", size: "Boyut", type: "Tür", date: "Tarih", name: "Dosya adı",
    done: "Dosya yüklendi.", deleted: "Dosya silindi.",
  },
};

function iconFor(mime: string) {
  if (mime.startsWith("image/")) return <ImageIcon size={17} />;
  if (mime.startsWith("video/")) return <Video size={17} />;
  if (mime.startsWith("audio/")) return <Music2 size={17} />;
  if (mime.includes("zip")) return <FileArchive size={17} />;
  return <FileText size={17} />;
}

export default function FileVault({ language }: { language: Language }) {
  const t = (key: string) => (key === "desc" ? fileLimitText(language) : text[language][key] ?? text.fa[key] ?? key);
  const [files, setFiles] = useState<FileRow[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [query, setQuery] = useState("");
  const [progress, setProgress] = useState<{ name: string; percent: number } | null>(null);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setState(current => (current === "ready" ? current : "loading"));
    try {
      const response = await authenticatedFetch("/api/v1/files");
      if (!response.ok) throw new Error("read failed");
      const payload = (await response.json()) as { files: FileRow[] };
      setFiles(payload.files);
      setState("ready");
    } catch {
      setState("error");
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const upload = async (file?: File) => {
    if (!file) return;
    setNotice(null);
    setProgress({ name: file.name, percent: 5 });
    try {
      const uploaded = await uploadFile(file, { onStage: (_stage, percent) => setProgress({ name: file.name, percent }) });
      setFiles(current => [{ id: uploaded.id, original_name: uploaded.name, mime_type: uploaded.mime, size_bytes: uploaded.size, created_at: new Date().toISOString() }, ...current]);
      setNotice({ kind: "ok", text: t("done") });
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof UploadError ? uploadMessage(language, error.code) : uploadMessage(language, "GENERIC") });
    } finally {
      setProgress(null);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const download = async (file: FileRow) => {
    const url = await fileDownloadUrl(file.id);
    if (url) window.open(url, "_blank", "noopener,noreferrer");
    else setNotice({ kind: "error", text: uploadMessage(language, "GENERIC") });
  };

  const remove = async (file: FileRow) => {
    if (!window.confirm(t("removeConfirm"))) return;
    const response = await authenticatedFetch(`/api/v1/files/${file.id}`, { method: "DELETE" });
    if (!response.ok) { setNotice({ kind: "error", text: uploadMessage(language, "GENERIC") }); return; }
    setFiles(current => current.filter(row => row.id !== file.id));
    setNotice({ kind: "ok", text: t("deleted") });
  };

  const shown = files.filter(file => !query.trim() || file.original_name.toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <div className="page-view">
      <input ref={inputRef} type="file" hidden multiple onChange={event => void upload(event.target.files?.[0])} />
      <div className="section-heading">
        <div>
          <div className="eyebrow">SK Team</div>
          <h1>{t("title")}</h1>
          <p>{t("desc")}</p>
        </div>
        <button className="sk-primary" onClick={() => inputRef.current?.click()} disabled={Boolean(progress)}>
          {progress ? <Loader2 size={16} className="spin" /> : <UploadCloud size={16} />}
          {progress ? t("uploading") : t("upload")}
        </button>
      </div>

      {notice && (
        <div className={`save-notice${notice.kind === "error" ? " is-error" : ""}`} role="status">
          {notice.text}
          <button aria-label="close" onClick={() => setNotice(null)}><X size={13} /></button>
        </div>
      )}

      {progress && (
        <div className="upload-progress" role="status">
          <span>{progress.name}</span>
          <progress max={100} value={progress.percent} />
          <strong>{progress.percent}%</strong>
        </div>
      )}

      <div className="file-toolbar">
        <div className="search-box">
          <input value={query} onChange={event => setQuery(event.target.value)} placeholder={t("search")} aria-label={t("search")} />
        </div>
      </div>

      {state === "loading" && <div className="sk-empty"><Loader2 size={18} className="spin" /><span>{t("loading")}</span></div>}
      {state === "error" && (
        <div className="sk-empty" role="alert">
          <span>{t("failed")}</span>
          <button className="sk-primary" onClick={() => void load()}><RefreshCw size={15} />{t("retry")}</button>
        </div>
      )}
      {state === "ready" && shown.length === 0 && (
        <div className="storage-card">
          <div><span className="eyebrow">SK Team</span><strong>{t("empty")}</strong><p>{t("emptyHint")}</p></div>
          <Database size={30} />
        </div>
      )}
      {state === "ready" && shown.length > 0 && (
        <div className="file-table">
          <div className="file-row file-header"><span>{t("name")}</span><span>{t("type")}</span><span>{t("size")}</span><span>{t("date")}</span><span /></div>
          {shown.map(file => (
            <div className="file-row" key={file.id}>
              <div className="file-name">
                <span className="file-icon mint">{iconFor(file.mime_type)}</span>
                <div><strong dir="auto">{file.original_name}</strong><small>{file.mime_type}</small></div>
              </div>
              <span>{file.mime_type.split("/")[0]}</span>
              <span>{formatBytes(Number(file.size_bytes))}</span>
              <span>{new Date(file.created_at).toLocaleDateString(language === "fa" ? "fa-IR" : language === "tr" ? "tr-TR" : "en-US")}</span>
              <div className="row-actions">
                <button onClick={() => void download(file)} aria-label={t("download")} title={t("download")}><Download size={15} /></button>
                <button onClick={() => void remove(file)} aria-label={t("remove")} title={t("remove")}><Trash2 size={15} /></button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
