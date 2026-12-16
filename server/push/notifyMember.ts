import type { SupabaseClient } from "@supabase/supabase-js";
import { sendPushToOwner } from "./sendPush";

export type MemberNotice = {
  recipientId: string;
  senderId?: string | null;
  senderKind?: "admin" | "system";
  title: string;
  body: string;
  /** Page that opens when the member taps the notification. */
  url?: string;
  tag?: string;
};

/**
 * One member notice: an inbox row for the in-panel bell and a Web Push for devices that
 * allowed it. Push is best effort; a member without permission still gets the inbox row.
 */
export async function notifyMember(
  svc: SupabaseClient,
  notice: MemberNotice,
): Promise<{ inboxMessageId: string | null; pushSent: number }> {
  const { data, error } = await svc
    .from("inbox_messages")
    .insert({
      recipient_id: notice.recipientId,
      sender_id: notice.senderId ?? null,
      sender_kind: notice.senderKind ?? "admin",
      title: notice.title.trim().slice(0, 160),
      body: notice.body.trim().slice(0, 8_000),
    })
    .select("id")
    .limit(1)
    .single();
  const inboxMessageId = !error && data?.id ? String(data.id) : null;
  // The push service reads the member's own enabled devices; a refused permission means none.
  let pushSent = 0;
  try {
    pushSent = await sendPushToOwner(svc, notice.recipientId, {
      title: notice.title.trim().slice(0, 160),
      body: notice.body.trim().slice(0, 300),
      url: notice.url ?? "/inbox",
      tag: notice.tag ?? `inbox-${inboxMessageId ?? Date.now()}`,
    });
  } catch { /* push never blocks the inbox message */ }
  return { inboxMessageId, pushSent };
}
