import { MediaModeBase } from "./MediaModeBase";
import type { StudioModeProps } from "@/types/studio";

export default function VideoMode({ language }: StudioModeProps) {
  const t = (fa: string, en: string, tr: string) =>
    language === "en" ? en : language === "tr" ? tr : fa;
  return (
    <MediaModeBase
      title={t("تولید ویدئو", "Video generation", "Video üretimi")}
      intro={t(
        "صحنه، مدت و سبک را وارد کنید.",
        "Describe the scene, duration and style.",
        "Sahneyi, süreyi ve stili tanımlayın."
      )}
      submitLabel={t("تولید ویدئو", "Generate video", "Video üret")}
      endpoint="/api/v1/media/video"
      disabledNote={t(
        "provider ویدئو هنوز متصل نیست.",
        "Video provider not connected yet.",
        "Video sağlayıcısı henüz bağlı değil."
      )}
      fields={[
        {
          name: "prompt", type: "textarea",
          label: t("توضیح صحنه", "Scene prompt", "Sahne istemi"),
          placeholder: t("مثلاً غروب آفتاب در کنار دریا...", "e.g. sunset on a beach...", "örn. plajda gün batımı..."),
        },
        {
          name: "seconds", type: "number",
          label: t("مدت (ثانیه)", "Duration (seconds)", "Süre (saniye)"),
          placeholder: "5",
        },
        {
          name: "style", type: "select",
          label: t("سبک", "Style", "Stil"),
          options: [
            { value: "cinematic", label: t("سینمایی", "Cinematic", "Sinematik") },
            { value: "animation", label: t("انیمیشن", "Animation", "Animasyon") },
            { value: "realistic", label: t("واقع‌گرایانه", "Realistic", "Gerçekçi") },
          ],
        },
      ]}
    />
  );
}
