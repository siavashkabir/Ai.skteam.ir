import { Suspense, useEffect, useState } from "react";
import { authenticatedFetch } from "@/lib/api";
import { Clock3 } from "lucide-react";
import { studioModes, labelFor } from "./studioRegistry";
import type { StudioModeKey } from "@/types/studio";
import { type Language } from "@/lib/i18n";
import { useSessionState } from "@/lib/persistentState";

export default function UnifiedStudio({ language, initialMode, isGuest = false }: { language: Language; initialMode?: StudioModeKey; isGuest?: boolean }) {
  const [active, setActive] = useSessionState<StudioModeKey>("sk-studio-mode", initialMode ?? "chat");
  // Media modes ask the server what is really connected; no static "needs a provider" line.
  const [media, setMedia] = useState<{ ready: boolean; hint?: string | null; provider?: string | null; model?: string | null } | null>(null);
  const mediaKind = active === "image" ? "image" : active === "video" ? "video" : active === "music" ? "music" : active === "voice" ? "voice" : null;
  useEffect(() => {
    if (!mediaKind) { setMedia(null); return; }
    let alive = true;
    void authenticatedFetch(`/api/media/ready?kind=${mediaKind}`).then(async response => {
      if (!response.ok) return;
      const payload = (await response.json()) as { ready: boolean; hint?: string | null; provider?: string | null; model?: string | null };
      if (alive) setMedia(payload);
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [mediaKind]);
  // A section link (coding, media) opens that mode, not the chat from last time.
  useEffect(() => { if (initialMode) setActive(initialMode); }, [initialMode]);
  const current = studioModes.find((m) => m.key === active) ?? studioModes[0];
  const ActiveComponent = current.component;

  const setupLabel =
    language === "en" ? "setup" : language === "tr" ? "kurulum" : "اتصال";
  const needsSetup =
    language === "en"
      ? "This mode needs a connected provider. The UI is fully ready; no fake output is shown until a real provider responds."
      : language === "tr"
      ? "Bu mod bağlı bir sağlayıcı gerektirir. Arayüz hazır; gerçek sağlayıcı yanıt verene kadar sahte çıktı gösterilmez."
      : "خروجی این حالت نیازمند اتصال provider است. رابط کامل آماده است و تا زمان پاسخ provider واقعی، هیچ داده ساختگی نمایش داده نمی‌شود.";
  const chatReady =
    language === "en"
      ? "Chat is active and connected to your private assistant."
      : language === "tr"
      ? "Sohbet aktif ve özel asistanınıza bağlı."
      : "حالت گفت‌وگو فعال و متصل به دستیار خصوصی شماست.";

  return (
    <div className="sk-studio">
      <div className="sk-studio-main">
        <div className="sk-studio-modes" role="tablist">
          {studioModes.map((mode) => {
            const Icon = mode.icon;
            return (
              <button
                key={mode.key}
                role="tab"
                aria-selected={active === mode.key}
                className={active === mode.key ? "active" : ""}
                onClick={() => setActive(mode.key)}
              >
                <Icon size={16} />
                {labelFor(mode, language)}
                {mode.requiresBackend && (
                  <span className="sk-badge-pending">{setupLabel}</span>
                )}
              </button>
            );
          })}
        </div>
        <div className="sk-studio-timeline">
          <Suspense
            fallback={
              <div className="sk-empty">
                <Clock3 size={18} />
                <span>در حال بارگذاری…</span>
              </div>
            }
          >
            <ActiveComponent language={language} isGuest={isGuest} />
          </Suspense>
        </div>
      </div>
      <aside className="sk-studio-inspector">
        <h3>{labelFor(current, language)}</h3>
        <p style={{ color: "var(--sk-text-dim)", fontSize: 13, lineHeight: 1.8, margin: 0 }}>
          {mediaKind
            ? media === null
              ? "در حال خواندن وضعیت provider…"
              : media.ready
                ? `${language === "en" ? "Connected" : language === "tr" ? "Bağlı" : "متصل"}: ${media.provider ?? "provider"}${media.model ? ` · ${media.model}` : ""}`
                : (media.hint ?? needsSetup)
            : chatReady}
        </p>
      </aside>
    </div>
  );
}
