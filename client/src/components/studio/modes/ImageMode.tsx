import { MediaModeBase } from "./MediaModeBase";
import type { StudioModeProps } from "@/types/studio";

export default function ImageMode({ language, isGuest = false }: StudioModeProps) {
  const t = (fa: string, en: string, tr: string) => (language === "en" ? en : language === "tr" ? tr : fa);
  return (
    <MediaModeBase
      language={language}
      isGuest={isGuest}
      kind="image.generate"
      title={t("ساخت و ویرایش عکس", "Image generation", "Görüntü üretimi")}
      intro={t(
        "توصیف صحنه را بنویسید و فرمت و اندازهٔ خروجی را انتخاب کنید.",
        "Describe the scene and choose the output format and size.",
        "Sahneyi tanımlayın ve çıktı biçimini ve boyutunu seçin."
      )}
      submitLabel={t("ساخت عکس", "Create image", "Görüntü oluştur")}
      disabledNote={t(
        "ارائه‌دهندهٔ عکس هنوز متصل نیست.",
        "The image provider is not connected yet.",
        "Görüntü sağlayıcısı henüz bağlı değil."
      )}
      fields={[
        { name: "prompt", type: "textarea", label: t("توصیف تصویر", "Image prompt", "Görüntü istemi"), placeholder: t("مثلاً یک ربات فیروزه‌ای دوستانه…", "e.g. a friendly turquoise robot…", "örn. dost canlısı turkuaz bir robot…") },
        { name: "negativePrompt", type: "text", label: t("چیزهایی که نمی‌خواهید", "Negative prompt", "Negatif istem") },
        { name: "seed", type: "number", label: t("Seed (اختیاری)", "Seed (optional)", "Seed (isteğe bağlı)") },
      ]}
      specFields={[
        {
          name: "format", type: "select", label: t("فرمت", "Format", "Biçim"),
          options: [{ value: "png", label: "PNG" }, { value: "jpg", label: "JPG" }, { value: "webp", label: "WebP" }],
        },
        {
          name: "aspect", type: "select", label: t("نسبت تصویر", "Aspect ratio", "En-boy oranı"),
          options: [
            { value: "1:1", label: "1:1" }, { value: "9:16", label: "9:16" },
            { value: "16:9", label: "16:9" }, { value: "4:3", label: "4:3" },
          ],
        },
        { name: "width", type: "number", label: t("عرض (پیکسل)", "Width (px)", "Genişlik (px)") },
        { name: "height", type: "number", label: t("ارتفاع (پیکسل)", "Height (px)", "Yükseklik (px)") },
      ]}
    />
  );
}
