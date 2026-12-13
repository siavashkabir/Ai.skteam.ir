import { useEffect, useState } from "react";
import { Database } from "lucide-react";
import { Button } from "@/components/ui/button";
import { authenticatedFetch } from "@/lib/api";

type State = { connected: boolean; url: string | null; tokenEnd: string | null; status: string; lastTestedAt: string | null };

/** An empty or malformed field is a sentence, never a dead button. */
export function tursoValidation(url: string, token: string): string | null {
  if (!url.trim() || !token.trim()) return "نشانی پایگاه و توکن را وارد کن؛ هر دو لازم است.";
  if (!/^(libsql|https?|wss?):\/\//i.test(url.trim())) return "نشانی باید با libsql:// شروع شود.";
  return null;
}

/** One Turso database per member. The token stays encrypted and only its end is shown. */
export default function TursoCard() {
  const [state, setState] = useState<State | null>(null);
  const [url, setUrl] = useState("");
  const [token, setToken] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const response = await authenticatedFetch("/api/turso");
    if (response.ok) setState((await response.json() as { turso: State }).turso);
  };

  useEffect(() => { void load(); }, []);

  const connect = async () => {
    // An empty field is a real error with a sentence, not a dead button.
    const invalid = tursoValidation(url, token);
    if (invalid) { setMessage(invalid); return; }
    setBusy(true);
    try {
      const response = await authenticatedFetch("/api/turso", { method: "POST", body: JSON.stringify({ url, token }) });
      const payload = await response.json().catch(() => ({})) as { detail?: string };
      if (!response.ok) { setMessage(payload.detail ?? "اتصال Turso برقرار نشد."); return; }
      setToken("");
      await load();
      setMessage("Turso وصل شد.");
    } finally { setBusy(false); }
  };

  const test = async () => {
    const response = await authenticatedFetch("/api/turso/test", { method: "POST" });
    setMessage(response.ok ? "اتصال سالم است." : "اتصال پاسخ نداد.");
    await load();
  };

  const probe = async () => {
    const response = await authenticatedFetch("/api/turso/probe", { method: "POST" });
    const payload = await response.json().catch(() => ({})) as { detail?: string };
    setMessage(response.ok ? "جدول نمونه _sk_probe در پایگاه خودت ساخته شد." : payload.detail ?? "ساخت جدول انجام نشد.");
  };

  return (
    <div className="settings-panel">
      <div className="panel-icon mint"><Database size={18} /></div>
      <div className="settings-panel-body">
        <h2>Turso خودت</h2>
        <p>هر عضو پایگاه خودش را می‌آورد. رشته و توکن رمزگذاری‌شده می‌مانند و فقط انتهای توکن دیده می‌شود. دادهٔ SK Team از این راه خوانده نمی‌شود.</p>
        {state?.connected ? (
          <div className="row-actions">
            <span className="status-pill ok">{state.url}</span>
            <span className="muted">توکن: ••••{state.tokenEnd}</span>
            <Button variant="outline" size="sm" onClick={() => void test()}>تست اتصال</Button>
            <Button variant="outline" size="sm" onClick={() => void probe()}>ساخت جدول نمونه</Button>
            <Button variant="ghost" size="sm" onClick={() => void (async () => { await authenticatedFetch("/api/turso", { method: "DELETE" }); await load(); setMessage("اتصال قطع شد."); })()}>قطع اتصال</Button>
          </div>
        ) : (
          <div className="github-connect">
            <input value={url} placeholder="libsql://my-db.turso.io" dir="ltr" onChange={event => setUrl(event.target.value)} />
            <input type="password" value={token} placeholder="توکن پایگاه" dir="ltr" autoComplete="off" onChange={event => setToken(event.target.value)} />
            <Button size="sm" disabled={busy} onClick={() => void connect()}>ذخیره و تست</Button>
          </div>
        )}
        {message && <p className="settings-message" role="status">{message}</p>}
      </div>
    </div>
  );
}
