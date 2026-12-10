import { authenticatedFetch } from "../api";
import { getPlatform, isNativeApp } from "../platform";

/**
 * Ask for push permission, register with FCM and store the token.
 * The server only records the token; sending pushes is a later package.
 * The token never goes to a log.
 */
export async function initPushRegistration(deviceId: string): Promise<void> {
  if (!isNativeApp() || getPlatform() !== "android") return;
  try {
    const { PushNotifications } = await import("@capacitor/push-notifications");
    const permission = await PushNotifications.requestPermissions();
    if (permission.receive !== "granted") return;
    await PushNotifications.addListener("registration", (token) => {
      void authenticatedFetch("/api/push/register", {
        method: "POST",
        body: JSON.stringify({ token: token.value, deviceId, platform: "android" }),
      });
    });
    await PushNotifications.register();
  } catch {
    /* no Google services, or the user blocked notifications */
  }
}
