import { useCallback, useEffect, useState } from "react";
import { HardDrive, Loader2, RefreshCw, Trash2 } from "lucide-react";
import { allLocalModels, removeCustomModel, type LocalModelInfo } from "@/lib/localModels";
import { deleteModel, listInstalledModels, type ModelStatus } from "@/lib/modelStore";
import GithubModelSearch from "./GithubModelSearch";

type Row = { model: LocalModelInfo; status: ModelStatus };

/** «مدیر مدل»: what is on this device, how much space it uses, and one button to delete it. */
export default function LocalModelsManager() {
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  const load = useCallback(async (list: LocalModelInfo[] = allLocalModels()) => {
    setBusy(true);
    const statuses = await listInstalledModels(list.map(model => model.id));
    setRows(list.map((model, index) => ({ model, status: statuses[index] })));
    setBusy(false);
  }, []);

  useEffect(() => {
    void load();
    const sync = () => void load();
    window.addEventListener("sk-local-models-changed", sync);
    return () => window.removeEventListener("sk-local-models-changed", sync);
  }, [load]);

  const remove = async (model: LocalModelInfo) => {
    if (!window.confirm(`مدل «${model.label}» از این دستگاه حذف شود؟`)) return;
    await deleteModel(model.id);
    if (model.custom) removeCustomModel(model.id);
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
      <p className="panel-lead">فایل مدل از مسیر عمومی پنل دانلود می‌شود و در همین مرورگر می‌ماند. دانلود تکه‌تکه است و با قطع شدن اینترنت از همان جا ادامه می‌یابد.</p>
      {notice && <p className="settings-message" role="status">{notice}</p>}
      <GithubModelSearch language="fa" />
      <div className="local-models-table">
        <div className="local-models-head"><span>مدل</span><span>حجم مدل</span><span>روی دستگاه</span><span>وضعیت</span><span /></div>
        {rows.map(({ model, status }) => (
          <div className="local-models-row" key={model.id}>
            <span><strong>{model.label}</strong><small>{model.custom ? "از گیت‌هاب" : model.recommended ? "پیشنهادشده" : "اختیاری"} · حافظهٔ لازم {model.ramGb.toLocaleString("fa-IR")} گیگابایت</small></span>
            <span>{model.downloadMb.toLocaleString("fa-IR")} MB</span>
            <span>{status.bytes > 0 ? formatMegabytes(status.bytes) : "—"}</span>
            <span className={status.complete ? "is-ok" : status.bytes > 0 ? "is-partial" : ""}>
              {status.complete ? "نصب‌شده" : status.bytes > 0 ? `ناقص (${Math.round((status.bytes / (status.total || 1)) * 100)}٪)` : "دانلود نشده"}
            </span>
            <span>
              {status.bytes > 0
                ? <button className="local-model-delete" onClick={() => void remove(model)}><Trash2 size={13} /> حذف</button>
                : model.custom
                  ? <button className="local-model-delete" onClick={() => void remove(model)}><Trash2 size={13} /> حذف از فهرست</button>
                  : <span className="pane-hint"><HardDrive size={13} /> —</span>}
            </span>
          </div>
        ))}
      </div>
      <p className="pane-hint">اگر مدل ناقص ماند، از کارت «مدل روی دستگاه» در چت دکمهٔ «ادامهٔ دانلود» را بزن.</p>
    </div>
  );
}

function formatMegabytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "—";
  return `${(bytes / (1024 * 1024)).toFixed(0)} مگابایت`;
}
