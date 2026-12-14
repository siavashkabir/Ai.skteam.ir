import { useCallback, useEffect, useState } from "react";
import { Check, Copy, Link2, Loader2, X } from "lucide-react";
import { authenticatedFetch } from "@/lib/api";

type Share = { token: string; created_at: string; revoked_at: string | null; view_count: number; last_viewed_at: string | null };

/** Makes, shows and revokes the read-only link of one conversation. */
export default function ShareDialog({ conversationId, onClose }: { conversationId: string; onClose: () => void }) {
  const [share, setShare] = useState<Share | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    const response = await authenticatedFetch(`/api/conversations/${conversationId}/share`);
    if (response.ok) {
      const payload = (await response.json()) as { share: Share | null };
      setShare(payload.share);
    }
    setLoading(false);
  }, [conversationId]);

  useEffect(() => { void load(); }, [load]);

  const link = share && !share.revoked_at ? `${window.location.origin}/share/${share.token}` : "";

  const create = async () => {
    setBusy(true);
    setNotice("");
    const response = await authenticatedFetch(`/api/conversations/${conversationId}/share`, { method: "POST" });
    if (response.ok) {
      const payload = (await response.json()) as { share: Share };
      setShare(payload.share);
    } else setNotice("ساخت لینک انجام نشد؛ دوباره تلاش کن.");
    setBusy(false);
  };

  const revoke = async () => {
    if (!window.confirm("لینک اشتراک لغو شود؟ بعد از این، هیچ‌کس با آن لینک گفتگو را نمی‌بیند.")) return;
    setBusy(true);
    const response = await authenticatedFetch(`/api/conversations/${conversationId}/share`, { method: "DELETE" });
    if (response.ok) { setNotice("لینک لغو شد."); await load(); }
    else setNotice("لغو لینک انجام نشد.");
    setBusy(false);
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch { setNotice("کپی نشد؛ لینک را دستی انتخاب کن."); }
  };

  return (
    <div className="share-backdrop" role="dialog" aria-modal="true" aria-label="اشتراک گفتگو" onClick={onClose}>
      <div className="share-card" onClick={event => event.stopPropagation()}>
        <div className="share-head">
          <h2><Link2 size={16} /> اشتراک گذاشتن گفتگو</h2>
          <button aria-label="بستن" onClick={onClose}><X size={16} /></button>
        </div>
        <p className="share-lead">هر کسی با این لینک می‌تواند گفتگو را بخواند؛ پیام دادن ممکن نیست و نیازی به ورود ندارد.</p>
        {loading && <p className="pane-hint"><Loader2 size={14} className="spin" /> در حال خواندن…</p>}
        {!loading && !share && (
          <button className="sk-primary" onClick={() => void create()} disabled={busy}>{busy ? "در حال ساخت…" : "ساخت لینک"}</button>
        )}
        {share && !share.revoked_at && (
          <>
            <div className="share-link-row">
              <input readOnly value={link} dir="ltr" onFocus={event => event.currentTarget.select()} aria-label="لینک اشتراک" />
              <button onClick={() => void copy()}>{copied ? <Check size={14} /> : <Copy size={14} />}{copied ? "کپی شد" : "کپی"}</button>
            </div>
            <p className="share-meta">
              ساخته‌شده: {new Date(share.created_at).toLocaleString("fa-IR")} · بازدید: {share.view_count.toLocaleString("fa-IR")}
              {share.last_viewed_at ? ` · آخرین بازدید: ${new Date(share.last_viewed_at).toLocaleString("fa-IR")}` : ""}
            </p>
            <button className="share-revoke" onClick={() => void revoke()} disabled={busy}>لغو لینک</button>
          </>
        )}
        {share?.revoked_at && (
          <p className="share-meta">این لینک لغو شده است. برای لینک تازه، دوباره «ساخت لینک» را بزن.</p>
        )}
        {notice && <p className="settings-message" role="status">{notice}</p>}
      </div>
    </div>
  );
}
