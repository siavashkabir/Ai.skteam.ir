import type { Context } from "hono";
import type { SupabaseClient } from "@supabase/supabase-js";
import { clientIp } from "./lib/api";

/**
 * Guest access without an account.
 *
 * The panel opens for everyone. A guest gets a small fixed number of real answers (chat, coding
 * and image generation) tracked per device and lightly capped per IP. When the free credit ends,
 * the API answers GUEST_CREDIT_EXHAUSTED and the page guides the guest to a free account.
 *
 * The counter lives in audit_logs (action guest.credit), so it needs no migration and works on the
 * live database at once.
 */

export const GUEST_HEADER = "x-sk-guest";
export const GUEST_CREDIT_ACTION = "guest.credit";
/** Free real answers for one guest device, in total. */
export const GUEST_FREE_CREDITS = 3;
/** Extra light daily cap per IP so one visitor cannot rotate device ids for ever. */
export const GUEST_IP_DAILY_LIMIT = 9;

export const GUEST_EXHAUSTED_MESSAGE = "اعتبار رایگان مهمان تمام شد. برای ادامه یک حساب رایگان بساز و وارد شو.";

export type GuestIdentity = { deviceId: string; ip: string };

/** Reads the guest device id from the request header, with the IP as a safe fallback. */
export function guestIdentity(c: Context): GuestIdentity {
  const ip = clientIp(c);
  const raw = (c.req.header(GUEST_HEADER) ?? "").trim();
  const clean = raw.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 80);
  return { deviceId: clean.length >= 8 ? clean : `ip-${ip.replace(/[^a-zA-Z0-9:._-]/g, "")}`, ip };
}

export function remainingGuestCredits(used: number, total = GUEST_FREE_CREDITS): number {
  return Math.max(0, total - Math.max(0, Math.floor(used)));
}

/** True only when there is still free guest credit. Pure, so it is easy to test. */
export function guestCreditAllowed(input: { deviceUsed: number; ipUsed: number; total?: number; ipLimit?: number }): boolean {
  const total = input.total ?? GUEST_FREE_CREDITS;
  const ipLimit = input.ipLimit ?? GUEST_IP_DAILY_LIMIT;
  return input.deviceUsed < total && input.ipUsed < ipLimit;
}

type UsageRow = { metadata?: { guest?: unknown; ip?: unknown } | null; created_at?: string | null };

export async function readGuestUsage(
  svc: SupabaseClient,
  input: { deviceId: string; ip: string; now?: number },
): Promise<{ deviceUsed: number; ipUsed: number }> {
  const dayAgo = new Date((input.now ?? Date.now()) - 24 * 60 * 60 * 1000).toISOString();
  try {
    const { data, error } = await svc
      .from("audit_logs")
      .select("metadata,created_at")
      .eq("action", GUEST_CREDIT_ACTION)
      .order("created_at", { ascending: false })
      .limit(500);
    if (error || !Array.isArray(data)) return { deviceUsed: 0, ipUsed: 0 };
    let deviceUsed = 0;
    let ipUsed = 0;
    for (const raw of data as UsageRow[]) {
      const meta = raw.metadata ?? {};
      if (meta.guest === input.deviceId) deviceUsed += 1;
      if (meta.ip === input.ip && typeof raw.created_at === "string" && raw.created_at >= dayAgo) ipUsed += 1;
    }
    return { deviceUsed, ipUsed };
  } catch {
    return { deviceUsed: 0, ipUsed: 0 };
  }
}

export async function guestStatus(
  svc: SupabaseClient,
  identity: GuestIdentity,
): Promise<{ limit: number; used: number; remaining: number }> {
  const usage = await readGuestUsage(svc, identity);
  const used = Math.max(usage.deviceUsed, 0);
  return { limit: GUEST_FREE_CREDITS, used, remaining: remainingGuestCredits(used) };
}

export type GuestConsumeResult =
  | { allowed: true; remaining: number }
  | { allowed: false; error: "GUEST_CREDIT_EXHAUSTED" | "GUEST_IP_LIMIT"; detailFa: string };

/** Checks the free guest credit and counts one use when it is allowed. */
export async function consumeGuestCredit(
  svc: SupabaseClient,
  input: { deviceId: string; ip: string; kind: string; now?: number },
): Promise<GuestConsumeResult> {
  const now = input.now ?? Date.now();
  const usage = await readGuestUsage(svc, { deviceId: input.deviceId, ip: input.ip, now });
  if (usage.deviceUsed >= GUEST_FREE_CREDITS) {
    return { allowed: false, error: "GUEST_CREDIT_EXHAUSTED", detailFa: GUEST_EXHAUSTED_MESSAGE };
  }
  if (usage.ipUsed >= GUEST_IP_DAILY_LIMIT) {
    return { allowed: false, error: "GUEST_IP_LIMIT", detailFa: "از این اینترنت امروز به اندازهٔ کافی استفادهٔ مهمان شده است. فردا دوباره امتحان کن یا حساب رایگان بساز." };
  }
  try {
    await svc.from("audit_logs").insert({
      actor_id: null,
      action: GUEST_CREDIT_ACTION,
      metadata: { guest: input.deviceId, ip: input.ip, kind: input.kind.slice(0, 40) },
    });
  } catch { /* counting is best effort: a log hiccup must not break a real answer */ }
  return { allowed: true, remaining: remainingGuestCredits(usage.deviceUsed + 1) };
}
