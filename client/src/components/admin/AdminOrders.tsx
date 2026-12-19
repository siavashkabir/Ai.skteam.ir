import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, RefreshCw, ShoppingCart, XCircle } from "lucide-react";
import { authenticatedFetch } from "@/lib/api";
import { formatCount, formatRial } from "@/lib/money";

type Order = {
  id: string;
  owner_id: string;
  status: string;
  package_code: string;
  credits: number;
  amount_minor: number;
  currency: string;
  receipt_object_key: string | null;
  approved_at: string | null;
  created_at: string;
};

type MediaOrder = {
  id: string; ownerId: string; kind: string; status: string; prompt: string;
  priceMinor: number; currency: string; jobId: string | null; error: string | null;
  createdAt: string; approvedAt: string | null;
};

const MEDIA_STATUS_FA: Record<string, string> = {
  pending_owner_approval: "در انتظار تأیید مالک", approved: "تأییدشده", rejected: "ردشده",
  completed: "انجام شد", failed: "ساخت انجام نشد",
};

const STATUS_FA: Record<string, string> = {
  pending: "در انتظار تأیید",
  paid: "پرداخت‌شده",
  approved: "تأییدشده",
  rejected: "ردشده",
  cancelled: "لغوشده",
};

/** Order review for the admin role: list real orders, approve or reject a pending one. */
export default function AdminOrders() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [mediaOrders, setMediaOrders] = useState<MediaOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const response = await authenticatedFetch("/api/admin/orders");
    if (response.ok) {
      const payload = (await response.json()) as { orders?: Order[] };
      setOrders(payload.orders ?? []);
      setNotice(null);
    } else {
      setOrders([]);
      setNotice({ ok: false, text: "خواندن سفارش‌ها انجام نشد. دوباره تلاش کن." });
    }
    const mediaResponse = await authenticatedFetch("/api/admin/media-orders");
    if (mediaResponse.ok) {
      const payload = (await mediaResponse.json()) as { orders?: MediaOrder[] };
      setMediaOrders(payload.orders ?? []);
    } else {
      setMediaOrders([]);
    }
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const decide = async (order: Order, action: "approve" | "reject") => {
    if (action === "reject" && !window.confirm("این سفارش رد شود؟")) return;
    setBusyId(order.id);
    setNotice(null);
    const response = await authenticatedFetch(`/api/admin/orders/${order.id}/${action}`, { method: "POST" });
    const payload = (await response.json().catch(() => ({}))) as { error?: string };
    if (response.ok) {
      setNotice({ ok: true, text: action === "approve" ? "سفارش تأیید شد و اعتبار به حساب عضو اضافه شد." : "سفارش رد شد." });
      await load();
    } else {
      setNotice({ ok: false, text: payload.error === "ORDER_APPROVAL_FAILED" ? "تأیید سفارش انجام نشد؛ ممکن است قبلاً بررسی شده باشد." : "ثبت نتیجهٔ سفارش انجام نشد." });
    }
    setBusyId(null);
  };

  const decideMedia = async (order: MediaOrder, action: "approve" | "reject") => {
    if (action === "reject" && !window.confirm("این فاکتور فیلم/آهنگ رد شود؟")) return;
    setBusyId(order.id);
    setNotice(null);
    const response = await authenticatedFetch(`/api/admin/media-orders/${order.id}/${action}`, { method: "POST" });
    const payload = (await response.json().catch(() => ({}))) as { error?: string; order?: MediaOrder };
    if (response.ok) {
      setNotice({
        ok: true,
        text: action === "reject"
          ? "فاکتور رد شد و کاری اجرا نشد."
          : payload.order?.status === "completed"
            ? "فاکتور تأیید شد و کار برای همان عضو ساخته شد."
            : "فاکتور تأیید شد ولی ساخت کامل نشد؛ وضعیت را در فهرست ببین.",
      });
      await load();
    } else {
      setNotice({ ok: false, text: payload.error === "ORDER_NOT_PENDING" ? "این فاکتور قبلاً بررسی شده است." : "ثبت نتیجهٔ فاکتور انجام نشد." });
    }
    setBusyId(null);
  };

  const pending = orders.filter(order => order.status === "pending").length;
  const pendingMedia = mediaOrders.filter(order => order.status === "pending_owner_approval").length;

  return (
    <div className="admin-grid single-wide">
      <div className="admin-panel">
        <div className="card-title-row">
          <div><span className="eyebrow">سفارش‌های اعتبار</span><h2>سفارش‌ها و تأیید سفارش</h2></div>
          <button className="sk-ghost catalog-btn" onClick={() => void load()} disabled={loading}>
            <RefreshCw size={14} className={loading ? "spin" : ""} /> تازه‌سازی
          </button>
        </div>
        <p className="panel-lead">{pending === 0 ? "هیچ سفارش در انتظار تأییدی نیست." : `${formatCount(pending, "fa-IR")} سفارش در انتظار تأیید است. پس از بررسی رسید، سفارش را تأیید یا رد کن.`}</p>
        {notice && <div className={notice.ok ? "provider-wizard-ok" : "provider-wizard-alert"} role="status">{notice.ok ? <CheckCircle2 size={14} /> : <XCircle size={14} />}{notice.text}</div>}
        {loading && orders.length === 0 && <div className="empty-note"><span>در حال خواندن سفارش‌ها…</span></div>}
        {!loading && orders.length === 0 && <div className="empty-note"><ShoppingCart size={18} /><span>هنوز سفارشی ثبت نشده است.</span></div>}
        {orders.length > 0 && (
          <div className="rule-list is-scroll">
            {orders.map(order => (
              <div key={order.id} className="member-row">
                <ShoppingCart size={14} />
                <strong>{order.package_code}</strong>
                <span>{formatCount(order.credits, "fa-IR")} اعتبار · {STATUS_FA[order.status] ?? order.status} · {new Date(order.created_at).toLocaleString("fa-IR")}</span>
                {order.status === "pending" && (
                  <div className="row-actions">
                    <button className="sk-primary catalog-btn" disabled={busyId === order.id} onClick={() => void decide(order, "approve")}>
                      <CheckCircle2 size={14} /> تأیید
                    </button>
                    <button className="sk-ghost catalog-btn" disabled={busyId === order.id} onClick={() => void decide(order, "reject")}>
                      <XCircle size={14} /> رد
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="admin-panel" style={{ marginTop: 16 }}>
        <div className="card-title-row">
          <div><span className="eyebrow">فاکتور فیلم و آهنگ</span><h2>سفارش‌های جدا از اعتبار</h2></div>
          <button className="sk-ghost catalog-btn" onClick={() => void load()} disabled={loading}>
            <RefreshCw size={14} className={loading ? "spin" : ""} /> تازه‌سازی
          </button>
        </div>
        <p className="panel-lead">
          ساخت فیلم و آهنگ با اعتبار توکن پرداخت نمی‌شود. هر فاکتور مبلغ جدا دارد و فقط بعد از تأیید پرداخت و تأیید مالک، برای همان عضو اجرا می‌شود.
          {pendingMedia > 0 ? ` ${formatCount(pendingMedia, "fa-IR")} فاکتور در انتظار تأیید است.` : " هیچ فاکتوری در انتظار تأیید نیست."}
        </p>
        {mediaOrders.length === 0 && <div className="empty-note"><ShoppingCart size={18} /><span>هنوز فاکتور فیلم یا آهنگی ثبت نشده است.</span></div>}
        {mediaOrders.length > 0 && (
          <div className="rule-list is-scroll">
            {mediaOrders.map(order => (
              <div key={order.id} className="member-row">
                <ShoppingCart size={14} />
                <strong>{order.kind === "video.generate" ? "فیلم" : "آهنگ"}</strong>
                <span>
                  {formatRial(order.priceMinor, "fa-IR")} · {MEDIA_STATUS_FA[order.status] ?? order.status} · {new Date(order.createdAt).toLocaleString("fa-IR")}
                  {order.prompt ? ` · ${order.prompt.slice(0, 80)}` : ""}
                  {order.error ? ` · ${order.error}` : ""}
                </span>
                {order.status === "pending_owner_approval" && (
                  <div className="row-actions">
                    <button className="sk-primary catalog-btn" disabled={busyId === order.id} onClick={() => void decideMedia(order, "approve")}>
                      <CheckCircle2 size={14} /> تأیید و شروع ساخت
                    </button>
                    <button className="sk-ghost catalog-btn" disabled={busyId === order.id} onClick={() => void decideMedia(order, "reject")}>
                      <XCircle size={14} /> رد
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
