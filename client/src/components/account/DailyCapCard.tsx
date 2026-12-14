import { useEffect, useState } from "react";
import { Gauge } from "lucide-react";
import { authenticatedFetch } from "@/lib/api";

type Limits = { dailyMessageLimit: number | null; dailyTokenLimit: number | null; messagesUsedToday: number; tokensUsedToday: number };

/** The member's own daily caps, in plain Persian, with a kind warning when a cap is full. */
export default function DailyCapCard() {
  const [limits, setLimits] = useState<Limits | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    void authenticatedFetch("/api/me/limits").then(async response => {
      if (response.ok) setLimits((await response.json()) as Limits);
      else setFailed(true);
    });
  }, []);

  const full = limits ? (limits.dailyMessageLimit !== null && limits.messagesUsedToday >= limits.dailyMessageLimit)
    || (limits.dailyTokenLimit !== null && limits.tokensUsedToday >= limits.dailyTokenLimit) : false;

  const number = (value: number) => value.toLocaleString("fa-IR");

  return (
    <div className="settings-panel daily-cap-panel">
      <div className="panel-icon gold"><Gauge size={18} /></div>
      <div className="settings-panel-body">
        <h2>سقف مصرف روزانه</h2>
        {failed && <p className="pane-hint is-warn">خواندن سقف انجام نشد.</p>}
        {!limits && !failed && <p className="pane-hint">در حال خواندن…</p>}
        {limits && (
          <>
            <p>
              {limits.dailyMessageLimit === null
                ? "سقف پیام تعیین نشده است."
                : `پیام امروز: ${number(limits.messagesUsedToday)} از ${number(limits.dailyMessageLimit)}`}
              {" · "}
              {limits.dailyTokenLimit === null
                ? "سقف توکن تعیین نشده است."
                : `توکن امروز: ${number(limits.tokensUsedToday)} از ${number(limits.dailyTokenLimit)}`}
            </p>
            {full && <p className="daily-cap-full" role="status">سقف امروزت پر شد؛ فردا دوباره امتحان کن.</p>}
            <p className="pane-hint">این سقف را مدیر تعیین می‌کند. اگر لازم داری بیشتر شود، از صندوق پیام به مدیر بگو.</p>
          </>
        )}
      </div>
    </div>
  );
}
