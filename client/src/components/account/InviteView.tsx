import { useEffect, useState } from "react";
import { Check, Copy, Gift, Link2, Users } from "lucide-react";
import { authenticatedFetch } from "@/lib/api";
import { Button } from "@/components/ui/button";

type InviteData = {
  code: string;
  link: string;
  rewardCredits: number;
  rewardRule: string;
  joined: number;
  rewarded: number;
  pending: number;
  creditsEarned: number;
};

/** /invite inside the panel: the member's link and their real invite numbers. */
export default function InviteView() {
  const [data, setData] = useState<InviteData | null>(null);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    void authenticatedFetch("/api/invite").then(async response => {
      if (!active) return;
      if (response.ok) setData((await response.json()) as InviteData);
      else setFailed(true);
    });
    return () => { active = false; };
  }, []);

  const copy = async () => {
    if (!data) return;
    try {
      await navigator.clipboard.writeText(data.link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch { /* clipboard can be blocked; the link stays visible to copy by hand */ }
  };

  if (failed) return <div className="page-view"><div className="admin-panel"><strong>خواندن اطلاعات دعوت انجام نشد.</strong><p className="panel-lead">دوباره صفحه را باز کن.</p></div></div>;
  if (!data) return <div className="page-view"><div className="admin-panel">در حال خواندن لینک دعوت…</div></div>;

  return (
    <div className="page-view invite-view">
      <div className="admin-panel">
        <div className="card-title-row">
          <div><span className="eyebrow">دعوت دوستان</span><h2>دوستت را دعوت کن، هر دو اعتبار بگیرید</h2></div>
          <Gift size={20} />
        </div>
        <p className="panel-lead">{data.rewardRule} پاداش هر دعوت: {data.rewardCredits.toLocaleString("fa-IR")} اعتبار برای هر دو نفر.</p>
        <div className="invite-link-row">
          <code dir="ltr">{data.link}</code>
          <Button size="sm" onClick={() => void copy()}><Copy size={15} /> {copied ? "کپی شد" : "کپی لینک"}</Button>
        </div>
        <div className="invite-code-row"><span>کد دعوت: <strong dir="ltr">{data.code}</strong></span><Link2 size={15} /></div>
        <div className="metrics-grid">
          <div className="metric-card"><Users size={16} /><span>دعوت‌شده‌ها</span><strong>{data.joined.toLocaleString("fa-IR")}</strong></div>
          <div className="metric-card"><Check size={16} /><span>پاداش پرداخت‌شده</span><strong>{data.rewarded.toLocaleString("fa-IR")}</strong></div>
          <div className="metric-card"><Gift size={16} /><span>اعتبار از دعوت</span><strong>{data.creditsEarned.toLocaleString("fa-IR")}</strong></div>
          <div className="metric-card"><Users size={16} /><span>در انتظار اولین استفاده</span><strong>{data.pending.toLocaleString("fa-IR")}</strong></div>
        </div>
      </div>
    </div>
  );
}
