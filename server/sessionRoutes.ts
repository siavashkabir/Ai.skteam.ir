import type { Hono } from "hono";
import type { AppEnv } from "./env";
import { isUuid, readBody, requireMember } from "./lib/api";
import { createServiceRoleClient } from "./supabase";

/**
 * Panel sessions: which device is signed in, when it was last active, and one button to close it.
 *
 * The session id lives in the browser (localStorage) and travels in `x-sk-session`. `requireMember`
 * rejects a revoked id, so "بستن نشست" really stops that device. A new session revokes the ones that
 * have been idle for more than 30 days.
 */

export const IDLE_REVOKE_DAYS = 30;
export const MAX_SESSIONS = 10;

/** A short, safe label from a user agent. Pure and testable. */
export function describeClient(userAgent: string): { device: string; browser: string } {
  const ua = userAgent.toLowerCase();
  const device = /iphone/.test(ua) ? "آیفون" : /ipad/.test(ua) ? "آیپد" : /android/.test(ua) ? "اندروید" : /windows/.test(ua) ? "ویندوز" : /macintosh|mac os/.test(ua) ? "مک" : /linux/.test(ua) ? "لینوکس" : "دستگاه ناشناس";
  const browser = /edg\//.test(ua) ? "Edge" : /chrome\//.test(ua) ? "کروم" : /firefox\//.test(ua) ? "فایرفاکس" : /safari\//.test(ua) ? "سافاری" : "مرورگر ناشناس";
  return { device, browser };
}

export function registerSessionRoutes(app: Hono<AppEnv>): void {
  // One row per browser session. Called on panel open, and again as a quiet heartbeat.
  app.post("/api/sessions", async c => {
    const session = await requireMember(c);
    const body = await readBody(c);
    const id = isUuid(body.id) ? body.id : crypto.randomUUID();
    const { device, browser } = describeClient(c.req.header("user-agent") ?? "");
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const now = new Date().toISOString();
    const cutoff = new Date(Date.now() - IDLE_REVOKE_DAYS * 24 * 3600 * 1000).toISOString();
    // Old idle sessions of this member are closed by the new one.
    await svc.from("member_sessions").update({ revoked_at: now }).eq("owner_id", session.user.id).is("revoked_at", null).lt("last_seen_at", cutoff);
    const { error } = await svc.from("member_sessions").upsert({
      id, owner_id: session.user.id, device, browser,
      label: `${device} · ${browser}`,
      last_seen_at: now,
    }, { onConflict: "id" });
    if (error) return c.json({ error: "SESSION_SAVE_FAILED" }, 502);
    // A member never keeps more than MAX_SESSIONS open rows: the oldest are closed.
    const { data: rows } = await svc.from("member_sessions").select("id,last_seen_at").eq("owner_id", session.user.id).is("revoked_at", null).order("last_seen_at", { ascending: false }).limit(50);
    const extra = (rows ?? []).slice(MAX_SESSIONS).map(row => String((row as { id: string }).id));
    if (extra.length > 0) await svc.from("member_sessions").update({ revoked_at: now }).in("id", extra);
    return c.json({ session: { id, device, browser } });
  });

  // The member's own daily caps, so Settings can say "سقف امروزت پر شد" before a chat fails.
  app.get("/api/me/limits", async c => {
    const session = await requireMember(c);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const { data, error } = await svc
      .from("user_quotas")
      .select("daily_message_limit,daily_token_limit,tokens_used_today,usage_day")
      .eq("owner_id", session.user.id)
      .maybeSingle();
    // An old database has no message cap; the token numbers still work.
    const row = (data ?? {}) as { daily_message_limit?: number | null; daily_token_limit?: number | null; tokens_used_today?: number | null };
    const today = new Date().toISOString().slice(0, 10);
    const tokensToday = error ? 0 : Number(row.tokens_used_today ?? 0);
    const { dailyMessagesUsed } = await import("./chat");
    const usage = await dailyMessagesUsed(svc, session.user.id).catch(() => ({ limit: null, used: 0 }));
    return c.json({
      dailyMessageLimit: usage.limit,
      dailyTokenLimit: error ? null : (Number(row.daily_token_limit ?? 0) || null),
      messagesUsedToday: usage.used,
      tokensUsedToday: tokensToday,
      day: today,
    });
  });

  app.get("/api/sessions", async c => {
    const session = await requireMember(c);
    const { data, error } = await session.client
      .from("member_sessions")
      .select("id,device,browser,created_at,last_seen_at,revoked_at")
      .eq("owner_id", session.user.id)
      .order("last_seen_at", { ascending: false })
      .limit(30);
    if (error) return c.json({ error: "SESSIONS_READ_FAILED" }, 502);
    const current = c.req.header("x-sk-session") ?? "";
    return c.json({ sessions: (data ?? []).map(row => ({ ...row, current: String(row.id) === current })), idleDays: IDLE_REVOKE_DAYS });
  });

  app.post("/api/sessions/:id/revoke", async c => {
    const session = await requireMember(c);
    const id = c.req.param("id");
    if (!isUuid(id)) return c.json({ error: "INVALID_SESSION" }, 400);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const { data, error } = await svc
      .from("member_sessions")
      .update({ revoked_at: new Date().toISOString() })
      .eq("id", id)
      .eq("owner_id", session.user.id)
      .is("revoked_at", null)
      .select("id")
      .maybeSingle();
    if (error) return c.json({ error: "SESSION_REVOKE_FAILED" }, 502);
    if (!data) return c.json({ error: "SESSION_NOT_FOUND" }, 404);
    return c.json({ revoked: true });
  });
}
