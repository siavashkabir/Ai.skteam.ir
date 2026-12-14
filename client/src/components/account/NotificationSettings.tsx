import { useEffect, useState } from "react";
import { Bell, BellRing, Volume2 } from "lucide-react";
import { pushSupport, playChime, setSoundEnabled, soundEnabled, pushEnabled, setPushEnabled, enableWebPush, disableWebPush, pushDeviceId } from "@/lib/notify";

/**
 * Simple notification settings: one switch for the sound, one for Web Push and one clear button
 * for the browser permission. An unsupported browser gets a plain Persian sentence, not a crash.
 */
export default function NotificationSettings() {
  const [sound, setSound] = useState(soundEnabled);
  const [push, setPush] = useState(pushEnabled);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const support = pushSupport();

  useEffect(() => { setPush(pushEnabled()); }, []);

  const togglePush = async (value: boolean) => {
    setBusy(true);
    setNotice(null);
    if (!value) {
      await disableWebPush();
      setPush(false);
      setNotice("اعلان پس‌زمینه خاموش شد.");
      setBusy(false);
      return;
    }
    const result = await enableWebPush(pushDeviceId());
    setPush(result.ok);
    if (!result.ok) setPushEnabled(false);
    setNotice(result.message);
    setBusy(false);
  };

  return (
    <div className="settings-panel notification-settings">
      <div className="panel-icon gold"><Bell size={18} /></div>
      <div className="settings-panel-body">
        <h2>اعلان پایان کار</h2>
        <p>وقتی کار سمت سرور تمام شد یا خطا داد، صدا و پیام کوتاه می‌گیری. اگر پنل بسته باشد، اعلان مرورگر می‌آید.</p>
        <label className="switch-line">
          <input type="checkbox" checked={sound} onChange={event => { setSound(event.target.checked); setSoundEnabled(event.target.checked); if (event.target.checked) playChime(); }} />
          <Volume2 size={15} /> صدای کوتاه پایان کار
        </label>
        <label className="switch-line">
          <input type="checkbox" checked={push} disabled={busy || support.state === "unsupported" || support.state === "insecure"} onChange={event => void togglePush(event.target.checked)} />
          <BellRing size={15} /> اعلان مرورگر (Web Push)
        </label>
        <div className="notification-actions">
          <button className="sk-ghost catalog-btn" disabled={busy} onClick={() => void togglePush(true)}>اجازه بده</button>
          {sound && <button className="sk-ghost catalog-btn" onClick={() => playChime()}>شنیدن صدا</button>}
        </div>
        <p className={`notification-hint${support.state === "ok" ? "" : " is-warn"}`}>{support.message}</p>
        {notice && <p className="settings-message" role="status">{notice}</p>}
      </div>
    </div>
  );
}
