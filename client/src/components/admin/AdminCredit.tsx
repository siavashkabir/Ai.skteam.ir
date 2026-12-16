import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Coins, Save, XCircle } from "lucide-react";
import { authenticatedFetch } from "@/lib/api";
import { useScrollMemory, useSessionState } from "@/lib/persistentState";

type Member = { id: string; display_name: string | null; role: string };

/** Credit charge for the admin role: pick one member, write an integer amount and a reason. */
export default function AdminCredit() {
  const [members, setMembers] = useState<Member[]>([]);
  const [memberId, setMemberId] = useSessionState<string>("sk-admin-credit-member", "");
  const [amount, setAmount] = useSessionState<string>("sk-admin-credit-amount", "");
  const [note, setNote] = useSessionState<string>("sk-admin-credit-note", "");
  const [message, setMessage] = useSessionState<string>("sk-admin-credit-message", "");
  const listScrollRef = useScrollMemory<HTMLDivElement>("admin-credit-members");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const response = await authenticatedFetch("/api/admin/members?limit=100");
    if (response.ok) {
      const payload = (await response.json()) as { members?: Member[] };
      const rows = payload.members ?? [];
      setMembers(rows);
      setMemberId(current => current || rows[0]?.id || "");
    } else {
      setNotice({ ok: false, text: "خواندن فهرست اعضا انجام نشد. دوباره تلاش کن." });
    }
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const submit = async () => {
    const value = Number(amount);
    if (!memberId) { setNotice({ ok: false, text: "اول یک عضو را انتخاب کن." }); return; }
    if (!Number.isSafeInteger(value) || value === 0) { setNotice({ ok: false, text: "مقدار اعتبار باید عدد صحیح و غیر صفر باشد (مثبت برای شارژ، منفی برای کسر)." }); return; }
    if (!note.trim()) { setNotice({ ok: false, text: "دلیل شارژ را بنویس؛ در دفترکل و گزارش رویداد ثبت می‌شود." }); return; }
    setBusy(true);
    setNotice(null);
    const response = await authenticatedFetch("/api/admin/credits", {
      method: "POST",
      body: JSON.stringify({ ownerId: memberId, amount: value, note: note.trim(), message: message.trim() }),
    });
    const payload = (await response.json().catch(() => ({}))) as { error?: string; messageSent?: boolean };
    if (response.ok) {
      const member = members.find(row => row.id === memberId);
      const sent = message.trim();
      const delivery = sent ? (payload.messageSent === false ? " ولی پیام در صندوق عضو ثبت نشد." : " و پیام به صندوق عضو فرستاده شد.") : "";
      setNotice({ ok: payload.messageSent !== false, text: `${value > 0 ? "شارژ" : "کسر"} ${Math.abs(value).toLocaleString("fa-IR")} اعتبار برای ${member?.display_name || "عضو"} ثبت شد${delivery}` });
      setAmount("");
      setNote("");
      setMessage("");
    } else {
      setNotice({ ok: false, text: payload.error === "INVALID_CREDIT_ADJUSTMENT" ? "مقدار و دلیل شارژ را کامل کن." : "ثبت اعتبار انجام نشد." });
    }
    setBusy(false);
  };

  return (
    <div className="admin-grid single-wide">
      <div className="admin-panel">
        <div className="card-title-row">
          <div><span className="eyebrow">شارژ اعتبار</span><h2>اعضا و شارژ اعتبار</h2></div>
          <Coins size={19} />
        </div>
        <p className="panel-lead">مقدار مثبت به اعتبار عضو اضافه می‌شود و مقدار منفی کم می‌شود. هر تغییر با نام تو در دفترکل ثبت می‌شود.</p>
        {notice && <div className={notice.ok ? "provider-wizard-ok" : "provider-wizard-alert"} role="status">{notice.ok ? <CheckCircle2 size={14} /> : <XCircle size={14} />}{notice.text}</div>}
        <div className="provider-wizard-grid">
          <label className="provider-wizard-field">
            <span>عضو</span>
            <select value={memberId} onChange={event => setMemberId(event.target.value)} disabled={loading || members.length === 0}>
              {members.length === 0 && <option value="">{loading ? "در حال خواندن اعضا…" : "عضوی پیدا نشد"}</option>}
              {members.map(member => (
                <option key={member.id} value={member.id}>{member.display_name || "بدون نام"} · {member.role}</option>
              ))}
            </select>
          </label>
          <label className="provider-wizard-field">
            <span>مقدار اعتبار</span>
            <input type="number" step={1} inputMode="numeric" dir="ltr" placeholder="مثلاً 1000" value={amount} onChange={event => setAmount(event.target.value)} />
          </label>
          <label className="provider-wizard-field">
            <span>دلیل شارژ</span>
            <input placeholder="مثلاً شارژ دستی پس از واریز" value={note} onChange={event => setNote(event.target.value)} />
          </label>
          <label className="provider-wizard-field">
            <span>پیام به عضو (اختیاری)</span>
            <textarea rows={2} placeholder="این پیام همراه مبلغ شارژ در صندوق پیام عضو دیده می‌شود. خالی گذاشتن هم اشکالی ندارد." value={message} onChange={event => setMessage(event.target.value)} />
          </label>
        </div>
        <div className="provider-wizard-actions">
          <button className="sk-primary catalog-btn" onClick={() => void submit()} disabled={busy || loading}>
            <Save size={14} />{busy ? "در حال ثبت…" : "ثبت اعتبار"}
          </button>
        </div>
      </div>

      <div className="admin-panel">
        <div className="card-title-row"><div><span className="eyebrow">اعضا</span><h2>فهرست اعضا</h2></div><Coins size={19} /></div>
        {members.length === 0 ? <div className="empty-note"><span>{loading ? "در حال خواندن اعضا…" : "عضوی برای نمایش وجود ندارد."}</span></div> : (
          <div className="rule-list is-scroll" ref={listScrollRef}>
            {members.map(member => (
              <div key={member.id} className="member-row">
                <strong>{member.display_name || "بدون نام"}</strong>
                <span>{member.role}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
