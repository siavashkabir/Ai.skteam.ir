import { useCallback, useEffect, useState } from "react";
import { Laptop, LogOut, ShieldCheck } from "lucide-react";
import { authenticatedFetch } from "@/lib/api";
import { formatShortTime } from "@/lib/shortTime";

type Row = { id: string; device: string; browser: string; created_at: string; last_seen_at: string; revoked_at: string | null; current: boolean };

/** Active sessions of this member, with one button to close a device. */
export default function SessionsPanel() {
  const [rows, setRows] = useState<Row[]>([]);
  const [idleDays, setIdleDays] = useState(30);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const response = await authenticatedFetch("/api/sessions");
    if (!response.ok) return;
    const payload = (await response.json()) as { sessions?: Row[]; idleDays?: number };
    setRows(payload.sessions ?? []);
    setIdleDays(payload.idleDays ?? 30);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const revoke = async (row: Row) => {
    setBusy(true);
    const response = await authenticatedFetch(`/api/sessions/${row.id}/revoke`, { method: "POST" });
    setNotice(response.ok
      ? row.current ? "این نشست بسته شد؛ برای ادامه دوباره وارد شو." : "آن نشست بسته شد."
      : "بستن نشست انجام نشد؛ دوباره تلاش کن.");
    await load();
    setBusy(false);
  };

  const active = rows.filter(row => !row.revoked_at);

  return (
    <div className="settings-panel sessions-panel">
      <div className="panel-icon mint"><Laptop size={18} /></div>
      <div className="settings-panel-body">
        <h2>دستگاه‌ها و نشست‌ها</h2>
        <p>هر مرورگری که وارد شده اینجاست. نشست تازه، نشست‌های بی‌استفادهٔ بیش از {idleDays.toLocaleString("fa-IR")} روز را خودش می‌بندد.</p>
        {active.length === 0 && <p className="pane-hint">نشست فعالی ثبت نشده است.</p>}
        <div className="session-list">
          {active.map(row => (
            <div className="session-row" key={row.id}>
              <span className="session-icon"><ShieldCheck size={14} /></span>
              <div>
                <strong>{row.device} · {row.browser}{row.current ? " (همین دستگاه)" : ""}</strong>
                <small>آخرین فعالیت: {formatShortTime(row.last_seen_at)}</small>
              </div>
              <button className="sk-ghost catalog-btn" disabled={busy} onClick={() => void revoke(row)}>
                <LogOut size={13} /> بستن نشست
              </button>
            </div>
          ))}
        </div>
        {notice && <p className="settings-message" role="status">{notice}</p>}
      </div>
    </div>
  );
}
