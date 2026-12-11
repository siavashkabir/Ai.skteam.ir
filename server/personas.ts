import type { Hono } from "hono";
import type { AppEnv } from "./env";
import { ApiError, isUuid, readBody, requireAdmin, requireMember } from "./lib/api";
import { MAX_PERSONAS_PER_MEMBER, parsePersona } from "./lib/personas";
import { createServiceRoleClient } from "./supabase";

const COLUMNS = "id,owner_id,name,description,system_prompt,language,visibility,created_at,updated_at";

function view(row: Record<string, unknown>, me: string) {
  const mine = row.owner_id === me;
  // Published personas of others are usable but their prompt text stays private.
  return { id: row.id, name: row.name, description: row.description, language: row.language, visibility: row.visibility, mine, systemPrompt: mine ? row.system_prompt : undefined, updatedAt: row.updated_at };
}

export function registerPersonaRoutes(app: Hono<AppEnv>) {
  app.get("/api/v1/personas", async c => {
    const session = await requireMember(c);
    const { data, error } = await session.client.from("personas").select(COLUMNS).order("updated_at", { ascending: false }).limit(200);
    if (error) return c.json({ error: "PERSONAS_READ_FAILED" }, 502);
    return c.json({ personas: (data ?? []).map(row => view(row, session.user.id)) });
  });

  // Only the admin writes personas. A member has no editable prompt: the shared member profile
  // (set in the admin panel) is the only personality a member chat can use.
  app.post("/api/v1/personas", async c => {
    const session = await requireAdmin(c, true).catch(() => { throw new ApiError(403, "ADMIN_ONLY"); });
    const body = await readBody(c);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const parsed = parsePersona(body, { isAdmin: true });
    if (!parsed.ok) return c.json({ error: parsed.code }, 400);
    const { count } = await svc.from("personas").select("id", { count: "exact", head: true }).eq("owner_id", session.user.id);
    if ((count ?? 0) >= MAX_PERSONAS_PER_MEMBER) return c.json({ error: "TOO_MANY_PERSONAS" }, 409);
    const v = parsed.value;
    const { data, error } = await svc.from("personas").insert({ owner_id: session.user.id, name: v.name, description: v.description ?? null, system_prompt: v.systemPrompt, language: v.language ?? null, visibility: v.visibility ?? "private" }).select(COLUMNS).single();
    if (error || !data) return c.json({ error: "PERSONA_CREATE_FAILED" }, 502);
    return c.json({ persona: view(data, session.user.id) }, 201);
  });

  app.patch("/api/v1/personas/:id", async c => {
    const session = await requireAdmin(c, true).catch(() => { throw new ApiError(403, "ADMIN_ONLY"); });
    const id = c.req.param("id");
    if (!isUuid(id)) return c.json({ error: "INVALID_PERSONA" }, 400);
    const body = await readBody(c);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const parsed = parsePersona(body, { isAdmin: true, partial: true });
    if (!parsed.ok) return c.json({ error: parsed.code }, 400);
    const v = parsed.value;
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (v.name !== undefined) patch.name = v.name;
    if (v.description !== undefined) patch.description = v.description;
    if (v.systemPrompt !== undefined) patch.system_prompt = v.systemPrompt;
    if (v.language !== undefined) patch.language = v.language;
    if (v.visibility !== undefined) patch.visibility = v.visibility;
    if (Object.keys(patch).length === 1) return c.json({ error: "NO_CHANGES" }, 400);
    const { data, error } = await svc.from("personas").update(patch).eq("id", id).eq("owner_id", session.user.id).select(COLUMNS).maybeSingle();
    if (error) return c.json({ error: "PERSONA_UPDATE_FAILED" }, 502);
    if (!data) return c.json({ error: "PERSONA_NOT_FOUND" }, 404);
    return c.json({ persona: view(data, session.user.id) });
  });

  app.delete("/api/v1/personas/:id", async c => {
    const session = await requireAdmin(c, true).catch(() => { throw new ApiError(403, "ADMIN_ONLY"); });
    const id = c.req.param("id");
    if (!isUuid(id)) return c.json({ error: "INVALID_PERSONA" }, 400);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const { data, error } = await svc.from("personas").delete().eq("id", id).eq("owner_id", session.user.id).select("id").maybeSingle();
    if (error) return c.json({ error: "PERSONA_DELETE_FAILED" }, 502);
    if (!data) return c.json({ error: "PERSONA_NOT_FOUND" }, 404);
    return c.body(null, 204);
  });
}
