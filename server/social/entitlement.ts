import type { SupabaseClient } from "@supabase/supabase-js";

export const SUBSCRIPTION_REQUIRED_MESSAGE = "این بخش برای پلن‌های اشتراکی است";
export const TOKEN_LIMIT_REACHED_MESSAGE = "اعتبار توکن پلن اشتراکی تمام شده است.";
export const PLAN_EXPIRED_MESSAGE = "پلن اشتراکی منقضی شده است.";

export type EntitlementReason = "active" | "SUBSCRIPTION_REQUIRED" | "EXPIRED" | "TOKEN_LIMIT_REACHED";

export type SocialEntitlement = {
  allowed: boolean;
  subscribed: boolean;
  reason: EntitlementReason;
  message: string | null;
  planCode: string | null;
  status: string | null;
  tokenLimit: number;
  tokensUsed: number;
  remaining: number;
  expiresAt: string | null;
};

type Row = {
  plan_code?: unknown; status?: unknown; token_limit?: unknown; tokens_used?: unknown; expires_at?: unknown;
};

const number = (value: unknown) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
};

/** Pure verdict so tests can cover every plan state without a database. */
export function entitlementState(row: Row | null | undefined, now = Date.now()): SocialEntitlement {
  if (!row) {
    return { allowed: false, subscribed: false, reason: "SUBSCRIPTION_REQUIRED", message: SUBSCRIPTION_REQUIRED_MESSAGE, planCode: null, status: null, tokenLimit: 0, tokensUsed: 0, remaining: 0, expiresAt: null };
  }
  const planCode = typeof row.plan_code === "string" ? row.plan_code : null;
  const status = typeof row.status === "string" ? row.status : null;
  const tokenLimit = number(row.token_limit);
  const tokensUsed = Math.max(0, Math.floor(Number(row.tokens_used) || 0));
  const expiresAt = typeof row.expires_at === "string" ? row.expires_at : null;
  const expires = expiresAt ? new Date(expiresAt).getTime() : null;
  // "Active subscription with tokens": status active, a positive token allowance and not expired.
  const subscribed = status === "active" && tokenLimit > 0 && (expires === null || expires > now);
  if (!subscribed) {
    const expired = status === "expired" || (expires !== null && expires <= now);
    return {
      allowed: false, subscribed: false, reason: expired ? "EXPIRED" : "SUBSCRIPTION_REQUIRED",
      message: expired ? PLAN_EXPIRED_MESSAGE : SUBSCRIPTION_REQUIRED_MESSAGE,
      planCode, status, tokenLimit, tokensUsed, remaining: Math.max(tokenLimit - tokensUsed, 0), expiresAt,
    };
  }
  const remaining = Math.max(tokenLimit - tokensUsed, 0);
  if (remaining <= 0) {
    return { allowed: false, subscribed: true, reason: "TOKEN_LIMIT_REACHED", message: TOKEN_LIMIT_REACHED_MESSAGE, planCode, status, tokenLimit, tokensUsed, remaining: 0, expiresAt };
  }
  return { allowed: true, subscribed: true, reason: "active", message: null, planCode, status, tokenLimit, tokensUsed, remaining, expiresAt };
}

/** Reads the active plan. A missing table or read error is treated as "no active plan", never as free access. */
export async function loadSocialEntitlement(svc: SupabaseClient, ownerId: string, now = Date.now()): Promise<SocialEntitlement> {
  const { data, error } = await svc.from("instagram_entitlements")
    .select("plan_code,status,token_limit,tokens_used,expires_at")
    .eq("owner_id", ownerId)
    .maybeSingle();
  if (error) return entitlementState(null, now);
  return entitlementState(data as Row | null, now);
}

/** Atomically deducts tokens from the plan. Returns false when the plan cannot cover the cost. */
export async function consumeSocialTokens(svc: SupabaseClient, ownerId: string, tokens: number): Promise<{ allowed: boolean; reason?: string; tokensUsed?: number; tokenLimit?: number; remaining?: number }> {
  const cost = Math.max(0, Math.floor(Number(tokens) || 0));
  if (cost === 0) return { allowed: true };
  try {
    const { data, error } = await svc.rpc("consume_instagram_tokens", { p_owner: ownerId, p_tokens: cost });
    if (error) return { allowed: false, reason: "TOKEN_SETTLEMENT_FAILED" };
    const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null;
    return {
      allowed: row?.allowed === true,
      reason: typeof row?.reason === "string" ? row.reason : undefined,
      tokensUsed: Number(row?.tokens_used ?? 0),
      tokenLimit: Number(row?.token_limit ?? 0),
      remaining: Number(row?.remaining ?? 0),
    };
  } catch {
    return { allowed: false, reason: "TOKEN_SETTLEMENT_FAILED" };
  }
}
