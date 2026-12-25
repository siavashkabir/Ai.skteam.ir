import { useCallback, useEffect, useState } from "react";
import { Instagram, RefreshCw, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { authenticatedFetch } from "@/lib/api";

type Account = {
  id: string; owner_id: string; platform: string; username: string | null; display_name: string | null;
  status: string; active: boolean; connected_at: string | null; last_checked_at: string | null; last_error: string | null;
};
type Session = { account_id: string; owner_id: string; platform: string; secret_kind: string; user_agent: string | null; created_at: string; updated_at: string };
type Pending = { id: string; owner_id: string; username: string | null; status: string; expires_at: string; created_at: string };
type Entitlement = { owner_id: string; plan_code: string; status: string; token_limit: number; tokens_used: number; media_quota_mb?: number | null; expires_at: string | null; updated_at: string };
type Action = {
  id: string; owner_id: string; account_id: string; action_type: string; status: string; title: string | null;
  error: string | null; scheduled_at: string | null; published_at: string | null; created_at: string;
  cost: { textTokens: number; imageCount: number; totalTokens: number } | null;
};
type Overview = {
  accounts: Account[]; sessions: Session[]; pendingLogins: Pending[]; entitlements: Entitlement[];
  actions: Action[]; sessionPrivacy: string;
};

export default function AdminInstagram({ language = "fa" }: { language?: string }) {
  const text = (fa: string, en: string) => (language === "en" ? en : fa);
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [ownerId, setOwnerId] = useState("");
  const [planCode, setPlanCode] = useState("instagram_subscription");
  const [status, setStatus] = useState("active");
  const [tokenLimit, setTokenLimit] = useState("100000");
  const [mediaQuotaMb, setMediaQuotaMb] = useState("100");
  const [expiresAt, setExpiresAt] = useState("");

  const load = useCallback(async () => {
    const response = await authenticatedFetch("/api/instagram/admin/overview");
    if (response.ok) { setData(await response.json() as Overview); setError(null); }
    else {
      const payload = await response.json().catch(() => ({})) as { error?: string; message?: string };
      setError(payload.message || payload.error || `HTTP_${response.status}`);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const saveEntitlement = async () => {
    setBusy(true); setError(null); setNotice("");
    const response = await authenticatedFetch("/api/instagram/admin/entitlements", {
      method: "POST",
      body: JSON.stringify({ ownerId, planCode, status, tokenLimit: Number(tokenLimit), mediaQuotaMb: Number(mediaQuotaMb), expiresAt: expiresAt || null }),
    });
    if (response.ok) { setNotice("پلن اشتراکی کاربر ذخیره شد."); await load(); }
    else {
      const payload = await response.json().catch(() => ({})) as { error?: string; message?: string };
      setError(payload.message || payload.error || `HTTP_${response.status}`);
    }
    setBusy(false);
  };

  return <div className="admin-grid single-wide">
    <div className="admin-panel">
      <div className="card-title-row"><div><span className="eyebrow">{text("مدیریت محدود اینستاگرام", "Limited Instagram admin")}</span><h2>{text("سشن‌ها، خطاها و پلن‌ها", "Sessions, errors and plans")}</h2></div><div className="admin-signature"><Instagram size={18} /><Button variant="outline" size="sm" onClick={() => void load()} disabled={busy}><RefreshCw size={14} />{text("به‌روزرسانی", "Refresh")}</Button></div></div>
      <p className="panel-lead">{text("ادمین فقط نوع سشن، زمان و خطاها را می‌بیند؛ sessionid و کوکی رمزگذاری‌شده هرگز در این صفحه یا پاسخ API برنمی‌گردد.", "Admins see session type, time and errors only; encrypted sessionid/cookie is never returned by this page or the API.")}</p>
      {error && <div className="save-notice" role="alert">{error}</div>}
      {notice && <div className="save-notice">{notice}</div>}
      {!data ? <p>{text("در حال خواندن…", "Loading…")}</p> : <>
        <p><ShieldCheck size={15} /> {data.sessionPrivacy}</p>
        <h3>{text("پیج‌ها", "Pages")}</h3>
        {data.accounts.length === 0 ? <p>{text("هیچ پیجی وصل نیست.", "No page connected.")}</p> : <div className="catalog-table">{data.accounts.map(account => <div className="catalog-row" key={account.id}>
          <div className="catalog-row-main"><strong>@{account.username ?? "—"} · {account.status}</strong><small>{account.owner_id} · {account.connected_at ? new Date(account.connected_at).toLocaleString("fa-IR") : ""}{account.last_error ? ` · خطا: ${account.last_error}` : ""}</small></div>
          <span>{account.active ? text("فعال", "active") : text("قطع", "disconnected")}</span>
        </div>)}</div>}
        <h3>{text("متادیتای سشن‌ها (بدون secret)", "Session metadata (no secret)")}</h3>
        {data.sessions.length === 0 ? <p>{text("سشنی ثبت نشده است.", "No session stored.")}</p> : <div className="catalog-table">{data.sessions.map(session => <div className="catalog-row" key={session.account_id}>
          <div className="catalog-row-main"><strong>{session.platform} · {session.secret_kind}</strong><small>{session.owner_id} · {new Date(session.updated_at).toLocaleString("fa-IR")}</small></div>
          <span>{text("رمزگذاری‌شده", "encrypted")}</span>
        </div>)}</div>}
        {data.pendingLogins.length > 0 && <><h3>{text("ورودهای نیمه‌کاره", "Pending logins")}</h3><div className="catalog-table">{data.pendingLogins.map(item => <div className="catalog-row" key={item.id}><div className="catalog-row-main"><strong>@{item.username ?? "—"} · {item.status}</strong><small>{item.owner_id} · {new Date(item.expires_at).toLocaleString("fa-IR")}</small></div></div>)}</div></>}
      </>}
    </div>

    <div className="admin-panel">
      <div className="card-title-row"><div><span className="eyebrow">{text("دسترسی اشتراکی", "Subscription access")}</span><h2>{text("فعال‌سازی پلن فعال با توکن", "Activate active plan with tokens")}</h2></div><ShieldCheck size={18} /></div>
      <div className="auth-form">
        <input placeholder={text("شناسهٔ کاربر (UUID)", "Member UUID")} value={ownerId} onChange={e => setOwnerId(e.target.value)} />
        <input placeholder={text("کد پلن", "Plan code")} value={planCode} onChange={e => setPlanCode(e.target.value)} />
        <select value={status} onChange={e => setStatus(e.target.value)}><option value="active">{text("فعال", "Active")}</option><option value="inactive">{text("غیرفعال", "Inactive")}</option><option value="expired">{text("منقضی", "Expired")}</option></select>
        <input type="number" min={0} placeholder={text("سقف توکن", "Token limit")} value={tokenLimit} onChange={e => setTokenLimit(e.target.value)} />
        <input type="number" min={0} placeholder={text("سقف حجم آپلود (مگابایت)", "Media quota (MB)")} value={mediaQuotaMb} onChange={e => setMediaQuotaMb(e.target.value)} title={text("حجم آپلود هر کاربر به مگابایت؛ خرید حجم بیشتر یعنی همین عدد بزرگ‌تر", "Upload quota per user in MB; extra volume = a larger number")} />
        <input type="datetime-local" value={expiresAt} onChange={e => setExpiresAt(e.target.value)} title={text("تاریخ انقضا (اختیاری)", "Expiry (optional)")} />
        <Button onClick={() => void saveEntitlement()} disabled={busy || !ownerId.trim()}>{text("ذخیرهٔ پلن کاربر", "Save member plan")}</Button>
      </div>
      {data && <div className="catalog-table">{data.entitlements.map(item => <div className="catalog-row" key={item.owner_id}>
        <div className="catalog-row-main"><strong>{item.owner_id} · {item.plan_code}</strong><small>{item.status} · {item.tokens_used} / {item.token_limit} {text("توکن", "tokens")} · {item.media_quota_mb ?? 100} {text("مگابایت", "MB")}{item.expires_at ? ` · ${new Date(item.expires_at).toLocaleString("fa-IR")}` : ""}</small></div>
      </div>)}</div>}
    </div>

    {data && <div className="admin-panel">
      <div className="card-title-row"><div><span className="eyebrow">{text("گزارش مصرف واقعی", "Real usage report")}</span><h2>{text("کارهای اخیر و هزینه", "Recent actions and cost")}</h2></div></div>
      {data.actions.length === 0 ? <p>{text("کاری ثبت نشده است.", "No action yet.")}</p> : <div className="catalog-table">{data.actions.slice(0, 60).map(action => <div className="catalog-row" key={action.id}>
        <div className="catalog-row-main"><strong>{action.action_type} · {action.title || action.id.slice(0, 8)} · {action.status}</strong><small>{action.owner_id} · {action.cost ? `${action.cost.textTokens} ${text("توکن متن", "text tokens")} · ${action.cost.imageCount} ${text("عکس", "images")}` : "—"}{action.error ? ` · ${action.error}` : ""}</small></div>
        <span>{action.published_at ? new Date(action.published_at).toLocaleString("fa-IR") : ""}</span>
      </div>)}</div>}
    </div>}
  </div>;
}
