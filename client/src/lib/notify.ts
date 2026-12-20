/**
 * Job notifications: a short sound, a small in-panel message and Web Push for a closed tab.
 *
 * The sound needs no file: a short two-tone chime from WebAudio. Push needs the browser's own
 * permission and the public VAPID key from the server. Nothing is asked before the member taps
 * "اجازه بده".
 */

const SOUND_KEY = "sk-sound-on";
const PUSH_KEY = "sk-push-on";

export function soundEnabled(): boolean {
  return localStorage.getItem(SOUND_KEY) !== "0";
}

export function setSoundEnabled(value: boolean): void {
  localStorage.setItem(SOUND_KEY, value ? "1" : "0");
}

export function pushEnabled(): boolean {
  return localStorage.getItem(PUSH_KEY) === "1";
}

export function setPushEnabled(value: boolean): void {
  localStorage.setItem(PUSH_KEY, value ? "1" : "0");
}

/** A short, soft chime. Never throws: a browser without audio simply stays quiet. */
export function playChime(): void {
  if (!soundEnabled()) return;
  try {
    const Ctx = (window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext);
    if (!Ctx) return;
    const context = new Ctx();
    const gain = context.createGain();
    gain.gain.value = 0.06;
    gain.connect(context.destination);
    const at = context.currentTime;
    for (const [index, frequency] of [880, 1180].entries()) {
      const tone = context.createOscillator();
      tone.type = "sine";
      tone.frequency.value = frequency;
      tone.connect(gain);
      tone.start(at + index * 0.12);
      tone.stop(at + index * 0.12 + 0.14);
    }
    window.setTimeout(() => { void context.close().catch(() => undefined); }, 500);
  } catch { /* no audio in this browser */ }
}

export type PushSupport = "ok" | "unsupported" | "insecure" | "denied";

/** What this browser can do, with a clear Persian message in the settings card. */
export function pushSupport(): { state: PushSupport; message: string } {
  if (typeof window === "undefined") return { state: "unsupported", message: "این مرورگر اعلان ندارد." };
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    return { state: "unsupported", message: "این مرورگر اعلان پس‌زمینه را پشتیبانی نمی‌کند. صدا داخل پنل کار می‌کند." };
  }
  if (!window.isSecureContext) return { state: "insecure", message: "اعلان فقط روی نشانی امن (https) کار می‌کند." };
  if (Notification.permission === "denied") return { state: "denied", message: "اجازهٔ اعلان در مرورگر رد شده است. از تنظیمات مرورگر اجازه بده." };
  return { state: "ok", message: "این مرورگر اعلان پس‌زمینه را پشتیبانی می‌کند." };
}

const base64UrlToBytes = (value: string): Uint8Array => {
  const clean = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = clean + "=".repeat((4 - (clean.length % 4)) % 4);
  return Uint8Array.from(atob(padded), char => char.charCodeAt(0));
};

export type PushSetupResult = { ok: boolean; message: string };

/** Permission, a service worker, a subscription and one small server row. */
export async function enableWebPush(deviceId: string): Promise<PushSetupResult> {
  const support = pushSupport();
  if (support.state !== "ok") return { ok: false, message: support.message };
  const keyResponse = await fetch("/api/push/vapid");
  const keyPayload = keyResponse.ok ? (await keyResponse.json() as { publicKey?: string | null; configured?: boolean }) : {};
  if (!keyPayload.publicKey || keyPayload.configured === false) {
    return { ok: false, message: "کلید اعلان روی سرور تنظیم نشده است. صدا و پیام داخل پنل کار می‌کند." };
  }
  const permission = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
  if (permission !== "granted") return { ok: false, message: "اجازهٔ اعلان داده نشد. از تنظیمات مرورگر اجازه بده." };
  try {
    // The main worker imports push-sw.js, so push never replaces the app-shell worker.
    const registration = await navigator.serviceWorker.register("/sw.js");
    const existing = await registration.pushManager.getSubscription();
    const subscription = existing ?? await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: base64UrlToBytes(keyPayload.publicKey).buffer as ArrayBuffer,
    });
    const { authenticatedFetch } = await import("./api");
    const saved = await authenticatedFetch("/api/push/subscribe", {
      method: "POST",
      body: JSON.stringify({ deviceId, subscription: subscription.toJSON() }),
    });
    if (!saved.ok) return { ok: false, message: "اشتراک اعلان ذخیره نشد. دوباره تلاش کن." };
    setPushEnabled(true);
    return { ok: true, message: "اعلان پس‌زمینه روشن شد." };
  } catch {
    return { ok: false, message: "ساخت اشتراک اعلان انجام نشد. مرورگر یا شبکه اجازه نداد." };
  }
}

export async function disableWebPush(): Promise<void> {
  setPushEnabled(false);
  try {
    const registration = await navigator.serviceWorker.getRegistration("/");
    const subscription = await registration?.pushManager.getSubscription();
    await subscription?.unsubscribe();
  } catch { /* nothing to remove */ }
}

/** A small system notification while the panel is open in another tab. */
export function showLocalNotice(title: string, body: string): void {
  try {
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
    new Notification(title, { body, icon: "/skteam-ring.png", tag: "sk-job" });
  } catch { /* unsupported */ }
}

/** The device id used for push is stable per browser. */
export function pushDeviceId(): string {
  let id = localStorage.getItem("sk.device.id");
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem("sk.device.id", id);
  }
  return id;
}
