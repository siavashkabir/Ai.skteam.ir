import type { SupabaseClient } from "@supabase/supabase-js";
import type { UsageBreakdownRow, UsageSummaryRow } from "../turso";

/**
 * Real usage numbers from Supabase when Turso is not connected.
 *
 * Requests and tokens come from saved assistant messages (their metadata holds the token count).
 * Credits come from the member's usage rows in credits_ledger. No number is invented: when the
 * reads fail, the caller gets null and the page shows a clear reason instead of zeros.
 */
export async function usageBreakdownFromSupabase(
  svc: SupabaseClient,
  userId: string | null,
  days: number,
  now = Date.now(),
): Promise<UsageBreakdownRow[] | null> {
  try {
    const window = Math.min(Math.max(Math.floor(days), 1), 90) * 86_400_000;
    const sinceIso = new Date(now - window).toISOString();

    let conversationIds: string[] | null = null;
    if (userId) {
      const { data: conversations, error: conversationError } = await svc
        .from("conversations")
        .select("id")
        .eq("owner_id", userId)
        .limit(2000);
      if (conversationError) return null;
      conversationIds = (conversations ?? []).map(row => String((row as { id: string }).id));
      if (conversationIds.length === 0) return [];
    }

    let messageQuery = svc
      .from("messages")
      .select("conversation_id,metadata,created_at")
      .eq("actor", "assistant")
      .gte("created_at", sinceIso)
      .order("created_at", { ascending: false })
      .limit(5000);
    if (conversationIds) messageQuery = messageQuery.in("conversation_id", conversationIds);
    const { data: messages, error: messageError } = await messageQuery;
    if (messageError) return null;

    let ledgerQuery = svc
      .from("credits_ledger")
      .select("amount,created_at")
      .eq("kind", "usage")
      .gte("created_at", sinceIso)
      .limit(5000);
    if (userId) ledgerQuery = ledgerQuery.eq("owner_id", userId);
    const { data: ledger, error: ledgerError } = await ledgerQuery;
    if (ledgerError) return null;
    const creditsByDay = new Map<string, number>();
    for (const row of ledger ?? []) {
      const entry = row as { amount?: number | string | null; created_at?: string | null };
      const day = String(entry.created_at ?? "").slice(0, 10);
      if (!day) continue;
      creditsByDay.set(day, (creditsByDay.get(day) ?? 0) + Math.abs(Number(entry.amount) || 0));
    }

    const byDay = new Map<string, UsageBreakdownRow>();
    for (const row of (messages ?? []) as Array<{ created_at?: string | null; metadata?: { tokens?: unknown } | null }>) {
      const day = String(row.created_at ?? "").slice(0, 10);
      if (!day) continue;
      const existing = byDay.get(day) ?? { day, model: null, category: "chat", requests: 0, tokens: 0, credits: 0, failures: 0 };
      existing.requests += 1;
      const tokens = Number(row.metadata?.tokens);
      existing.tokens += Number.isFinite(tokens) && tokens > 0 ? tokens : 0;
      byDay.set(day, existing);
    }

    // A ledger charge can exist for a day whose messages are older than the message window.
    for (const [day, credits] of creditsByDay) {
      const existing = byDay.get(day) ?? { day, model: null, category: "chat", requests: 0, tokens: 0, credits: 0, failures: 0 };
      existing.credits = credits;
      byDay.set(day, existing);
    }
    for (const row of byDay.values()) row.credits = creditsByDay.get(row.day) ?? row.credits;
    return [...byDay.values()].sort((a, b) => (a.day < b.day ? 1 : -1));
  } catch {
    return null;
  }
}

/** Turso-shaped daily rows from Supabase; model-level detail is unavailable in this fallback. */
export async function usageSummaryFromSupabase(
  svc: SupabaseClient | null,
  days: number,
  now = Date.now(),
): Promise<UsageSummaryRow[] | null> {
  if (!svc) return null;
  const breakdown = await usageBreakdownFromSupabase(svc, null, days, now);
  if (breakdown === null) return null;
  return breakdown.map(row => ({
    day: row.day,
    model: null,
    requests: row.requests,
    tokens: row.tokens,
    credits: row.credits,
    failures: row.failures,
  }));
}
