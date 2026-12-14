import type { Hono } from "hono";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AppEnv } from "./env";
import { isUuid, readBody, requireMember } from "./lib/api";
import { extractMemories, MAX_MEMORY_ITEMS, type MemoryItem } from "./lib/memory";
import { createServiceRoleClient } from "./supabase";

/**
 * The member's own memory. Reads and writes are scoped to `owner_id`, so one member's memory never
 * reaches another member. The server adds it to that member's system prompt only.
 */

export type MemoryState = { enabled: boolean; items: Array<MemoryItem & { id: string; updated_at?: string }> };

export async function loadMemory(svc: SupabaseClient, ownerId: string): Promise<MemoryState> {
  const [profile, rows] = await Promise.all([
    svc.from("profiles").select("memory_enabled").eq("id", ownerId).maybeSingle(),
    svc.from("member_memories").select("id,kind,body,updated_at").eq("owner_id", ownerId).order("updated_at", { ascending: false }).limit(MAX_MEMORY_ITEMS),
  ]);
  // An older database has no switch and no table: memory is simply off.
  const enabled = profile.error ? false : (profile.data?.memory_enabled !== false);
  return {
    enabled: enabled && !rows.error,
    items: (rows.data ?? []).map(row => ({
      id: String((row as { id: string }).id),
      kind: String((row as { kind: string }).kind) as MemoryItem["kind"],
      body: String((row as { body: string }).body),
      updated_at: String((row as { updated_at?: string }).updated_at ?? ""),
    })),
  };
}

/** Keeps the new items of one message. Duplicates are ignored by the unique key. */
export async function rememberMessage(svc: SupabaseClient, ownerId: string, text: string): Promise<void> {
  const items = extractMemories(text);
  if (items.length === 0) return;
  await svc.from("member_memories").upsert(
    items.map(item => ({ owner_id: ownerId, kind: item.kind, body: item.body, updated_at: new Date().toISOString() })),
    { onConflict: "owner_id,kind,body" },
  );
  // The memory stays small: the oldest rows beyond the cap are dropped.
  const { data: rows } = await svc.from("member_memories").select("id").eq("owner_id", ownerId).order("updated_at", { ascending: false }).limit(200);
  const extra = (rows ?? []).slice(MAX_MEMORY_ITEMS).map(row => String((row as { id: string }).id));
  if (extra.length > 0) await svc.from("member_memories").delete().in("id", extra);
}

export function registerMemoryRoutes(app: Hono<AppEnv>): void {
  app.get("/api/memory", async c => {
    const session = await requireMember(c);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    return c.json(await loadMemory(svc, session.user.id));
  });

  app.post("/api/memory/toggle", async c => {
    const session = await requireMember(c);
    const body = await readBody(c);
    if (typeof body.enabled !== "boolean") return c.json({ error: "INVALID_MEMORY_SWITCH" }, 400);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const { error } = await svc.from("profiles").update({ memory_enabled: body.enabled }).eq("id", session.user.id);
    if (error) return c.json({ error: "MEMORY_SAVE_FAILED" }, 502);
    return c.json({ enabled: body.enabled });
  });

  app.delete("/api/memory/:id", async c => {
    const session = await requireMember(c);
    const id = c.req.param("id");
    if (!isUuid(id)) return c.json({ error: "INVALID_MEMORY" }, 400);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const { data, error } = await svc.from("member_memories").delete().eq("id", id).eq("owner_id", session.user.id).select("id").maybeSingle();
    if (error) return c.json({ error: "MEMORY_DELETE_FAILED" }, 502);
    if (!data) return c.json({ error: "MEMORY_NOT_FOUND" }, 404);
    return c.json({ forgotten: true });
  });

  app.delete("/api/memory", async c => {
    const session = await requireMember(c);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const { error } = await svc.from("member_memories").delete().eq("owner_id", session.user.id);
    if (error) return c.json({ error: "MEMORY_CLEAR_FAILED" }, 502);
    return c.json({ cleared: true });
  });
}
