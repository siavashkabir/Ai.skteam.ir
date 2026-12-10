import { isNativeApp } from "../platform";

/** Save a blob with a normal browser download. */
export function downloadBlobWeb(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function blobToBase64(blob: Blob): Promise<string> {
  const buffer = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let index = 0; index < buffer.length; index += 8192) {
    binary += String.fromCharCode(...buffer.subarray(index, index + 8192));
  }
  return btoa(binary);
}

/**
 * On the web the file is downloaded. In the app it is written to the cache and
 * handed to the Android share sheet, because a WebView cannot download.
 */
export async function saveOrShare(blob: Blob, filename: string): Promise<"downloaded" | "shared"> {
  if (!isNativeApp()) {
    downloadBlobWeb(blob, filename);
    return "downloaded";
  }
  const { Filesystem, Directory } = await import("@capacitor/filesystem");
  const { Share } = await import("@capacitor/share");
  const { uri } = await Filesystem.writeFile({
    path: filename,
    data: await blobToBase64(blob),
    directory: Directory.Cache,
    recursive: true,
  });
  await Share.share({ title: filename, url: uri });
  return "shared";
}
