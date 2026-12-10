import { Capacitor } from "@capacitor/core";

export type AppPlatform = "web" | "android" | "ios";

/** True inside the Capacitor shell (Android or iOS). */
export function isNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function getPlatform(): AppPlatform {
  try {
    const platform = Capacitor.getPlatform();
    return platform === "android" || platform === "ios" ? platform : "web";
  } catch {
    return "web";
  }
}

/** Open a link in the system browser in the app, and in a new tab on the web. */
export async function openExternal(url: string): Promise<void> {
  if (!url) return;
  if (isNativeApp()) {
    const { Browser } = await import("@capacitor/browser");
    await Browser.open({ url });
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

/** A short vibration on the device. Nothing on the web. */
export async function hapticTap(): Promise<void> {
  if (!isNativeApp()) return;
  try {
    const { Haptics, ImpactStyle } = await import("@capacitor/haptics");
    await Haptics.impact({ style: ImpactStyle.Light });
  } catch {
    /* the device may not have a vibrator */
  }
}
