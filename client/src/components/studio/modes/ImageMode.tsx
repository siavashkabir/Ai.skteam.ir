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
        "برای ویرایش عکس، عکس مدل/آدم و عکس لباس/محصول را آپلود کنید و بنویسید چه تغییری می‌خواهید (مثلاً «لباس عکس دوم را تن آدم عکس اول کن»). برای ساخت عکس تازه فقط صحنه را توصیف کنید.",
        "To edit a photo, upload the person/model photo and the clothing/product photo and say what to change (for example: put the clothing from the second photo on the person in the first). For a new image, just describe the scene.",
        "Fotoğraf düzenlemek için kişi/model ve kıyafet/ürün fotoğrafını yükleyip neyin değişeceğini yazın. Yeni görsel için sahneyi anlatmanız yeterlidir."
      )}
      submitLabel={t("ساخت عکس", "Create image", "Görüntü oluştur")}
      disabledNote={t(
        "ارائه‌دهندهٔ عکس هنوز متصل نیست.",
        "The image provider is not connected yet.",
        "Görüntü sağlayıcısı henüz bağlı değil."
      )}
      fields={[
        { name: "prompt", type: "textarea", label: t("توصیف یا دستور ویرایش", "Image prompt or edit instruction", "Görüntü istemi veya düzenleme talimatı"), placeholder: t("مثلاً: لباس عکس دوم را تن آدم عکس اول کن…", "e.g. put the clothing from the second photo on the person in the first…", "örn. ikinci fotoğraftaki kıyafeti ilk fotoğraftaki kişiye giydir…") },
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
