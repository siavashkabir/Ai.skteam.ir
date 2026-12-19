import { MediaModeBase } from "./MediaModeBase";
import type { StudioModeProps } from "@/types/studio";

export default function VideoMode({ language, isGuest = false }: StudioModeProps) {
  const t = (fa: string, en: string, tr: string) => (language === "en" ? en : language === "tr" ? tr : fa);
  return (
    <MediaModeBase
      language={language}
      isGuest={isGuest}
      kind="video.generate"
      title={t("تولید ویدئو", "Video generation", "Video üretimi")}
      intro={t(
        "صحنه، مدت و مشخصات خروجی را وارد کنید.",
        "Describe the scene, duration and output settings.",
        "Sahneyi, süreyi ve çıktı ayarlarını tanımlayın."
      )}
      submitLabel={t("تولید ویدئو", "Generate video", "Video üret")}
      disabledNote={t("provider ویدئو هنوز متصل نیست.", "Video provider not connected yet.", "Video sağlayıcısı henüz bağlı değil.")}
      fields={[
        { name: "prompt", type: "textarea", label: t("توضیح صحنه", "Scene prompt", "Sahne istemi"), placeholder: t("مثلاً غروب آفتاب در کنار دریا...", "e.g. sunset on a beach...", "örn. plajda gün batımı...") },
        { name: "seconds", type: "number", label: t("مدت (ثانیه)", "Duration (seconds)", "Süre (saniye)"), placeholder: "5" },
        {
          name: "style", type: "select", label: t("سبک", "Style", "Stil"),
          options: [
            { value: "cinematic", label: t("سینمایی", "Cinematic", "Sinematik") },
            { value: "animation", label: t("انیمیشن", "Animation", "Animasyon") },
            { value: "realistic", label: t("واقع‌گرایانه", "Realistic", "Gerçekçi") },
          ],
        },
      ]}
      specFields={[
        {
          name: "format", type: "select", label: t("فرمت", "Format", "Biçim"),
          options: [{ value: "mp4", label: "MP4" }, { value: "webm", label: "WebM" }],
        },
        {
          name: "resolution", type: "select", label: t("رزولوشن", "Resolution", "Çözünürlük"),
          options: [
            { value: "480p", label: "480p" }, { value: "720p", label: "720p" }, { value: "1080p", label: "1080p" },
          ],
        },
        {
          name: "aspect", type: "select", label: t("نسبت تصویر", "Aspect ratio", "En-boy oranı"),
          options: [{ value: "16:9", label: "16:9" }, { value: "9:16", label: "9:16" }, { value: "1:1", label: "1:1" }],
        },
        { name: "fps", type: "number", label: t("نرخ فریم", "Frame rate", "Kare hızı"), placeholder: "24" },
        { name: "seconds", type: "number", label: t("مدت (ثانیه)", "Duration (seconds)", "Süre (saniye)"), placeholder: "5" },
      ]}
    />
  );
}
