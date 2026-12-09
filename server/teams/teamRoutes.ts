import type { Hono } from "hono";
import type { AppEnv } from "../env";
import { ApiError, isUuid, readBody, requireUser } from "../lib/api";
import { createServiceRoleClient } from "../supabase";

function text(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const result = value.trim();
  return result ? result.slice(0, max) : null;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06ff]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export function registerTeamRoutes(app: Hono<AppEnv>): void {
  app.get("/api/teams", async (c) => {
    const auth = await requireUser(c);
    const { data, error } = await auth.client
      .from("teams")
      .select("id,owner_id,name,slug,status,monthly_credit_limit,created_at,updated_at")
      .order("updated_at", { ascending: false })
      .limit(100);

    if (error) throw new ApiError(502, "TEAMS_READ_FAILED");
    return c.json({ teams: data ?? [] });
  });

  app.post("/api/teams", async (c) => {
    const auth = await requireUser(c);
    const body = await readBody(c);
    const name = text(body.name, 120);
    if (!name) throw new ApiError(400, "TEAM_NAME_REQUIRED");

    const slug = slugify(text(body.slug, 80) ?? name) || `team-${crypto.randomUUID().slice(0, 8)}`;
    const limit = Number(body.monthlyCreditLimit);

    const service = createServiceRoleClient();
    const { data: team, error } = await service
      .from("teams")
      .insert({
        owner_id: auth.user.id,
        name,
        slug,
        monthly_credit_limit: Number.isFinite(limit) ? Math.max(0, limit) : null,
      })
      .select("*")
      .single();

    if (error || !team) throw new ApiError(409, "TEAM_CREATE_FAILED");

    await service.from("team_members").insert({
      team_id: team.id,
      user_id: auth.user.id,
      role: "owner",
      status: "active",
      joined_at: new Date().toISOString(),
    });

    return c.json({ team }, 201);
  });

  app.get("/api/teams/:id/members", async (c) => {
    const auth = await requireUser(c);
    const teamId = c.req.param("id");
    if (!isUuid(teamId)) throw new ApiError(400, "INVALID_TEAM");

    const { data: team } = await auth.client
      .from("teams")
      .select("id")
      .eq("id", teamId)
      .maybeSingle();

    if (!team) throw new ApiError(404, "TEAM_NOT_FOUND");

    const { data, error } = await auth.client
      .from("team_members")
      .select("id,team_id,user_id,role,status,daily_credit_limit,joined_at,created_at")
      .eq("team_id", teamId)
      .order("created_at", { ascending: true });

    if (error) throw new ApiError(502, "TEAM_MEMBERS_READ_FAILED");
    return c.json({ members: data ?? [] });
  });

  app.post("/api/teams/:id/invitations", async (c) => {
    const auth = await requireUser(c);
    const teamId = c.req.param("id");
    if (!isUuid(teamId)) throw new ApiError(400, "INVALID_TEAM");

    const body = await readBody(c);
    const email = text(body.email, 320)?.toLowerCase();
    const requestedRole = typeof body.role === "string" ? body.role : "member";
    const role = ["admin", "member", "viewer"].includes(requestedRole) ? requestedRole : "member";

    if (!email || !email.includes("@")) throw new ApiError(400, "INVALID_EMAIL");

    const service = createServiceRoleClient();
    const { data: team } = await service
      .from("teams")
      .select("id,owner_id")
      .eq("id", teamId)
      .eq("owner_id", auth.user.id)
      .maybeSingle();

    if (!team) throw new ApiError(403, "TEAM_OWNER_REQUIRED");

    const rawToken = crypto.randomUUID().replaceAll("-", "") + crypto.randomUUID().replaceAll("-", "");

    const { data, error } = await service
      .from("team_invitations")
      .insert({
        team_id: teamId,
        invited_by: auth.user.id,
        email,
        role,
        token_hash: await sha256Hex(rawToken),
        expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      })
      .select("id,team_id,email,role,status,expires_at")
      .single();

    if (error || !data) throw new ApiError(409, "INVITATION_CREATE_FAILED");

    // The raw token is returned once. Production must send it over a secure email channel.
    return c.json({ invitation: data, token: rawToken, deliveryConfigured: false }, 201);
  });

  app.post("/api/team-invitations/accept", async (c) => {
    const auth = await requireUser(c);
    const body = await readBody(c);
    const rawToken = text(body.token, 200);
    if (!rawToken) throw new ApiError(400, "INVITATION_TOKEN_REQUIRED");

    const service = createServiceRoleClient();
    const { data: invitation } = await service
      .from("team_invitations")
      .select("*")
      .eq("token_hash", await sha256Hex(rawToken))
      .eq("status", "pending")
      .gt("expires_at", new Date().toISOString())
      .maybeSingle();

    if (!invitation) throw new ApiError(404, "INVITATION_NOT_FOUND");

    if (auth.user.email && auth.user.email.toLowerCase() !== invitation.email.toLowerCase()) {
      throw new ApiError(403, "INVITATION_EMAIL_MISMATCH");
    }

    await service.from("team_members").upsert(
      {
        team_id: invitation.team_id,
        user_id: auth.user.id,
        role: invitation.role,
        status: "active",
        joined_at: new Date().toISOString(),
      },
      { onConflict: "team_id,user_id" },
    );

    await service.from("team_invitations").update({ status: "accepted" }).eq("id", invitation.id);

    return c.json({ accepted: true });
  });
}
