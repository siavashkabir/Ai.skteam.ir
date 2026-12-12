import type { SupabaseClient } from "@supabase/supabase-js";

/** Both the inviter and the invited member get this many credits after the first real use. */
export const INVITE_REWARD_CREDITS = 50;

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** A short code that is easy to read aloud: no 0/O, no 1/I. */
export function makeInviteCode(length = 8): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let code = "";
  for (const byte of bytes) code += ALPHABET[byte % ALPHABET.length];
  return code;
}

export type InviteCodeRow = { owner_id: string; code: string };

/** Returns the member's code, creating it once. Idempotent: a second call returns the same code. */
export async function ensureInviteCode(svc: SupabaseClient, ownerId: string): Promise<string | null> {
  const { data: existing } = await svc.from("invite_codes").select("code").eq("owner_id", ownerId).maybeSingle();
  if (existing?.code) return String(existing.code);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const code = makeInviteCode();
    const { data, error } = await svc.from("invite_codes").insert({ owner_id: ownerId, code }).select("code").maybeSingle();
    if (!error && data?.code) return String(data.code);
    // 23505: the code or the member row already exists. Re-read, then try a new code.
    const { data: again } = await svc.from("invite_codes").select("code").eq("owner_id", ownerId).maybeSingle();
    if (again?.code) return String(again.code);
  }
  return null;
}

export type ClaimResult = { ok: true } | { ok: false; error: "INVITE_NOT_FOUND" | "INVITE_OWN_CODE" | "INVITE_ALREADY_CLAIMED" | "INVITE_FAILED" };

/** Records that this member joined with someone's code. The reward waits for the first real use. */
export async function claimInvite(svc: SupabaseClient, inviteeId: string, rawCode: string): Promise<ClaimResult> {
  const code = rawCode.trim().toUpperCase().slice(0, 24);
  if (!code) return { ok: false, error: "INVITE_NOT_FOUND" };
  const { data: owner } = await svc.from("invite_codes").select("owner_id,code").eq("code", code).maybeSingle();
  if (!owner?.owner_id) return { ok: false, error: "INVITE_NOT_FOUND" };
  if (owner.owner_id === inviteeId) return { ok: false, error: "INVITE_OWN_CODE" };
  const { data: already } = await svc.from("invites").select("id").eq("invitee_id", inviteeId).maybeSingle();
  if (already) return { ok: false, error: "INVITE_ALREADY_CLAIMED" };
  const { error } = await svc.from("invites").insert({
    inviter_id: owner.owner_id,
    invitee_id: inviteeId,
    code,
    status: "pending",
    reward_credits: INVITE_REWARD_CREDITS,
  });
  if (error) return { ok: false, error: error.code === "23505" ? "INVITE_ALREADY_CLAIMED" : "INVITE_FAILED" };
  return { ok: true };
}

/**
 * Pays both sides once, after the invited member's first real answer.
 * The ledger idempotency keys keep a retry from paying twice. Never throws.
 */
export async function grantInviteReward(svc: SupabaseClient, inviteeId: string): Promise<{ rewarded: boolean }> {
  try {
    const { data: invite } = await svc
      .from("invites")
      .select("id,inviter_id,reward_credits,status")
      .eq("invitee_id", inviteeId)
      .maybeSingle();
    if (!invite || invite.status !== "pending") return { rewarded: false };
    const amount = Math.max(1, Math.min(Number(invite.reward_credits ?? INVITE_REWARD_CREDITS), 10_000));
    const rows = [
      { owner_id: invite.inviter_id, kind: "invite_reward", amount, idempotency_key: `invite:inviter:${invite.id}`, note: "پاداش دعوت دوست" },
      { owner_id: inviteeId, kind: "invite_reward", amount, idempotency_key: `invite:invitee:${invite.id}`, note: "پاداش ورود با کد معرف" },
    ];
    const { error } = await svc.from("credits_ledger").upsert(rows, { onConflict: "idempotency_key", ignoreDuplicates: true });
    if (error) return { rewarded: false };
    await svc.from("invites").update({ status: "rewarded", rewarded_at: new Date().toISOString() }).eq("id", invite.id).eq("status", "pending");
    return { rewarded: true };
  } catch {
    return { rewarded: false };
  }
}

/** Real numbers for the invite page: joined, rewarded and pending. */
export async function inviteStats(svc: SupabaseClient, ownerId: string): Promise<{ joined: number; rewarded: number; pending: number; creditsEarned: number }> {
  const { data } = await svc.from("invites").select("status,reward_credits").eq("inviter_id", ownerId).limit(500);
  const rows = data ?? [];
  const rewarded = rows.filter(row => row.status === "rewarded");
  return {
    joined: rows.length,
    rewarded: rewarded.length,
    pending: rows.filter(row => row.status === "pending").length,
    creditsEarned: rewarded.reduce((sum, row) => sum + Number(row.reward_credits ?? 0), 0),
  };
}
