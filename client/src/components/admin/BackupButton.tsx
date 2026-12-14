import { useState } from "react";
import { Database, Loader2 } from "lucide-react";
import { authenticatedFetch } from "@/lib/api";

/** One click: the server builds a JSON backup and the browser downloads it. */
export default function BackupButton() {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  const download = async () => {
    setBusy(true);
    setNotice("");
    const response = await authenticatedFetch("/api/admin/backup");
    if (!response.ok) {
      const payload = await response.json().catch(() => ({})) as { error?: string };
      setNotice(payload.error === "BACKUP_TOO_LARGE" ? "بکاپ بزرگ‌تر از سقف ۸ مگابایت شد؛ بازهٔ کمتری لازم است." : "گرفتن بکاپ انجام نشد.");
      setBusy(false);
      return;
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `skteam-backup-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
    setNotice("فایل بکاپ دانلود شد. هیچ کلید حساسی در آن نیست.");
    setBusy(false);
  };

  return (
    <div className="admin-panel backup-panel">
      <div className="card-title-row">
        <div><span className="eyebrow">بکاپ</span><h2>گرفتن بکاپ کامل</h2></div>
        <button className="sk-ghost catalog-btn" onClick={() => void download()} disabled={busy}>
          {busy ? <Loader2 size={15} className="spin" /> : <Database size={15} />} گرفتن بکاپ
        </button>
      </div>
      <p className="panel-lead">فایل JSON شامل گفتگوها، پیام‌ها، مدل‌ها، ارائه‌دهنده‌ها و تنظیمات پروفایل‌هاست. کلید و رمز هیچ‌جا در آن نیست. سقف حجم ۸ مگابایت و هر بار در گزارش رویداد ثبت می‌شود.</p>
      {notice && <p className="settings-message" role="status">{notice}</p>}
    </div>
  );
}
