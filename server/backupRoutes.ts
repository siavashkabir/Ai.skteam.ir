import type { Hono } from "hono";
import type { AppEnv } from "./env";
import { requireAdmin } from "./lib/api";
import { createServiceRoleClient } from "./supabase";

/**
 * One-click backup for the owner: a JSON file with conversations, messages, models, providers and
 * profile settings. No secret ever enters it: provider keys and encrypted columns are not selected.
 * The response is size capped, and the run is logged.
 */

export const BACKUP_MAX_MESSAGES = 5000;
export const BACKUP_MAX_BYTES = 8 * 1024 * 1024;

/** The public column list of a provider: no secret_ref, no ciphertext. */
export const PROVIDER_BACKUP_COLUMNS = "id,provider_name,display_name,endpoint,api_type,default_model,enabled,health_status,created_at,updated_at";
/** The public column list of a profile: no email hash and no token. */
export const PROFILE_BACKUP_COLUMNS = "kind,system_prompt,tone,response_style,language_policy,temperature,top_p,max_tokens,audience,openness,updated_at";

export function registerBackupRoutes(app: Hono<AppEnv>): void {
  app.get("/api/admin/backup", async c => {
    const auth = await requireAdmin(c);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const [conversations, messages, models, providers, profiles, legacy] = await Promise.all([
      svc.from("conversations").select("id,owner_id,title,created_at,updated_at,archived_at").order("updated_at", { ascending: false }).limit(2000),
      svc.from("messages").select("id,conversation_id,actor,body,metadata,created_at").order("created_at", { ascending: false }).limit(BACKUP_MAX_MESSAGES),
      svc.from("ai_models").select("id,catalog_key,category,enabled,visible_to_member,availability_status,provider_connection_id,cost_per_1k_tokens,fixed_unit,fixed_unit_cost,free_daily_units,created_at").limit(2000),
      svc.from("provider_connections").select(PROVIDER_BACKUP_COLUMNS).limit(200),
      svc.from("assistant_profiles").select(PROFILE_BACKUP_COLUMNS).limit(20),
      svc.from("admin_ai_profiles").select("system_prompt,response_style,language_policy,updated_at").limit(5),
    ]);
    const now = new Date().toISOString();
    const payload = {
      format: "skteam-backup",
      version: 1,
      createdAt: now,
      note: "هیچ کلید یا رمز رمزنگاری‌شده‌ای در این فایل نیست.",
      conversations: conversations.data ?? [],
      messages: messages.data ?? [],
      models: models.data ?? [],
      providers: providers.data ?? [],
      profiles: profiles.data ?? [],
      legacyAdminProfile: legacy.data ?? [],
    };
    const body = JSON.stringify(payload);
    if (body.length > BACKUP_MAX_BYTES) return c.json({ error: "BACKUP_TOO_LARGE" }, 413);
    await auth.client.from("audit_logs").insert({
      actor_id: auth.user.id,
      action: "admin.backup.download",
      metadata: { conversations: payload.conversations.length, messages: payload.messages.length, models: payload.models.length },
    });
    const name = `skteam-backup-${now.slice(0, 10)}.json`;
    return new Response(body, {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${name}"`,
        "Cache-Control": "no-store",
      },
    });
  });
}
