import type { Hono } from "hono";
import type { AppEnv } from "./env";
import { isUuid, requireMember } from "./lib/api";
import { createServiceRoleClient } from "./supabase";

/**
 * Read-only conversation links.
 *
 * The owner makes one short random link, sees when it was made and how many times it was opened,
 * and can revoke it. The public page needs no sign-in and can only read: there is no write route
 * for a shared conversation.
 */

const ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789";

/** A short random token. No 0/o/1/l, so a person can read it aloud. Pure, so a test can hold it. */
export function makeShareToken(random: (max: number) => number = max => crypto.getRandomValues(new Uint8Array(1))[0] % max, length = 12): string {
  let token = "";
  for (let index = 0; index < length; index += 1) token += ALPHABET[random(ALPHABET.length)];
  return token;
}

/** The public page shape. A revoked link keeps its title but says it is closed. */
export type SharedConversation = {
  title: string;
  createdAt: string;
  revoked: boolean;
  messages: Array<{ id: string; actor: string; body: string; createdAt: string }>;
};

export function publicSharePayload(input: {
  title: string | null;
  createdAt: string;
  revokedAt: string | null;
  messages: Array<{ id: string; actor: string; body: string; created_at: string }>;
}): SharedConversation {
  return {
    title: (input.title ?? "").trim() || "گفتگوی اشتراکی",
    createdAt: input.createdAt,
    revoked: Boolean(input.revokedAt),
    messages: input.revokedAt ? [] : input.messages.map(row => ({ id: String(row.id), actor: String(row.actor), body: String(row.body ?? ""), createdAt: String(row.created_at) })),
  };
}

export function registerShareRoutes(app: Hono<AppEnv>): void {
  // The owner reads the current link of one conversation (or null when there is none).
  app.get("/api/conversations/:id/share", async c => {
    const session = await requireMember(c);
    const id = c.req.param("id");
    if (!isUuid(id)) return c.json({ error: "INVALID_CONVERSATION" }, 400);
    const { data: conversation } = await session.client.from("conversations").select("id").eq("id", id).eq("owner_id", session.user.id).maybeSingle();
    if (!conversation) return c.json({ error: "CONVERSATION_NOT_FOUND" }, 404);
    const { data } = await session.client
      .from("conversation_shares")
      .select("token,created_at,revoked_at,view_count,last_viewed_at")
      .eq("conversation_id", id)
      .eq("owner_id", session.user.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    return c.json({ share: data ?? null });
  });

  // Makes a link, or returns the open one. A revoked link is replaced by a fresh token.
  app.post("/api/conversations/:id/share", async c => {
    const session = await requireMember(c);
    const id = c.req.param("id");
    if (!isUuid(id)) return c.json({ error: "INVALID_CONVERSATION" }, 400);
    const { data: conversation } = await session.client.from("conversations").select("id").eq("id", id).eq("owner_id", session.user.id).maybeSingle();
    if (!conversation) return c.json({ error: "CONVERSATION_NOT_FOUND" }, 404);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const { data: open } = await svc
      .from("conversation_shares")
      .select("token,created_at,revoked_at,view_count,last_viewed_at")
      .eq("conversation_id", id)
      .is("revoked_at", null)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (open) return c.json({ share: open });
    const token = makeShareToken();
    const { data, error } = await svc
      .from("conversation_shares")
      .insert({ conversation_id: id, owner_id: session.user.id, token })
      .select("token,created_at,revoked_at,view_count,last_viewed_at")
      .single();
    if (error || !data) return c.json({ error: "SHARE_CREATE_FAILED" }, 502);
    await svc.from("audit_logs").insert({ actor_id: session.user.id, action: "member.conversation.share", metadata: { conversation_id: id } });
    return c.json({ share: data }, 201);
  });

  app.delete("/api/conversations/:id/share", async c => {
    const session = await requireMember(c);
    const id = c.req.param("id");
    if (!isUuid(id)) return c.json({ error: "INVALID_CONVERSATION" }, 400);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const { data, error } = await svc
      .from("conversation_shares")
      .update({ revoked_at: new Date().toISOString() })
      .eq("conversation_id", id)
      .eq("owner_id", session.user.id)
      .is("revoked_at", null)
      .select("token")
      .maybeSingle();
    if (error) return c.json({ error: "SHARE_REVOKE_FAILED" }, 502);
    if (!data) return c.json({ error: "SHARE_NOT_FOUND" }, 404);
    return c.json({ revoked: true });
  });

  // Public, no sign-in. Read-only. A revoked or unknown token gets a clear answer.
  app.get("/api/public/share/:token", async c => {
    const token = (c.req.param("token") ?? "").trim().slice(0, 40);
    if (!/^[a-z0-9]{6,40}$/.test(token)) return c.json({ error: "SHARE_NOT_FOUND" }, 404);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const { data: share } = await svc
      .from("conversation_shares")
      .select("id,conversation_id,created_at,revoked_at,view_count")
      .eq("token", token)
      .maybeSingle();
    if (!share) return c.json({ error: "SHARE_NOT_FOUND" }, 404);
    const { data: conversation } = await svc
      .from("conversations")
      .select("title,created_at")
      .eq("id", share.conversation_id)
      .maybeSingle();
    if (!conversation) return c.json({ error: "SHARE_NOT_FOUND" }, 404);
    if (share.revoked_at) {
      return c.json({ error: "SHARE_REVOKED", share: publicSharePayload({ title: conversation.title, createdAt: String(share.created_at), revokedAt: String(share.revoked_at), messages: [] }) }, 410);
    }
    const { data: messages } = await svc
      .from("messages")
      .select("id,actor,body,created_at")
      .eq("conversation_id", share.conversation_id)
      .order("created_at", { ascending: true })
      .limit(200);
    // A view is counted once per open, not per message.
    await svc.from("conversation_shares").update({ view_count: Number((share as { view_count?: number }).view_count ?? 0) + 1, last_viewed_at: new Date().toISOString() }).eq("id", share.id);
    return c.json({ share: publicSharePayload({ title: conversation.title, createdAt: String(share.created_at), revokedAt: null, messages: messages ?? [] }) });
  });
}
