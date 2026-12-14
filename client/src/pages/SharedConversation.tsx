import { useEffect, useState } from "react";
import { LockKeyhole } from "lucide-react";
import { applySeo } from "@/lib/seo";

type Shared = { title: string; createdAt: string; revoked: boolean; messages: Array<{ id: string; actor: string; body: string; createdAt: string }> };

/** The public page of a shared conversation. No sign-in, read-only, Persian. */
export default function SharedConversation({ token }: { token: string }) {
  const [share, setShare] = useState<Shared | null>(null);
  const [state, setState] = useState<"loading" | "ok" | "revoked" | "missing">("loading");

  useEffect(() => {
    applySeo({ title: "گفتگوی اشتراکی | Ai.Skteam", description: "خواندن یک گفتگوی اشتراکی دستیار هوشمند SK Team.", path: `/share/${token}`, robots: "noindex, nofollow" });
    void fetch(`/api/public/share/${encodeURIComponent(token)}`)
      .then(async response => {
        const payload = await response.json().catch(() => ({})) as { share?: Shared; error?: string };
        if (response.ok && payload.share) { setShare(payload.share); setState("ok"); return; }
        if (payload.share) setShare(payload.share);
        setState(payload.error === "SHARE_REVOKED" ? "revoked" : "missing");
      })
      .catch(() => setState("missing"));
  }, [token]);

  return (
    <div className="shared-page" dir="rtl">
      <header className="shared-head">
        <a href="/" className="shared-brand"><img src="/skteam-ring.png" alt="نشان Ai.Skteam" width={34} height={34} /><span><strong>Ai.Skteam</strong><small>دستیار هوشمند SK Team</small></span></a>
        <span className="shared-badge"><LockKeyhole size={13} /> فقط خواندنی</span>
      </header>

      {state === "loading" && <p className="shared-note">در حال خواندن گفتگو…</p>}

      {state === "revoked" && (
        <section className="shared-empty">
          <h1>این لینک لغو شده است</h1>
          <p>صاحب گفتگو اشتراک را بسته است. از او لینک تازه بخواه.</p>
          <a className="shared-cta" href="/">رفتن به Ai.Skteam</a>
        </section>
      )}

      {state === "missing" && (
        <section className="shared-empty">
          <h1>این لینک پیدا نشد</h1>
          <p>ممکن است نشانی ناقص باشد یا لینک حذف شده باشد.</p>
          <a className="shared-cta" href="/">رفتن به Ai.Skteam</a>
        </section>
      )}

      {state === "ok" && share && (
        <main className="shared-main">
          <h1 dir="auto">{share.title}</h1>
          <p className="shared-meta">این گفتگو فقط خواندنی است. پیام دادن در آن ممکن نیست.</p>
          <div className="shared-messages">
            {share.messages.length === 0 && <p className="shared-note">این گفتگو هنوز پیامی ندارد.</p>}
            {share.messages.map(message => (
              <article key={message.id} className={`shared-msg ${message.actor === "member" ? "is-member" : "is-assistant"}`}>
                <span className="shared-who">{message.actor === "member" ? "کاربر" : "دستیار هوشمند SK"}</span>
                <p dir="auto">{message.body}</p>
              </article>
            ))}
          </div>
        </main>
      )}

      <footer className="shared-foot">
        <span>ساخته‌شده با Ai.Skteam</span>
        <a href="/login">ورود به پنل</a>
      </footer>
    </div>
  );
}
