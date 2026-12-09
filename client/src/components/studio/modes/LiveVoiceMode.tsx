import { Mic } from "lucide-react";
import type { StudioModeProps } from "@/types/studio";

export default function LiveVoiceMode({ language }: StudioModeProps) {
  const t = (fa: string, en: string, tr: string) =>
    language === "en" ? en : language === "tr" ? tr : fa;
  return (
    <div className="sk-empty">
      <Mic size={28} style={{ color: "var(--sk-brand-2)" }} />
      <strong style={{ color: "var(--sk-text)" }}>
        {t("مکالمه صوتی زنده", "Live voice", "Canlı ses")}
      </strong>
      <span>
        {t(
          "دسترسی میکروفون و provider صوتی (STT/TTS) باید فعال باشد. رابط کامل آماده است و پس از اتصال فعال می‌شود.",
          "Microphone access and an audio provider (STT/TTS) are required. The UI is ready and activates once connected.",
          "Mikrofon erişimi ve ses sağlayıcısı (STT/TTS) gereklidir."
        )}
      </span>
      <span className="sk-badge-pending">
        {t("نیازمند اتصال STT/TTS", "STT/TTS setup required", "STT/TTS kurulumu gerekli")}
      </span>
    </div>
  );
}
