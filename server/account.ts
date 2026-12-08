import type { Hono } from "hono";
import type { AppEnv } from "./env";
import { allow, readBody, requireMember } from "./lib/api";
import { createServiceRoleClient } from "./supabase";

/** Public facts a mobile app needs before it signs in. */
export const API_META = {
  apiVersion: 1,
  minClientVersion: { web: "1.0.0", android: "1.0.0" },
  features: { streaming: true, conversations: true, usageCredits: true, attachments: false, voice: false, codeExecution: false },
} as const;

export function registerAccountRoutes(app: Hono<AppEnv>) {
  app.get("/api/v1/meta", c => {
    c.header("Cache-Control", "public, max-age=300");
    return c.json(API_META);
  });

  // Everything the member owns, as JSON (data portability).
  app.get("/api/v1/account/export", async c => {
    const session = await requireMember(c);
    allow(c, `export:${session.user.id}`, { limit: 3, windowMs: 60 * 60_000 });
    const own = (table: string, columns: string, column = "owner_id") => session.client.from(table).select(columns).eq(column, session.user.id).limit(10_000);
    const [profile, conversations, workspaces, files, ledger, orders, inbox] = await Promise.all([
      session.client.from("profiles").select("id,display_name,preferred_language,created_at").eq("id", session.user.id).maybeSingle(),
      own("conversations", "id,title,created_at,updated_at,archived_at"),
      own("workspaces", "id,name,slug,description,created_at"),
      own("files", "id,object_key,original_name,mime_type,size_bytes,created_at"),
      own("credits_ledger", "id,kind,amount,note,created_at"),
      own("orders", "id,status,package_code,credits,amount_minor,currency,created_at"),
      own("inbox_messages", "id,title,body,created_at", "recipient_id"),
    ]);
    const conversationRows = (conversations.data ?? []) as unknown as Array<{ id: string }>;
    const messages = conversationRows.length
      ? await session.client.from("messages").select("id,conversation_id,actor,body,created_at").in("conversation_id", conversationRows.map(row => row.id)).order("created_at", { ascending: true }).limit(100_000)
      : { data: [] };
    c.header("Content-Disposition", 'attachment; filename="sk-account-export.json"');
    return c.json({
      exportedAt: new Date().toISOString(), email: session.user.email ?? null, profile: profile.data,
      conversations: conversations.data ?? [], messages: messages.data ?? [], workspaces: workspaces.data ?? [],
      files: files.data ?? [], creditsLedger: ledger.data ?? [], orders: orders.data ?? [], inbox: inbox.data ?? [],
    });
  });

  // Permanent account deletion (required by app stores). Cascades to all member data.
  app.delete("/api/v1/account", async c => {
    const session = await requireMember(c);
    allow(c, `delete-account:${session.user.id}`, { limit: 3, windowMs: 60 * 60_000 });
    const body = await readBody(c);
    if (body.confirm !== "DELETE") return c.json({ error: "CONFIRMATION_REQUIRED" }, 400);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const { data: profile } = await svc.from("profiles").select("role").eq("id", session.user.id).maybeSingle();
    if (profile?.role === "admin") return c.json({ error: "ADMIN_ACCOUNT_CANNOT_BE_DELETED_HERE" }, 409);
    const { data: stored } = await svc.storage.from("sk-private-files").list(session.user.id, { limit: 1000 });
    if (stored?.length) await svc.storage.from("sk-private-files").remove(stored.map(item => `${session.user.id}/${item.name}`));
    const { error } = await svc.auth.admin.deleteUser(session.user.id);
    if (error) return c.json({ error: "ACCOUNT_DELETE_FAILED" }, 502);
    return c.body(null, 204);
  });
}
