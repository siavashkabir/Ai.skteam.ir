import { MediaModeBase } from "./MediaModeBase";
import type { StudioModeProps } from "@/types/studio";

export default function ImageMode({ language }: StudioModeProps) {
  const t = (fa: string, en: string, tr: string) =>
    language === "en" ? en : language === "tr" ? tr : fa;
  return (
    <MediaModeBase
      title={t("تولید تصویر", "Image generation", "Görüntü üretimi")}
      intro={t(
        "توضیح تصویر، نسبت و سبک را وارد کنید.",
        "Describe the image, choose aspect ratio and style.",
        "Görüntüyü, oranı ve stili tanımlayın."
      )}
      submitLabel={t("تولید تصویر", "Generate image", "Üret")}
      endpoint="/api/v1/media/image"
      disabledNote={t(
        "provider تصویر هنوز متصل نیست.",
        "Image provider not connected yet.",
        "Görüntü sağlayıcısı henüz bağlı değil."
      )}
      fields={[
        {
          name: "prompt", type: "textarea",
          label: t("توضیح تصویر", "Prompt", "İstem"),
          placeholder: t("مثلاً لوگوی مینیمال آبی...", "e.g. a minimal blue logo...", "örn. minimal mavi logo..."),
        },
        {
          name: "aspect", type: "select",
          label: t("نسبت تصویر", "Aspect ratio", "Görüntü oranı"),
          options: [{ value: "1:1", label: "1:1 — مربع" }, { value: "4:5", label: "4:5 — پرتره" }, { value: "16:9", label: "16:9 — افقی" }],
        },
        {
          name: "style", type: "select",
          label: t("سبک", "Style", "Stil"),
          options: [
            { value: "realistic", label: t("واقع‌گرایانه", "Realistic", "Gerçekçi") },
            { value: "anime", label: t("انیمه", "Anime", "Anime") },
            { value: "minimal", label: t("مینیمال", "Minimal", "Minimal") },
            { value: "3d", label: t("سه‌بعدی", "3D render", "3D render") },
          ],
        },
      ]}
    />
  );
}
