import { useCallback, useEffect, useState } from "react";
import { Brain, Loader2, Trash2 } from "lucide-react";
import { authenticatedFetch } from "@/lib/api";

type Item = { id: string; kind: "name" | "fact" | "preference"; body: string; updated_at?: string };

const KIND_FA: Record<Item["kind"], string> = { name: "نام", fact: "چیز مهم", preference: "ترجیح" };

/** The member's own memory: switch, list, forget one item, clear all. */
export default function MemoryPanel() {
  const [enabled, setEnabled] = useState(true);
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    const response = await authenticatedFetch("/api/memory");
    if (response.ok) {
      const payload = (await response.json()) as { enabled: boolean; items: Item[] };
      setEnabled(payload.enabled);
      setItems(payload.items ?? []);
    }
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const toggle = async () => {
    const next = !enabled;
    setBusy(true);
    const response = await authenticatedFetch("/api/memory/toggle", { method: "POST", body: JSON.stringify({ enabled: next }) });
    if (response.ok) { setEnabled(next); setNotice(next ? "حافظه روشن شد." : "حافظه خاموش شد؛ دیگر چیزی ذخیره نمی‌شود."); }
    else setNotice("تغییر حافظه انجام نشد.");
    setBusy(false);
  };

  const forget = async (item: Item) => {
    setBusy(true);
    const response = await authenticatedFetch(`/api/memory/${item.id}`, { method: "DELETE" });
    if (response.ok) { setItems(current => current.filter(row => row.id !== item.id)); setNotice("آن مورد فراموش شد."); }
    else setNotice("فراموش کردن انجام نشد.");
    setBusy(false);
  };

  const clear = async () => {
    if (!window.confirm("همهٔ حافظه پاک شود؟")) return;
    setBusy(true);
    const response = await authenticatedFetch("/api/memory", { method: "DELETE" });
    if (response.ok) { setItems([]); setNotice("حافظه پاک شد."); }
    else setNotice("پاک کردن انجام نشد.");
    setBusy(false);
  };

  return (
    <div className="settings-panel memory-panel">
      <div className="panel-icon violet"><Brain size={18} /></div>
      <div className="settings-panel-body">
        <div className="memory-head">
          <h2>حافظهٔ گفتگو</h2>
          <label className="switch-line">
            <input type="checkbox" checked={enabled} disabled={busy} onChange={() => void toggle()} />
            {enabled ? "روشن" : "خاموش"}
          </label>
        </div>
        <p>نام، چیزهایی که خودت گفتی مهم‌اند و ترجیح‌هایت اینجا می‌مانند تا جواب‌ها شخصی‌تر شوند. این حافظه فقط برای حساب خودت است و به هیچ عضو دیگری نمی‌رسد.</p>
        {loading && <p className="pane-hint"><Loader2 size={13} className="spin" /> در حال خواندن…</p>}
        {!loading && items.length === 0 && <p className="pane-hint">هنوز چیزی به خاطر سپرده نشده است.</p>}
        {items.map(item => (
          <div className="memory-row" key={item.id}>
            <span className={`memory-kind ${item.kind}`}>{KIND_FA[item.kind]}</span>
            <span dir="auto">{item.body}</span>
            <button className="local-model-delete" disabled={busy} onClick={() => void forget(item)}><Trash2 size={13} /> فراموش کن</button>
          </div>
        ))}
        {items.length > 0 && <button className="share-revoke" disabled={busy} onClick={() => void clear()}>پاک کردن همه</button>}
        {notice && <p className="settings-message" role="status">{notice}</p>}
      </div>
    </div>
  );
}
