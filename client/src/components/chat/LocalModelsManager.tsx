import { useCallback, useEffect, useState } from "react";
import { HardDrive, Loader2, RefreshCw, Trash2 } from "lucide-react";
import { LOCAL_MODELS, formatMegabytes, type LocalModelInfo } from "@/lib/localModels";
import { listInstalledModels, type ModelStatus } from "@/lib/modelStore";

type Row = { model: LocalModelInfo; status: ModelStatus };

/** «مدیر مدل»: what is on this device, how much space it uses, and one button to delete it. */
export default function LocalModelsManager() {
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setBusy(true);
    const statuses = await listInstalledModels(LOCAL_MODELS.map(model => model.id));
    setRows(LOCAL_MODELS.map((model, index) => ({ model, status: statuses[index] })));
    setBusy(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const remove = async (model: LocalModelInfo) => {
    if (!window.confirm(`مدل «${model.label}» از این دستگاه حذف شود؟`)) return;
    const { deleteModel } = await import("@/lib/modelStore");
    await deleteModel(model.id);
    setNotice("مدل حذف شد.");
    await load();
  };

  return (
    <div className="page-view">
      <div className="card-title-row">
        <div><span className="eyebrow">مدل محلی</span><h2>مدیر مدل</h2></div>
        <button className="sk-ghost catalog-btn" onClick={() => void load()} disabled={busy}>
          {busy ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />} تازه‌سازی
        </button>
      </div>
      <p className="panel-lead">فایل مدل مستقیم از منبع عمومی دانلود می‌شود و در همین مرورگر می‌ماند. هیچ فایل مدلی از مسیر آپلود پنل رد نمی‌شود. دانلود تکه‌تکه است و با قطع شدن اینترنت از همان جا ادامه می‌یابد.</p>
      {notice && <p className="settings-message" role="status">{notice}</p>}
      <div className="local-models-table">
        <div className="local-models-head"><span>مدل</span><span>حجم مدل</span><span>روی دستگاه</span><span>وضعیت</span><span /></div>
        {rows.map(({ model, status }) => (
          <div className="local-models-row" key={model.id}>
            <span><strong>{model.label}</strong><small>{model.recommended ? "پیشنهادشده" : "اختیاری"} · حافظهٔ لازم {model.ramGb.toLocaleString("fa-IR")} گیگابایت</small></span>
            <span>{model.downloadMb.toLocaleString("fa-IR")} MB</span>
            <span>{status.bytes > 0 ? formatMegabytes(status.bytes) : "—"}</span>
            <span className={status.complete ? "is-ok" : status.bytes > 0 ? "is-partial" : ""}>
              {status.complete ? "نصب‌شده" : status.bytes > 0 ? `ناقص (${Math.round((status.bytes / (status.total || 1)) * 100)}٪)` : "دانلود نشده"}
            </span>
            <span>
              {status.bytes > 0
                ? <button className="local-model-delete" onClick={() => void remove(model)}><Trash2 size={13} /> حذف</button>
                : <span className="pane-hint"><HardDrive size={13} /> —</span>}
            </span>
          </div>
        ))}
      </div>
      <p className="pane-hint">اگر مدل ناقص ماند، از کارت «مدل روی دستگاه» در چت دکمهٔ «ادامهٔ دانلود» را بزن.</p>
    </div>
  );
}
