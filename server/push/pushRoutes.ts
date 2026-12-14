import type { Hono } from "hono";
import type { AppEnv } from "../env";
import { readBody, requireMember } from "../lib/api";
import { env } from "../env";
import { pushConfigured } from "./sendPush";

const DEVICE_ID = /^[A-Za-z0-9._-]{8,128}$/;
const PLATFORMS = new Set(["android", "ios", "web"]);

export type PushRegistration = { token: string; deviceId: string; platform: string };

/** Push tokens are long opaque strings; reject anything else and never log them. */
export function parsePushRegistration(body: Record<string, unknown>): PushRegistration | null {
  if (typeof body.token !== "string") return null;
  const token = body.token.trim();
  if (token.length < 20 || token.length > 4096) return null;
  if (!/^[A-Za-z0-9_:.\-]+$/.test(token)) return null;
  if (typeof body.deviceId !== "string" || !DEVICE_ID.test(body.deviceId)) return null;
  const platform = typeof body.platform === "string" ? body.platform : "";
  if (!PLATFORMS.has(platform)) return null;
  return { token, deviceId: body.deviceId, platform };
}

/** The browser needs this public key to subscribe. It is safe to show; the private key is a secret. */
export function registerPushRoutes(app: Hono<AppEnv>): void {
  app.get("/api/push/vapid", c => c.json({ publicKey: env.VAPID_PUBLIC_KEY ?? null, configured: pushConfigured() }));

  // A browser subscription, stored as one base64url token (endpoint plus its two keys).
  app.post("/api/push/subscribe", async (c) => {
    const auth = await requireMember(c);
    const body = await readBody(c);
    const subscription = body.subscription as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | undefined;
    const endpoint = typeof subscription?.endpoint === "string" ? subscription.endpoint : "";
    const p256dh = typeof subscription?.keys?.p256dh === "string" ? subscription.keys.p256dh : "";
    const authKey = typeof subscription?.keys?.auth === "string" ? subscription.keys.auth : "";
    const deviceId = typeof body.deviceId === "string" && DEVICE_ID.test(body.deviceId) ? body.deviceId : "";
    if (!/^https:\/\//.test(endpoint) || endpoint.length > 500 || !p256dh || !authKey || !deviceId) {
      return c.json({ error: "INVALID_PUSH_SUBSCRIPTION" }, 400);
    }
    const token = btoa(JSON.stringify({ endpoint, p256dh, auth: authKey })).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    if (token.length > 4096) return c.json({ error: "PUSH_SUBSCRIPTION_TOO_LARGE" }, 413);
    const { error } = await auth.client.from("push_devices").upsert({
      owner_id: auth.user.id, token, device_id: deviceId, platform: "web", enabled: true, updated_at: new Date().toISOString(),
    }, { onConflict: "owner_id,device_id" });
    if (error) return c.json({ error: "PUSH_SUBSCRIBE_FAILED" }, 502);
    return c.json({ subscribed: true, configured: pushConfigured() });
  });

  app.post("/api/push/register", async (c) => {
    const auth = await requireMember(c);
    const parsed = parsePushRegistration(await readBody(c));
    if (!parsed) return c.json({ error: "INVALID_PUSH_REGISTRATION" }, 400);
    const { error } = await auth.client.from("push_devices").upsert(
      {
        owner_id: auth.user.id,
        token: parsed.token,
        device_id: parsed.deviceId,
        platform: parsed.platform,
        enabled: true,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "owner_id,device_id" },
    );
    if (error) return c.json({ error: "PUSH_REGISTER_FAILED" }, 502);
    return c.json({ registered: true });
  });

  app.delete("/api/push/register", async (c) => {
    const auth = await requireMember(c);
    const parsed = parsePushRegistration(await readBody(c));
    if (!parsed) return c.json({ error: "INVALID_PUSH_REGISTRATION" }, 400);
    const { error } = await auth.client
      .from("push_devices")
      .delete()
      .eq("owner_id", auth.user.id)
      .eq("device_id", parsed.deviceId);
    if (error) return c.json({ error: "PUSH_UNREGISTER_FAILED" }, 502);
    return c.body(null, 204);
  });

  // A member can see and switch off their own devices. Sending pushes is a later package.
  app.get("/api/push/devices", async (c) => {
    const auth = await requireMember(c);
    const { data, error } = await auth.client
      .from("push_devices")
      .select("device_id,platform,enabled,updated_at")
      .eq("owner_id", auth.user.id)
      .order("updated_at", { ascending: false })
      .limit(50);
    if (error) return c.json({ error: "PUSH_READ_FAILED" }, 502);
    return c.json({ devices: data ?? [] });
  });
}
