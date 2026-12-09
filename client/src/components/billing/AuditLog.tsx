import { useEffect, useState } from "react";
import { Activity, RefreshCw, ShieldCheck } from "lucide-react";
import { authenticatedFetch } from "@/lib/api";

type AuditEvent = {
  id: string;
  actor_id: string | null;
  event_type: string;
  resource_type: string;
  resource_id: string | null;
  outcome: "success" | "denied" | "failure";
  metadata: Record<string, unknown>;
  created_at: string;
};

export default function AuditLog({ language = "fa" }: { language?: "fa" | "en" | "tr" }) {
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [loading, setLoading] = useState(false);

  const t = (fa: string, en: string, tr: string) => (language === "en" ? en : language === "tr" ? tr : fa);

  async function load() {
    setLoading(true);
    try {
      const response = await authenticatedFetch("/api/admin/audit?limit=100");
      if (!response.ok) return;
      const payload = (await response.json()) as { events: AuditEvent[] };
      setEvents(payload.events ?? []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  return (
    <section className="sk-audit-log">
      <div className="sk-audit-title">
        <span>
          <ShieldCheck size={17} />
          {t("رویدادهای امنیتی", "Security events", "Güvenlik olayları")}
        </span>
        <button onClick={() => void load()} disabled={loading}>
          <RefreshCw size={13} className={loading ? "spin" : ""} />
        </button>
      </div>

      {events.length === 0 && !loading && (
        <div className="sk-empty">
          <Activity size={21} />
          <span>
            {t(
              "هنوز رویدادی ثبت نشده است.",
              "No events have been recorded yet.",
              "Henüz olay kaydedilmedi.",
            )}
          </span>
        </div>
      )}

      <div className="sk-audit-list">
        {events.map((event) => (
          <article key={event.id}>
            <span className={`is-${event.outcome}`} />
            <div>
              <strong>{event.event_type}</strong>
              <small>
                {event.resource_type}
                {event.resource_id ? ` · ${event.resource_id}` : ""}
              </small>
            </div>
            <time>{new Date(event.created_at).toLocaleString(language === "fa" ? "fa-IR" : "en-US")}</time>
          </article>
        ))}
      </div>
    </section>
  );
}
