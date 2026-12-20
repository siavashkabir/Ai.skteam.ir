/** Keeps each edit reference photo within 512x512: Cloudflare FLUX.2 accepts only small inputs. */
export const MAX_EDIT_REFERENCE_SIDE = 512;

/**
 * Scales one uploaded photo down to a small square-bounded copy. A phone photo can be 4000px wide;
 * the image-to-image models reject or time out on that. If the browser cannot decode the file, the
 * original file is returned so the server still decides.
 */
export async function shrinkImageForEdit(file: File, maxSide = MAX_EDIT_REFERENCE_SIDE): Promise<File> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    if (scale >= 1) {
      bitmap.close();
      return file;
    }
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) {
      bitmap.close();
      return file;
    }
    context.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/jpeg", 0.9));
    if (!blob) return file;
    const baseName = (file.name || "photo").replace(/\.[^.]+$/, "");
    return new File([blob], `${baseName}.jpg`, { type: "image/jpeg" });
  } catch {
    return file;
  }
}
