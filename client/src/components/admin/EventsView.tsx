import { useCallback, useEffect, useState } from "react";
import { Activity, RefreshCw } from "lucide-react";
import { authenticatedFetch } from "@/lib/api";
import { useScrollMemory } from "@/lib/persistentState";
import { formatShortTime, shortAction } from "@/lib/shortTime";

type Event = { id: string; action: string; created_at: string };
const PAGE = 100;

/** The full event history, on its own page, so the overview card can stay short. */
export default function EventsView() {
  const [events, setEvents] = useState<Event[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [done, setDone] = useState(false);
  const listRef = useScrollMemory<HTMLDivElement>("events-list");

  const load = useCallback(async (offset: number) => {
    setLoading(true);
    setFailed(false);
    const response = await authenticatedFetch(`/api/admin/audit?limit=${PAGE}&offset=${offset}`);
    if (!response.ok) { setFailed(true); setLoading(false); return; }
    const payload = (await response.json()) as { events?: Event[] };
    const rows = payload.events ?? [];
    setEvents(current => (offset === 0 ? rows : [...current, ...rows]));
    setDone(rows.length < PAGE);
    setLoading(false);
  }, []);

  useEffect(() => { void load(0); }, [load]);

  return (
    <div className="page-view events-view">
      <div className="admin-panel">
        <div className="card-title-row">
          <div><span className="eyebrow">audit log</span><h1>همهٔ رویدادها</h1></div>
          <button className="sk-ghost catalog-btn" onClick={() => void load(0)} disabled={loading}><RefreshCw size={15} />تازه‌سازی</button>
        </div>
        <p className="panel-lead">هر رویداد یک خط: زمان کوتاه، کار انجام‌شده و کد فنی. هیچ مقدار secret در این صفحه نیست.</p>
        {failed && <div className="provider-wizard-alert" role="alert">خواندن رویدادها انجام نشد.</div>}
        {events.length === 0 && !loading && !failed ? (
          <div className="empty-audit"><Activity size={24} /><strong>رویدادی ثبت نشده است.</strong></div>
        ) : (
          <div className="audit-events-list is-full" role="list" ref={listRef}>
            {events.map(event => (
              <div className="audit-event-row" role="listitem" key={event.id}>
                <span className="audit-event-time">{formatShortTime(event.created_at)}</span>
                <span className="audit-event-action" dir="auto">{shortAction(event.action)}</span>
                <span className="audit-event-code" dir="ltr">{event.action}</span>
              </div>
            ))}
          </div>
        )}
        {!done && (
          <button className="audit-all-btn" onClick={() => void load(events.length)} disabled={loading}>
            {loading ? "در حال خواندن…" : "رویدادهای بیشتر"}
          </button>
        )}
      </div>
    </div>
  );
}
