import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Gives a member the free joining credits exactly once.
 *
 * The database trigger `private.handle_new_user` already inserts this row for accounts created
 * after the trigger exists. Accounts created before that (or when `free_grant_credits` was still
 * 0) have no grant, so the first API call of the member tops it up. The fixed idempotency key
 * makes the call safe to repeat and safe to run next to the trigger.
 */
export async function grantFreeCredits(svc: SupabaseClient, userId: string): Promise<{ granted: number; balance: number }> {
  const { data: settings } = await svc.from("billing_settings").select("free_grant_credits").eq("id", true).maybeSingle();
  const amount = Math.max(0, Math.trunc(Number(settings?.free_grant_credits ?? 0)));
  const grantKey = `free-grant:${userId}`;

  if (amount > 0) {
    const { data: existing } = await svc.from("credits_ledger").select("id").eq("idempotency_key", grantKey).maybeSingle();
    if (!existing) {
      await svc.from("credits_ledger").insert({
        owner_id: userId,
        kind: "free_grant",
        amount,
        idempotency_key: grantKey,
        note: "اعتبار اولیهٔ عضویت",
      });
    }
  }

  const { data: balance } = await svc.rpc("credit_balance", { p_owner: userId });
  return { granted: amount, balance: Number(balance ?? 0) };
}
