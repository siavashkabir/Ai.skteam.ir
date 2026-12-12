import type { Hono } from "hono";
import type { AppEnv } from "./env";
import { readBody, requireMember } from "./lib/api";
import { createServiceRoleClient } from "./supabase";
import { claimInvite, ensureInviteCode, inviteStats, INVITE_REWARD_CREDITS } from "./lib/invite";

/** Invite links, the code of the signed-in member and their real numbers. */
export function registerInviteRoutes(app: Hono<AppEnv>): void {
  app.get("/api/invite", async c => {
    const session = await requireMember(c);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const code = await ensureInviteCode(svc, session.user.id);
    if (!code) return c.json({ error: "INVITE_CODE_FAILED" }, 502);
    const stats = await inviteStats(svc, session.user.id);
    return c.json({
      code,
      link: `https://ai.skteam.ir/invite?ref=${encodeURIComponent(code)}`,
      rewardCredits: INVITE_REWARD_CREDITS,
      rewardRule: "پاداش بعد از اولین پاسخ واقعی به عضو دعوت‌شده پرداخت می‌شود.",
      ...stats,
    });
  });

  app.post("/api/invite/claim", async c => {
    const session = await requireMember(c);
    const body = await readBody(c);
    const code = typeof body?.code === "string" ? body.code : "";
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const result = await claimInvite(svc, session.user.id, code);
    if (!result.ok) return c.json({ error: result.error }, result.error === "INVITE_NOT_FOUND" ? 404 : 409);
    return c.json({ ok: true, rewardCredits: INVITE_REWARD_CREDITS, note: "پاداش بعد از اولین استفاده واقعی پرداخت می‌شود." });
  });

  // A code can be checked before sign-up, so the form can say "این کد معتبر است".
  app.get("/api/invite/lookup", async c => {
    const code = String(c.req.query("code") ?? "").trim().toUpperCase();
    if (!code) return c.json({ valid: false }, 400);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const { data } = await svc.from("invite_codes").select("code").eq("code", code).maybeSingle();
    return c.json({ valid: Boolean(data), rewardCredits: INVITE_REWARD_CREDITS });
  });
}
