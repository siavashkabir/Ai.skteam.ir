import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { AlertTriangle, RefreshCw, Send, TrendingUp } from "lucide-react";
import { authenticatedFetch } from "@/lib/api";

export const TRADE_REFRESH_MS = 30_000;

export type TradeUnit = "IRR" | "USD";
export type TradeSourceStatus = "ok" | "missing_key" | "quota" | "error" | "not_checked";

export type TradeItem = {
  id: string;
  labelFa: string;
  value: number | null;
  unit: TradeUnit;
  changePercent: number | null;
  updatedAt: string | null;
  source: string | null;
  sourceLabel: string | null;
  errorFa: string | null;
};

export type TradeSourceHealth = {
  source: string;
  labelFa: string;
  status: TradeSourceStatus;
  hasKey: boolean;
  needsKey: boolean;
  keyName: string | null;
  lastAnsweredAt: string | null;
  lastCheckedAt: string | null;
  errorFa: string | null;
};

export type TradePrices = {
  fetchedAt: string;
  items: TradeItem[];
  sources: TradeSourceHealth[];
};

export type TradeAskResult = {
  answer: string;
  quotes: TradeItem[];
  toolCalls?: string[];
  model?: string | null;
};

export function formatTradeValue(value: number, unit: TradeUnit): string {
  if (unit === "USD") {
    return value.toLocaleString("fa-IR", { maximumFractionDigits: value < 1 ? 6 : 2 });
  }
  return Math.round(value).toLocaleString("fa-IR");
}

export function formatTimeFa(iso: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return "—";
  return date.toLocaleString("fa-IR", {
    timeZone: "Asia/Tehran",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function statusLabel(source: TradeSourceHealth): string {
  if (source.status === "ok") return "وصل است";
  if (source.status === "missing_key") return "کلید ندارد";
  if (source.status === "quota") return "سهمیه تمام شده";
  if (source.status === "error") return "خطا";
  return "بررسی نشده";
}

function statusTone(source: TradeSourceHealth): "ok" | "warn" | "bad" | "idle" {
  if (source.status === "ok") return "ok";
  if (source.status === "missing_key") return "warn";
  if (source.status === "quota" || source.status === "error") return "bad";
  return "idle";
}

function quoteDetail(item: TradeItem): string {
  if (item.value === null || !item.sourceLabel) {
    return item.errorFa || "قیمت این مورد از منابع فعلی در دسترس نیست.";
  }
  return "";
}

export function TradeBoard({
  data,
  loading,
  error,
  refreshing,
  onRefresh,
}: {
  data: TradePrices | null;
  loading: boolean;
  error: string | null;
  refreshing: boolean;
  onRefresh: () => void;
}) {
  if (loading && !data) {
    return (
      <div className="trade-empty" role="status">
        <RefreshCw size={18} className="trade-spin" />
        <span>در حال گرفتن قیمت‌ها از منابع…</span>
      </div>
    );
  }
  if (error && !data) {
    return (
      <div className="trade-empty trade-empty-error" role="alert">
        <AlertTriangle size={20} />
        <div>
          <strong>{error}</strong>
          <p>هیچ عددی نمایش داده نشد؛ می‌توانی دوباره تلاش کنی.</p>
        </div>
        <button type="button" className="trade-refresh" onClick={onRefresh} disabled={refreshing}>
          <RefreshCw size={15} className={refreshing ? "trade-spin" : ""} />
          تازه‌سازی
        </button>
      </div>
    );
  }
  if (!data) return null;
  const okSources = data.sources.filter(source => source.status === "ok").length;
  return (
    <>
      <div className="trade-topline">
        <span>
          <TrendingUp size={15} />
          آخرین دریافت: {formatTimeFa(data.fetchedAt)}
        </span>
        <span className="trade-refresh-note">به‌روزرسانی خودکار هر ۳۰ ثانیه · {okSources} منبع وصل</span>
        <button type="button" className="trade-refresh" onClick={onRefresh} disabled={refreshing}>
          <RefreshCw size={15} className={refreshing ? "trade-spin" : ""} />
          {refreshing ? "در حال تازه‌سازی…" : "تازه‌سازی"}
        </button>
      </div>
      {error && (
        <div className="trade-inline-error" role="alert">
          <AlertTriangle size={15} />
          <span>{error} آخرین قیمت‌های موفق همچنان نمایش داده می‌شوند.</span>
        </div>
      )}
      <div className="trade-grid">
        {data.items.map(item => {
          const hasValue = item.value !== null && item.source !== null && item.sourceLabel !== null;
          const change = item.changePercent;
          return (
            <article key={item.id} className={`trade-card${hasValue ? "" : " trade-card-missing"}`} data-item={item.id}>
              <div className="trade-card-head">
                <span>{item.labelFa}</span>
                {hasValue && <small className="trade-source-badge">{item.sourceLabel}</small>}
              </div>
              {hasValue ? (
                <>
                  <strong className="trade-value" dir="ltr">
                    {formatTradeValue(item.value as number, item.unit)}
                    <span>{item.unit === "USD" ? "دلار" : "ریال"}</span>
                  </strong>
                  <div className="trade-card-foot">
                    {change !== null && Number.isFinite(change) && (
                      <span className={`trade-change ${change >= 0 ? "up" : "down"}`} dir="ltr">
                        {change >= 0 ? "+" : ""}{change.toLocaleString("fa-IR", { maximumFractionDigits: 2 })}٪
                      </span>
                    )}
                    <span className="trade-time">به‌روزرسانی: {formatTimeFa(item.updatedAt)}</span>
                  </div>
                  <div className="trade-meta">منبع: {item.sourceLabel}</div>
                </>
              ) : (
                <div className="trade-card-error" role="alert">
                  <AlertTriangle size={16} />
                  <span>{quoteDetail(item)}</span>
                </div>
              )}
            </article>
          );
        })}
      </div>

      <section className="trade-sources" aria-label="وضعیت منابع">
        <h3>وضعیت منابع</h3>
        <div className="trade-source-grid">
          {data.sources.map(source => (
            <div key={source.source} className={`trade-source trade-source-${statusTone(source)}`} data-source={source.source}>
              <div className="trade-source-head">
                <strong>{source.labelFa}</strong>
                <span className="trade-source-status">{statusLabel(source)}</span>
              </div>
              <div className="trade-source-line">
                {source.status === "missing_key" && source.keyName
                  ? `کلید ${source.keyName} ثبت نشده است`
                  : source.status !== "ok" && source.errorFa
                    ? source.errorFa
                    : source.hasKey
                      ? "با کلید ثبت‌شده"
                      : "بدون نیاز به کلید"}
              </div>
              <div className="trade-source-line">آخرین پاسخ موفق: {formatTimeFa(source.lastAnsweredAt)}</div>
              {source.status !== "ok" && source.lastCheckedAt && (
                <div className="trade-source-line">آخرین بررسی: {formatTimeFa(source.lastCheckedAt)}</div>
              )}
            </div>
          ))}
        </div>
      </section>
    </>
  );
}

export default function TradeAssistant({ isGuest = false }: { isGuest?: boolean }) {
  const [data, setData] = useState<TradePrices | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [answer, setAnswer] = useState<TradeAskResult | null>(null);
  const [askError, setAskError] = useState<string | null>(null);
  const mounted = useRef(true);

  const load = useCallback(async (manual = false) => {
    if (manual) setRefreshing(true);
    try {
      const response = await authenticatedFetch("/api/v1/trade/prices");
      if (!response.ok) {
        if (response.status === 429) throw new Error("درخواست‌ها زیاد شد؛ کمی بعد دوباره تلاش کن.");
        throw new Error("دریافت قیمت‌ها از سرویس ترید انجام نشد.");
      }
      const payload = await response.json() as TradePrices;
      if (!mounted.current) return;
      if (!payload || !Array.isArray(payload.items)) throw new Error("پاسخ سرویس ترید نامعتبر بود.");
      setData(payload);
      setError(null);
    } catch (cause) {
      if (!mounted.current) return;
      setError(cause instanceof Error ? cause.message : "ارتباط با سرویس ترید برقرار نشد.");
    } finally {
      if (mounted.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void load();
    const timer = window.setInterval(() => { void load(); }, TRADE_REFRESH_MS);
    return () => {
      mounted.current = false;
      window.clearInterval(timer);
    };
  }, [load]);

  const ask = async (event?: FormEvent) => {
    event?.preventDefault();
    const trimmed = question.trim();
    if (!trimmed || asking || isGuest) return;
    setAsking(true);
    setAskError(null);
    try {
      const response = await authenticatedFetch("/api/v1/trade/ask", {
        method: "POST",
        body: JSON.stringify({ question: trimmed }),
      });
      let payload: (TradeAskResult & { message?: string; error?: string }) | null = null;
      try { payload = await response.json(); } catch { payload = null; }
      if (!response.ok) {
        if (response.status === 401) throw new Error("برای پرسش متنی وارد حساب شو.");
        if (response.status === 429) throw new Error("تعداد سؤال‌ها زیاد شد؛ کمی بعد دوباره تلاش کن.");
        throw new Error(payload?.message || "پاسخ‌گویی دستیار ترید انجام نشد.");
      }
      if (!payload || typeof payload.answer !== "string") throw new Error("پاسخ دستیار ترید نامعتبر بود.");
      setAnswer({ answer: payload.answer, quotes: Array.isArray(payload.quotes) ? payload.quotes : [], toolCalls: payload.toolCalls, model: payload.model });
    } catch (cause) {
      setAskError(cause instanceof Error ? cause.message : "ارتباط با دستیار ترید برقرار نشد.");
    } finally {
      setAsking(false);
    }
  };

  return (
    <div className="trade-page">
      <section className="trade-hero">
        <div>
          <span className="trade-eyebrow">بازار لحظه‌ای</span>
          <h2>دستیار ترید</h2>
          <p>دلار، طلا، سکه و ارز دیجیتال؛ هر عدد با زمان به‌روزرسانی و منبع. اگر منبعی کلید یا سهمیه نداشته باشد، همان خانه خطای روشن می‌دهد و عددی ساخته نمی‌شود.</p>
        </div>
      </section>

      <section className="trade-section" aria-label="قیمت‌های لحظه‌ای">
        <TradeBoard data={data} loading={loading} error={error} refreshing={refreshing} onRefresh={() => void load(true)} />
      </section>

      <section className="trade-ask" aria-label="پرسش متنی از دستیار ترید">
        <div className="trade-ask-head">
          <div>
            <h3>از دستیار بپرس</h3>
            <p>مثلاً «دلار چنده؟» یا «طلای ۱۸ عیار و بیت‌کوین چنده؟». دستیار عدد را از همین سرویس با ابزار get_trade_prices می‌گیرد.</p>
          </div>
        </div>
        <div className="trade-suggestions">
          {["دلار چنده؟", "طلای ۱۸ عیار چنده؟", "سکه امامی چنده؟", "بیت‌کوین چنده؟"].map(text => (
            <button key={text} type="button" onClick={() => setQuestion(text)} disabled={isGuest || asking}>{text}</button>
          ))}
        </div>
        <form className="trade-ask-form" onSubmit={ask}>
          <input
            type="text"
            value={question}
            onChange={event => setQuestion(event.target.value)}
            placeholder={isGuest ? "برای پرسش متنی وارد حساب شو" : "مثلاً: دلار چنده؟"}
            maxLength={500}
            disabled={isGuest || asking}
            aria-label="سؤال از دستیار ترید"
          />
          <button type="submit" disabled={isGuest || asking || !question.trim()}>
            <Send size={16} />
            {asking ? "در حال پرسش…" : "بپرس"}
          </button>
        </form>
        {isGuest && <div className="trade-guest-note">قیمت‌های لحظه‌ای برای مهمان هم نمایش داده می‌شوند؛ پرسش متنی فقط برای اعضای واردشده فعال است.</div>}
        {askError && (
          <div className="trade-inline-error" role="alert">
            <AlertTriangle size={15} />
            <span>{askError}</span>
          </div>
        )}
        {answer && (
          <div className="trade-answer" role="status">
            <p className="trade-answer-text">{answer.answer}</p>
            {answer.quotes.length > 0 && (
              <div className="trade-answer-quotes">
                <span className="trade-answer-label">اعداد استفاده‌شده از سرویس ترید</span>
                {answer.quotes.map(item => (
                  <div key={item.id} className="trade-answer-quote">
                    <strong>{item.labelFa}</strong>
                    {item.value !== null ? (
                      <span dir="ltr">{formatTradeValue(item.value, item.unit)} {item.unit === "USD" ? "دلار" : "ریال"}</span>
                    ) : (
                      <span>{item.errorFa || "در دسترس نیست"}</span>
                    )}
                    <small>{item.sourceLabel ? `منبع: ${item.sourceLabel} · ${formatTimeFa(item.updatedAt)}` : "بدون منبع"}</small>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
