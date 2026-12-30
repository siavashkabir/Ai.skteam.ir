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
        "فقط خواسته‌ات را بنویس؛ پرامپت دقیق انگلیسی خودکار ساخته می‌شود و به مدل تصویر می‌رسد. مثلاً «یک عکس از یک زن جوان با مانتو و روسری آبی در خیابان بارانی». برای ویرایش عکس، عکس مدل/آدم و عکس لباس/محصول را آپلود کن و تغییر را بگو.",
        "Just describe what you want; the precise English prompt is written for you and sent to the image model. For example: a young woman in a blue coat and headscarf on a rainy street. To edit a photo, upload the person/model photo and the clothing/product photo and say what to change.",
        "Sadece isteğinizi yazın; ayrıntılı İngilizce istem sizin için yazılır ve görsel modeline gönderilir. Fotoğraf düzenlemek için kişi/model ve kıyafet/ürün fotoğrafını yükleyip neyin değişeceğini yazın."
      )}
      submitLabel={t("ساخت عکس", "Create image", "Görüntü oluştur")}
      disabledNote={t(
        "ارائه‌دهندهٔ عکس هنوز متصل نیست.",
        "The image provider is not connected yet.",
        "Görüntü sağlayıcısı henüz bağlı değil."
      )}
      fields={[
        { name: "prompt", type: "textarea", label: t("خواستهٔ تو", "What you want", "İsteğiniz"), placeholder: t("مثلاً: یک عکس از دو دوست جوان روی نیمکت پارک…", "e.g. a photo of two young friends on a park bench…", "örn. parkta bir bankta iki genç arkadaş…") },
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
