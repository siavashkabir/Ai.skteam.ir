import type { Hono } from "hono";
import type { AppEnv } from "../env";
import { readBody, requireMember } from "../lib/api";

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

export function registerPushRoutes(app: Hono<AppEnv>): void {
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
