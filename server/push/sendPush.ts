import type { SupabaseClient } from "@supabase/supabase-js";
import { env } from "../env";
import { encryptPush, type PushSubscriptionInput } from "./webPush";

/** The stored token is the base64url of the subscription JSON. */
export function decodeSubscription(token: string): PushSubscriptionInput | null {
  try {
    const clean = token.replace(/-/g, "+").replace(/_/g, "/");
    const parsed = JSON.parse(atob(clean + "=".repeat((4 - (clean.length % 4)) % 4))) as Partial<PushSubscriptionInput>;
    if (typeof parsed.endpoint !== "string" || typeof parsed.p256dh !== "string" || typeof parsed.auth !== "string") return null;
    return { endpoint: parsed.endpoint, p256dh: parsed.p256dh, auth: parsed.auth };
  } catch { return null; }
}

export function pushConfigured(): boolean {
  return Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY);
}

/**
 * Best effort: one bad device never stops the others. A gone subscription (404/410) is disabled.
 * Returns how many devices accepted the message.
 */
export async function sendPushToOwner(svc: SupabaseClient, ownerId: string, payload: unknown): Promise<number> {
  if (!pushConfigured()) return 0;
  const { data: devices } = await svc
    .from("push_devices")
    .select("device_id,token,platform,enabled")
    .eq("owner_id", ownerId)
    .eq("enabled", true)
    .limit(20);
  let sent = 0;
  for (const device of devices ?? []) {
    const subscription = decodeSubscription(String((device as { token?: string }).token ?? ""));
    if (!subscription) continue;
    try {
      const encrypted = await encryptPush({
        subscription,
        payload,
        vapid: { publicKey: env.VAPID_PUBLIC_KEY!, privateKey: env.VAPID_PRIVATE_KEY!, subject: env.VAPID_SUBJECT || "mailto:owner@skteam.ir" },
      });
      const response = await fetch(subscription.endpoint, { method: "POST", headers: encrypted.headers as unknown as Record<string, string>, body: encrypted.body });
      if (response.ok) sent += 1;
      else if (response.status === 404 || response.status === 410) {
        await svc.from("push_devices").update({ enabled: false }).eq("owner_id", ownerId).eq("device_id", String((device as { device_id: string }).device_id));
      }
    } catch { /* a broken device never stops the job */ }
  }
  return sent;
}
