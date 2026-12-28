import type { Context } from "hono";
import { env } from "../env";
import { authenticateSupabaseRequest } from "../supabase";
import { sharedLimiter, type RateRule } from "./rateLimit";
import { shouldPromoteOwner } from "./roles";

/** Thrown anywhere in a handler; `app.onError` turns it into `{ error: CODE }` with the status. */
export class ApiError extends Error {
  constructor(public status: number, public code: string, public headers: Record<string, string> = {}, public extra: Record<string, unknown> = {}) {
    super(code);
  }
}

const MAX_BODY_BYTES = 1_000_000;

export type Session = NonNullable<Awaited<ReturnType<typeof authenticateSupabaseRequest>>>;

/** Alias for any signed-in member; used by the agent and integration routes. */
export const requireUser = requireMember;

/** Cloudflare sets this header itself; a client cannot forge it when traffic goes through Cloudflare. */
export function clientIp(c: Context): string {
  const cf = c.req.header("cf-connecting-ip");
  if (cf) return cf;
  // On the Node backup (Render) Cloudflare's header is absent; Render sets X-Forwarded-For.
  const forwarded = c.req.header("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || "local";
}

/** Counts one attempt; throws 429 with `Retry-After` when the caller is over the limit. */
export function allow(c: Context, key: string, rule: RateRule): void {
  const result = sharedLimiter.hit(key, rule);
  if (!result.ok) throw new ApiError(429, "RATE_LIMITED", { "Retry-After": String(result.retryAfterSec) }, { retryAfterSec: result.retryAfterSec });
}

/** Signed-in and not suspended. Throws 401/403 otherwise. */
export async function requireMember(c: Context): Promise<Session> {
  allow(c, `ip:${clientIp(c)}`, { limit: 600, windowMs: 60_000 });
  const session = await authenticateSupabaseRequest(c.req.header("authorization")).catch(() => null);
  if (!session) throw new ApiError(401, "UNAUTHORIZED");
  const { data: profile } = await session.client.from("profiles").select("suspended_at").eq("id", session.user.id).maybeSingle();
  if (!profile) throw new ApiError(403, "PROFILE_NOT_FOUND");
  if (profile.suspended_at) throw new ApiError(403, "ACCOUNT_SUSPENDED");
  // A session closed from the panel is closed here too: the browser sends its own id.
  const sessionId = c.req.header("x-sk-session") ?? "";
  if (isUuid(sessionId)) {
    const { data: row } = await session.client.from("member_sessions").select("revoked_at").eq("id", sessionId).eq("owner_id", session.user.id).maybeSingle();
    if (row && (row as { revoked_at?: string | null }).revoked_at) throw new ApiError(401, "SESSION_REVOKED");
  }
  return session;
}

/** JSON body, capped at 1 MB. Missing or non-JSON bodies read as `{}`. */
export async function readBody(c: Context): Promise<any> {
  if (Number(c.req.header("content-length") ?? 0) > MAX_BODY_BYTES) throw new ApiError(413, "PAYLOAD_TOO_LARGE");
  if (!(c.req.header("content-type") ?? "").includes("json")) return {};
  const text = await c.req.text();
  if (text.length > MAX_BODY_BYTES) throw new ApiError(413, "PAYLOAD_TOO_LARGE");
  if (!text.trim()) return {};
  try { return JSON.parse(text); } catch { throw new ApiError(400, "INVALID_JSON"); }
}

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

/** Reads `aal` from an already-verified Supabase access token. */
export function tokenAssuranceLevel(authorization?: string | null): string | null {
  const token = authorization?.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  const part = token.split(".")[1];
  if (!part) return null;
  try {
    const normalized = part.replace(/-/g, "+").replace(/_/g, "/");
    const payload = JSON.parse(atob(normalized + "=".repeat((4 - (normalized.length % 4)) % 4))) as { aal?: string };
    return typeof payload.aal === "string" ? payload.aal : null;
  } catch { return null; }
}

/**
 * Signed-in admin, not suspended. Set SK_REQUIRE_ADMIN_MFA=true (after enrolling an authenticator)
 * to require a second factor; the MFA enrollment routes pass `allowWithoutMfa = true`.
 */
export async function requireAdmin(c: Context, allowWithoutMfa = false): Promise<Session> {
  allow(c, `admin-ip:${clientIp(c)}`, { limit: 300, windowMs: 60_000 });
  const auth = await authenticateSupabaseRequest(c.req.header("authorization"));
  if (!auth) throw new ApiError(401, "UNAUTHORIZED");
  const { data: profile } = await auth.client.from("profiles").select("role,suspended_at").eq("id", auth.user.id).maybeSingle();
  if (!["admin", "super_admin"].includes(String(profile?.role)) || profile?.suspended_at) throw new ApiError(403, "FORBIDDEN");
  if (!allowWithoutMfa && env.SK_REQUIRE_ADMIN_MFA === "true" && tokenAssuranceLevel(c.req.header("authorization")) !== "aal2") throw new ApiError(403, "MFA_REQUIRED");
  return auth;
}

/**
 * Signed-in OWNER only (super_admin, or the owner email before the role is repaired). Model
 * providers, keys, routing, prompts and model tests are the owner's, never an admin's.
 */
export async function requireOwner(c: Context, allowWithoutMfa = false): Promise<Session> {
  const auth = await requireAdmin(c, allowWithoutMfa);
  const { data: profile } = await auth.client.from("profiles").select("role").eq("id", auth.user.id).maybeSingle();
  const owner = profile?.role === "super_admin" || shouldPromoteOwner({ role: profile?.role, email: auth.user.email, ownerEmail: env.OWNER_EMAIL });
  if (!owner) throw new ApiError(403, "OWNER_ONLY");
  return auth;
}
