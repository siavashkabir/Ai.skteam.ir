import { useEffect, useState } from "react";
import { Mic, PhoneOff, RefreshCw, Volume2 } from "lucide-react";
import { authenticatedFetch } from "@/lib/api";

type VoiceSession = { id: string; mode: string; status: string; created_at: string };

export default function VoiceStudio({ language = "fa" }: { language?: "fa" | "en" | "tr" }) {
  const [sessions, setSessions] = useState<VoiceSession[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const t = (fa: string, en: string, tr: string) => (language === "en" ? en : language === "tr" ? tr : fa);

  async function load() {
    const r = await authenticatedFetch("/api/voice/sessions");
    if (r.ok) setSessions(((await r.json()) as { sessions: VoiceSession[] }).sessions ?? []);
  }

  useEffect(() => {
    void load();
  }, []);

  async function start() {
    setBusy(true);
    setNotice(null);
    try {
      const r = await authenticatedFetch("/api/voice/sessions", {
        method: "POST",
        body: JSON.stringify({ mode: "conversation" }),
      });
      const p = (await r.json().catch(() => ({}))) as { realtime?: { configured: boolean } };
      if (!r.ok) {
        setNotice("VOICE_SESSION_CREATE_FAILED");
        return;
      }
      if (!p.realtime?.configured) {
        setNotice(
          t(
            "نشست ساخته شد؛ provider صوتی زنده هنوز متصل نیست.",
            "Session created; the live voice provider is not connected yet.",
            "Oturum oluşturuldu; canlı ses sağlayıcısı henüz bağlı değil.",
          ),
        );
      }
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function end(id: string) {
    await authenticatedFetch(`/api/voice/sessions/${id}/end`, { method: "POST" });
    await load();
  }

  return (
    <div className="sk-voice-studio">
      <div className="sk-voice-stage">
        <span className="sk-voice-orb">
          <Mic size={30} />
        </span>
        <h2>{t("گفت‌وگوی صوتی زنده", "Live voice", "Canlı ses")}</h2>
        <p>
          {t(
            "میکروفون و پاسخ صوتی پس از اتصال provider فعال می‌شود.",
            "Microphone and voice replies activate once a provider is connected.",
            "Mikrofon ve sesli yanıtlar sağlayıcı bağlandığında etkinleşir.",
          )}
        </p>
        <button className="sk-primary" disabled={busy} onClick={() => void start()}>
          {busy ? <RefreshCw size={15} className="spin" /> : <Volume2 size={15} />}
          {t("شروع نشست", "Start session", "Oturum başlat")}
        </button>
        {notice && <div className="sk-billing-notice">{notice}</div>}
      </div>

      <div className="sk-voice-history">
        {sessions.map((s) => (
          <div className="sk-voice-row" key={s.id}>
            <span className={`sk-dot is-${s.status}`} />
            <strong>{s.mode}</strong>
            <small>{new Date(s.created_at).toLocaleString(language === "fa" ? "fa-IR" : "en-US")}</small>
            {(s.status === "created" || s.status === "active") && (
              <button className="sk-secondary-danger" onClick={() => void end(s.id)}>
                <PhoneOff size={13} />
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
