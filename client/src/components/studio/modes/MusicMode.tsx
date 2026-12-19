import { MediaModeBase } from "./MediaModeBase";
import type { StudioModeProps } from "@/types/studio";

export default function MusicMode({ language, isGuest = false }: StudioModeProps) {
  const t = (fa: string, en: string, tr: string) => (language === "en" ? en : language === "tr" ? tr : fa);
  return (
    <MediaModeBase
      language={language}
      isGuest={isGuest}
      kind="music.generate"
      title={t("تولید موسیقی", "Music generation", "Müzik üretimi")}
      intro={t(
        "سبک، حس، BPM و ترانه را وارد کنید. استفاده از صدای مرجع نیازمند رضایت صریح صاحب صدا است.",
        "Enter style, mood, BPM and lyrics. Using a reference voice requires explicit consent from the voice owner.",
        "Stil, mod, BPM ve şarkı sözü girin. Referans ses için açık onay gereklidir."
      )}
      submitLabel={t("ساخت آهنگ", "Create music", "Müzik oluştur")}
      disabledNote={t("provider موسیقی هنوز متصل نیست.", "Music provider not connected yet.", "Müzik sağlayıcısı henüz bağlı değil.")}
      fields={[
        { name: "style", type: "text", label: t("سبک", "Style", "Stil"), placeholder: t("مثلاً پاپ ایرانی، Jazz...", "e.g. Iranian pop, Jazz...", "örn. İran pop, Jazz...") },
        { name: "mood", type: "text", label: t("حس", "Mood", "Mod"), placeholder: t("مثلاً شاد، آرام، حماسی...", "e.g. happy, calm, epic...", "örn. mutlu, sakin, destansı...") },
        { name: "bpm", type: "number", label: t("BPM", "BPM", "BPM"), placeholder: "120" },
        { name: "lyrics", type: "textarea", label: t("ترانه (اختیاری)", "Lyrics (optional)", "Şarkı sözü (isteğe bağlı)") },
        {
          name: "consent", type: "select", label: t("رضایت صدای مرجع", "Reference voice consent", "Referans ses onayı"),
          options: [
            { value: "", label: t("— بدون صدای مرجع —", "— No reference voice —", "— Referans ses yok —") },
            { value: "yes", label: t("تأیید می‌کنم — مالک صدا رضایت داده است", "I confirm — voice owner has consented", "Onaylıyorum — ses sahibi onay verdi") },
          ],
        },
      ]}
      specFields={[
        {
          name: "format", type: "select", label: t("فرمت", "Format", "Biçim"),
          options: [{ value: "mp3", label: "MP3" }, { value: "wav", label: "WAV" }],
        },
        {
          name: "bitrate", type: "select", label: t("بیت‌ریت", "Bitrate", "Bit hızı"),
          options: [{ value: "128", label: "128 kbps" }, { value: "192", label: "192 kbps" }, { value: "320", label: "320 kbps" }],
        },
        { name: "sampleRate", type: "select", label: t("نرخ نمونه", "Sample rate", "Örnekleme hızı"), options: [{ value: "44100", label: "44.1 kHz" }, { value: "48000", label: "48 kHz" }] },
        { name: "seconds", type: "number", label: t("مدت (ثانیه)", "Duration (seconds)", "Süre (saniye)"), placeholder: "30" },
      ]}
    />
  );
}
