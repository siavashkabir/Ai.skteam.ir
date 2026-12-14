import { useEffect, useState } from "react";
import { Activity, ArrowUpRight } from "lucide-react";
import { authenticatedFetch } from "@/lib/api";
import { formatShortTime, shortAction } from "@/lib/shortTime";

type Event = { id: string; action: string; created_at: string };

/**
 * The overview card: only the newest 20 events, in a fixed 320px window with its own scroll.
 * The full history lives on its own page, so the admin page never grows tall and white.
 */
export default function AuditEventsCard() {
  const [events, setEvents] = useState<Event[]>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    void authenticatedFetch("/api/admin/audit?limit=20").then(async response => {
      if (!response.ok) { setFailed(true); return; }
      const payload = (await response.json()) as { events?: Event[] };
      setEvents(payload.events ?? []);
    });
  }, []);

  return (
    <div className="admin-panel audit-panel audit-card">
      <div className="card-title-row">
        <div><span className="eyebrow">audit log</span><h2>آخرین رویدادها</h2></div>
        <Activity size={18} />
      </div>
      {failed ? (
        <div className="empty-audit"><strong>خواندن رویدادها انجام نشد.</strong><span>اتصال به سرور برقرار نشد؛ دوباره صفحه را باز کن.</span></div>
      ) : events.length === 0 ? (
        <div className="empty-audit"><strong>رویدادی ثبت نشده است.</strong><span>بعد از عملیات مدیریتی، رویداد بدون secret در اینجا ثبت می‌شود.</span></div>
      ) : (
        <div className="audit-events-list" role="list">
          {events.slice(0, 20).map(event => (
            <div className="audit-event-row" role="listitem" key={event.id}>
              <span className="audit-event-time">{formatShortTime(event.created_at)}</span>
              <span className="audit-event-action" dir="auto">{shortAction(event.action)}</span>
              <span className="audit-event-code" dir="ltr">{event.action}</span>
            </div>
          ))}
        </div>
      )}
      <button className="audit-all-btn" onClick={() => window.dispatchEvent(new Event("sk-open-events"))}>
        همهٔ رویدادها <ArrowUpRight size={14} />
      </button>
    </div>
  );
}
