import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { AlertTriangle, MessageSquare, RefreshCw, Send, Trash2, TrendingUp, Wallet } from "lucide-react";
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

export type PortfolioHolding = {
  id?: string;
  assetId: string;
  labelFa: string;
  unit: TradeUnit;
  quantity: number;
  avgBuyPrice: number;
  buyDate: string;
  currentPrice: number | null;
  currentValue: number | null;
  costBasis: number;
  breakEvenPrice: number;
  pnl: number | null;
  pnlPercent: number | null;
  priceSource: string | null;
  priceUpdatedAt: string | null;
  priceErrorFa: string | null;
  alertLevel: "gain" | "loss" | "neutral" | "unknown";
  suggestionFa: string;
};

export type PortfolioData = {
  holdings: PortfolioHolding[];
  summary: {
    holdingsCount: number;
    byUnit: Partial<Record<TradeUnit, { costBasis: number; currentValue: number | null; pnl: number | null; pnlPercent: number | null }>>;
    alerts: string[];
    disclaimerFa: string;
  };
  fetchedAt: string;
};

/** The assets the server accepts in POST /api/v1/trade/portfolio. */
export const PORTFOLIO_ASSETS: Array<{ id: string; labelFa: string; unit: TradeUnit }> = [
  { id: "usd_irt", labelFa: "دلار آمریکا", unit: "IRR" },
  { id: "eur_irt", labelFa: "یورو", unit: "IRR" },
  { id: "gold18_irt", labelFa: "طلای ۱۸ عیار (هر گرم)", unit: "IRR" },
  { id: "gold24_irt", labelFa: "طلای ۲۴ عیار (هر گرم)", unit: "IRR" },
  { id: "coin_emami_irt", labelFa: "سکه امامی", unit: "IRR" },
  { id: "gold_ounce_usd", labelFa: "انس جهانی طلا", unit: "USD" },
  { id: "btc_usd", labelFa: "بیت‌کوین", unit: "USD" },
  { id: "eth_usd", labelFa: "اتریوم", unit: "USD" },
  { id: "doge_usd", labelFa: "دوج‌کوین", unit: "USD" },
];

function unitFa(unit: TradeUnit): string {
  return unit === "USD" ? "دلار" : "ریال";
}

function portfolioNumber(value: number | null, digits = 2): string {
  if (value === null || !Number.isFinite(value)) return "—";
  return value.toLocaleString("fa-IR", { maximumFractionDigits: digits });
}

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

export default function TradeAssistant({ isGuest = false, onAskChat }: { isGuest?: boolean; onAskChat?: (question: string) => void }) {
  const [data, setData] = useState<TradePrices | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [answer, setAnswer] = useState<TradeAskResult | null>(null);
  const [askError, setAskError] = useState<string | null>(null);
  const [portfolio, setPortfolio] = useState<PortfolioData | null>(null);
  const [portfolioLoading, setPortfolioLoading] = useState(false);
  const [portfolioError, setPortfolioError] = useState<string | null>(null);
  const [portfolioSaving, setPortfolioSaving] = useState(false);
  const [portfolioNotice, setPortfolioNotice] = useState<string | null>(null);
  const [assetId, setAssetId] = useState("usd_irt");
  const [quantity, setQuantity] = useState("");
  const [avgBuyPrice, setAvgBuyPrice] = useState("");
  const [buyDate, setBuyDate] = useState(() => new Date().toISOString().slice(0, 10));
  const mounted = useRef(true);

  const loadPortfolio = useCallback(async () => {
    if (isGuest) return;
    setPortfolioLoading(true);
    try {
      const response = await authenticatedFetch("/api/v1/trade/portfolio");
      let payload: (PortfolioData & { message?: string }) | null = null;
      try { payload = await response.json(); } catch { payload = null; }
      if (!response.ok) {
        if (response.status === 401) throw new Error("برای دیدن پرتفوی شخصی وارد حساب شو.");
        if (response.status === 429) throw new Error("درخواست‌ها زیاد شد؛ کمی بعد دوباره تلاش کن.");
        throw new Error(payload?.message || "خواندن پرتفوی شخصی انجام نشد.");
      }
      if (!payload || !Array.isArray(payload.holdings)) throw new Error("پاسخ پرتفوی نامعتبر بود.");
      if (!mounted.current) return;
      setPortfolio(payload);
      setPortfolioError(null);
    } catch (cause) {
      if (!mounted.current) return;
      setPortfolioError(cause instanceof Error ? cause.message : "ارتباط با سرویس پرتفوی برقرار نشد.");
    } finally {
      if (mounted.current) setPortfolioLoading(false);
    }
  }, [isGuest]);

  const saveHolding = async (event: FormEvent) => {
    event.preventDefault();
    if (isGuest || portfolioSaving) return;
    const qty = Number(quantity.replace(/,/g, ""));
    const avg = Number(avgBuyPrice.replace(/,/g, ""));
    if (!Number.isFinite(qty) || qty <= 0) { setPortfolioNotice("مقدار دارایی را بزرگ‌تر از صفر وارد کن."); return; }
    if (!Number.isFinite(avg) || avg <= 0) { setPortfolioNotice("میانگین قیمت خرید را بزرگ‌تر از صفر وارد کن."); return; }
    setPortfolioSaving(true);
    setPortfolioNotice(null);
    try {
      const response = await authenticatedFetch("/api/v1/trade/portfolio", {
        method: "POST",
        body: JSON.stringify({ assetId, quantity: qty, avgBuyPrice: avg, buyDate }),
      });
      let payload: { message?: string; holding?: { labelFa?: string } } | null = null;
      try { payload = await response.json(); } catch { payload = null; }
      if (!response.ok) {
        if (response.status === 401) throw new Error("برای ذخیرهٔ پرتفوی وارد حساب شو.");
        throw new Error(payload?.message || "ذخیرهٔ دارایی در پرتفوی انجام نشد.");
      }
      setPortfolioNotice(`${payload?.holding?.labelFa ?? "دارایی"} در پرتفوی تو ذخیره شد.`);
      setQuantity("");
      setAvgBuyPrice("");
      await loadPortfolio();
    } catch (cause) {
      setPortfolioError(cause instanceof Error ? cause.message : "ذخیرهٔ دارایی در پرتفوی انجام نشد.");
    } finally {
      setPortfolioSaving(false);
    }
  };

  const removeHolding = async (holding: PortfolioHolding) => {
    if (isGuest || !holding.id) return;
    if (!window.confirm(`${holding.labelFa} از پرتفوی تو حذف شود؟`)) return;
    setPortfolioNotice(null);
    try {
      const response = await authenticatedFetch(`/api/v1/trade/portfolio/${holding.id}`, { method: "DELETE" });
      let payload: { message?: string } | null = null;
      try { payload = await response.json(); } catch { payload = null; }
      if (!response.ok) {
        if (response.status === 401) throw new Error("برای تغییر پرتفوی وارد حساب شو.");
        throw new Error(payload?.message || "حذف دارایی انجام نشد.");
      }
      setPortfolioNotice(`${holding.labelFa} از پرتفوی حذف شد.`);
      await loadPortfolio();
    } catch (cause) {
      setPortfolioError(cause instanceof Error ? cause.message : "حذف دارایی انجام نشد.");
    }
  };

  const openTradeChat = () => {
    const ask = question.trim() || "پرتفوی من چقدر سود کرده و پیشنهاد خرید یا فروش چیست؟";
    if (onAskChat) { onAskChat(ask); return; }
    try { sessionStorage.setItem("sk-chat-ask", ask); } catch { /* private mode */ }
    window.location.hash = "#chat";
  };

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
    void loadPortfolio();
    const timer = window.setInterval(() => { void load(); }, TRADE_REFRESH_MS);
    return () => {
      mounted.current = false;
      window.clearInterval(timer);
    };
  }, [load, loadPortfolio]);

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
          <button type="button" className="trade-chat-link" onClick={openTradeChat}>
            <MessageSquare size={15} /> بپرس از دستیار
          </button>
        </div>
      </section>

      <section className="trade-section" aria-label="قیمت‌های لحظه‌ای">
        <TradeBoard data={data} loading={loading} error={error} refreshing={refreshing} onRefresh={() => void load(true)} />
      </section>

      <section className="trade-portfolio" aria-label="پرتفوی شخصی من">
        <div className="trade-ask-head">
          <div>
            <h3><Wallet size={16} /> پرتفوی شخصی من</h3>
            <p>دارایی، مقدار، میانگین قیمت خرید و تاریخ خرید را ذخیره کن. سود/ضرر، قیمت سر به سر و پیشنهاد خرید یا فروش بر اساس قیمت لحظه‌ای و فقط برای حساب خودت محاسبه می‌شود.</p>
          </div>
        </div>
        {isGuest ? (
          <div className="trade-guest-note">پرتفوی شخصی فقط برای اعضای واردشده فعال است؛ قیمت‌های لحظه‌ای برای مهمان هم نمایش داده می‌شوند.</div>
        ) : (
          <>
            {portfolioError && (
              <div className="trade-inline-error" role="alert">
                <AlertTriangle size={15} />
                <span>{portfolioError}</span>
                <button type="button" className="trade-refresh" onClick={() => void loadPortfolio()} disabled={portfolioLoading}>تلاش دوباره</button>
              </div>
            )}
            {portfolioLoading && !portfolio && (
              <div className="trade-empty" role="status"><RefreshCw size={16} className="trade-spin" /><span>در حال خواندن پرتفوی…</span></div>
            )}
            {portfolio && (
              <>
                {portfolio.holdings.length === 0 ? (
                  <div className="trade-portfolio-empty">هنوز دارایی‌ای در پرتفوی تو نیست. اولین دارایی‌ات را از فرم پایین اضافه کن.</div>
                ) : (
                  <div className="trade-portfolio-list">
                    {portfolio.holdings.map(holding => (
                      <article key={holding.id ?? holding.assetId} className={`trade-holding trade-holding-${holding.alertLevel}`} data-asset={holding.assetId}>
                        <div className="trade-holding-head">
                          <strong>{holding.labelFa}</strong>
                          <span className="trade-holding-qty">{portfolioNumber(holding.quantity, 8)} واحد</span>
                          <button type="button" className="trade-holding-remove" onClick={() => void removeHolding(holding)} aria-label={`حذف ${holding.labelFa}`} title="حذف از پرتفوی"><Trash2 size={14} /></button>
                        </div>
                        <div className="trade-holding-grid">
                          <span>میانگین خرید: <b>{portfolioNumber(holding.avgBuyPrice)} {unitFa(holding.unit)}</b></span>
                          <span>تاریخ خرید: <b>{holding.buyDate}</b></span>
                          <span>قیمت سر به سر: <b>{portfolioNumber(holding.breakEvenPrice)} {unitFa(holding.unit)}</b></span>
                          <span>قیمت لحظه‌ای: <b>{holding.currentPrice !== null ? `${portfolioNumber(holding.currentPrice)} ${unitFa(holding.unit)}` : "در دسترس نیست"}</b></span>
                          <span>ارزش فعلی: <b>{holding.currentValue !== null ? `${portfolioNumber(holding.currentValue)} ${unitFa(holding.unit)}` : "—"}</b></span>
                          <span>سود/ضرر: <b className={holding.pnl === null ? "" : holding.pnl >= 0 ? "trade-profit" : "trade-loss"} dir="ltr">{holding.pnl !== null ? `${holding.pnl >= 0 ? "+" : "−"}${portfolioNumber(Math.abs(holding.pnl))} ${unitFa(holding.unit)}` : "—"}{holding.pnlPercent !== null ? ` (${portfolioNumber(Math.abs(holding.pnlPercent), 1)}٪)` : ""}</b></span>
                        </div>
                        <div className={`trade-holding-advice trade-advice-${holding.alertLevel}`}>{holding.suggestionFa}</div>
                        <small className="trade-holding-source">
                          {holding.priceSource ? `منبع قیمت: ${holding.priceSource} · به‌روزرسانی: ${formatTimeFa(holding.priceUpdatedAt)}` : `قیمت: ${holding.priceErrorFa || "در دسترس نیست"}`}
                        </small>
                      </article>
                    ))}
                  </div>
                )}
                <div className="trade-portfolio-summary">
                  {portfolio.summary.alerts.length > 0 && (
                    <div className="trade-portfolio-alerts" role="status">
                      <strong>هشدارها و پیشنهادها</strong>
                      {portfolio.summary.alerts.map((alert, index) => <span key={index}>{alert}</span>)}
                    </div>
                  )}
                  <div className="trade-portfolio-totals">
                    {(Object.keys(portfolio.summary.byUnit) as TradeUnit[]).map(unit => {
                      const totals = portfolio.summary.byUnit[unit];
                      if (!totals) return null;
                      return (
                        <div key={unit} className="trade-total">
                          <strong>جمع {unitFa(unit)}</strong>
                          <span>بهای تمام‌شده: {portfolioNumber(totals.costBasis)}</span>
                          <span>ارزش فعلی: {totals.currentValue !== null ? portfolioNumber(totals.currentValue) : "—"}</span>
                          <span className={totals.pnl === null ? "" : totals.pnl >= 0 ? "trade-profit" : "trade-loss"}>
                            سود/ضرر: {totals.pnl !== null ? `${totals.pnl >= 0 ? "+" : "−"}${portfolioNumber(Math.abs(totals.pnl))}` : "—"}{totals.pnlPercent !== null ? ` (${portfolioNumber(Math.abs(totals.pnlPercent), 1)}٪)` : ""}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                  <small className="trade-disclaimer">{portfolio.summary.disclaimerFa}</small>
                </div>
              </>
            )}
            <form className="trade-portfolio-form" onSubmit={saveHolding}>
              <label>
                <span>دارایی</span>
                <select value={assetId} onChange={event => setAssetId(event.target.value)} disabled={portfolioSaving}>
                  {PORTFOLIO_ASSETS.map(asset => <option key={asset.id} value={asset.id}>{asset.labelFa} ({unitFa(asset.unit)})</option>)}
                </select>
              </label>
              <label>
                <span>مقدار</span>
                <input value={quantity} onChange={event => setQuantity(event.target.value)} inputMode="decimal" placeholder="مثلاً ۱۰" disabled={portfolioSaving} dir="ltr" />
              </label>
              <label>
                <span>میانگین قیمت خرید ({unitFa(PORTFOLIO_ASSETS.find(asset => asset.id === assetId)?.unit ?? "IRR")})</span>
                <input value={avgBuyPrice} onChange={event => setAvgBuyPrice(event.target.value)} inputMode="decimal" placeholder="مثلاً ۲۵۰۰۰۰۰" disabled={portfolioSaving} dir="ltr" />
              </label>
              <label>
                <span>تاریخ خرید</span>
                <input type="date" value={buyDate} onChange={event => setBuyDate(event.target.value)} disabled={portfolioSaving} dir="ltr" />
              </label>
              <button type="submit" disabled={portfolioSaving || !quantity.trim() || !avgBuyPrice.trim()}>
                {portfolioSaving ? "در حال ذخیره…" : "ذخیره در پرتفوی"}
              </button>
            </form>
            {portfolioNotice && <div className="trade-portfolio-notice" role="status">{portfolioNotice}</div>}
          </>
        )}
      </section>

      <section className="trade-ask" aria-label="پرسش متنی از دستیار ترید">
        <div className="trade-ask-head">
          <div>
            <h3>از دستیار بپرس</h3>
            <p>مثلاً «دلار چنده؟» یا «پرتفوی من چقدر سود کرده؟». دستیار قیمت را با ابزار get_trade_prices و پرتفوی همان کاربر را با ابزار get_trade_portfolio می‌خواند.</p>
          </div>
        </div>
        <div className="trade-suggestions">
          {["دلار چنده؟", "طلای ۱۸ عیار چنده؟", "سکه امامی چنده؟", "بیت‌کوین چنده؟", "پرتفوی من چقدر سود کرده؟", "طلای من را بفروشم یا نگه دارم؟"].map(text => (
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
