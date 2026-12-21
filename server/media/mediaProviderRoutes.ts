import type { Hono } from "hono";
import type { AppEnv } from "../env";
import { env } from "../env";
import { isUuid, readBody, requireAdmin, requireUser } from "../lib/api";
import { createServiceRoleClient } from "../supabase";
import { validateEndpoint } from "../lib/providers";
import { addProviderKey } from "../providerKeys";
import { adapterFor, generateMedia, MEDIA_ADAPTERS, MEDIA_KINDS, type MediaConnection, type MediaKind } from "./mediaProviders";
import { testMediaConnection } from "./mediaTest";
import { runMediaJob } from "./mediaRunner";
import { mediaProviderStatus } from "./mediaProviderStatus";
import { MEMBER_MEDIA_FAILED_FA } from "./mediaReadiness";
import { isAdminRole } from "../lib/roles";

const isKind = (value: unknown): value is MediaKind => typeof value === "string" && (MEDIA_KINDS as string[]).includes(value);

/**
 * Media providers are plug-ins: an owner adds a name, an endpoint, a model and a key.
 * A known adapter (Workers AI, Everypixel, MusicAPI) is picked by name; anything else uses the
 * OpenAI-compatible adapter. No code change is needed to add another key.
 */
export function registerMediaProviderRoutes(app: Hono<AppEnv>): void {
  app.get("/api/admin/media-providers", async c => {
    const auth = await requireAdmin(c);
    const { data, error } = await auth.client
      .from("provider_connections")
      .select("id,provider_name,display_name,endpoint,default_model,enabled,health_status,last_error,metadata")
      .order("created_at", { ascending: true })
      .limit(100);
    if (error) return c.json({ error: "MEDIA_PROVIDERS_READ_FAILED" }, 502);
    const { data: models } = await auth.client
      .from("ai_models")
      .select("provider_connection_id,category")
      .eq("enabled", true)
      .limit(2_000);
    const readyModels = (models ?? []) as Array<{ provider_connection_id: string; category: string | null }>;
    const providers = (data ?? []).map(row => {
      const metadata = (row.metadata ?? {}) as Record<string, unknown>;
      const adapter = adapterFor({ ...row, metadata });
      const kinds = Array.isArray(metadata.media_kinds) ? metadata.media_kinds : adapter.kinds;
      const hasReadyModel = readyModels.some(model => model.provider_connection_id === row.id && kinds.includes(String(model.category)));
      const status = mediaProviderStatus({ ...row, metadata } as MediaConnection, { hasReadyModel });
      return {
        id: row.id,
        providerName: row.provider_name,
        displayName: row.display_name,
        endpoint: row.endpoint,
        model: row.default_model,
        enabled: row.enabled === true,
        health: row.health_status,
        lastError: row.last_error,
        adapter: adapter.id,
        adapterLabel: adapter.label,
        kinds,
        order: Number(metadata.media_order ?? 100),
        isMedia: metadata.media === true || adapter.id !== "generic",
        ineffective: status.ineffective,
        ineffectiveReason: status.ineffectiveReason,
      };
    }).filter(row => row.isMedia);
    return c.json({ providers, adapters: MEDIA_ADAPTERS.map(a => ({ id: a.id, label: a.label, kinds: a.kinds })), kinds: MEDIA_KINDS });
  });

  app.post("/api/admin/media-providers", async c => {
    const body = await readBody(c);
    const auth = await requireAdmin(c);
    const providerName = typeof body?.providerName === "string" ? body.providerName.trim().slice(0, 80) : "";
    const endpoint = validateEndpoint(typeof body?.endpoint === "string" ? body.endpoint : "");
    const kinds = Array.isArray(body?.kinds) ? body.kinds.filter(isKind) : [];
    const apiKey = typeof body?.apiKey === "string" ? body.apiKey.trim() : "";
    const model = typeof body?.model === "string" ? body.model.trim().slice(0, 200) : "";
    const order = Number(body?.order);
    if (!providerName) return c.json({ error: "PROVIDER_NAME_REQUIRED" }, 400);
    if (!endpoint) return c.json({ error: "INVALID_ENDPOINT" }, 400);
    if (kinds.length === 0) return c.json({ error: "MEDIA_KIND_REQUIRED" }, 400);
    if (!apiKey) return c.json({ error: "API_KEY_REQUIRED" }, 400);
    if (!env.SUPABASE_SERVICE_ROLE_KEY?.trim() || !env.SK_PROVIDER_ENCRYPTION_KEY?.trim()) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);

    const metadata = {
      media: true,
      media_kinds: kinds,
      media_order: Number.isFinite(order) ? Math.round(order) : 100,
      adapter: typeof body?.adapter === "string" ? body.adapter.trim().slice(0, 40) : undefined,
    };
    const { data: created, error } = await svc
      .from("provider_connections")
      .insert({
        provider_name: providerName,
        display_name: typeof body?.displayName === "string" && body.displayName.trim() ? body.displayName.trim().slice(0, 80) : providerName,
        endpoint,
        api_type: "openai-compatible",
        default_model: model || null,
        enabled: true,
        health_status: "configured",
        metadata,
        created_by: auth.user.id,
      })
      .select("id,provider_name,display_name,endpoint,default_model,enabled,metadata")
      .maybeSingle();
    if (error || !created) return c.json({ error: "MEDIA_PROVIDER_CREATE_FAILED", detail: error?.message ?? null }, 502);
    const added = await addProviderKey(svc, { providerId: String(created.id), label: "media", apiKey, createdBy: auth.user.id });
    if ("error" in added) {
      await svc.from("provider_connections").delete().eq("id", created.id);
      return c.json({ error: added.error }, 502);
    }
    await svc.from("audit_logs").insert({ actor_id: auth.user.id, action: "admin.media_provider.create", metadata: { provider_id: created.id, kinds } });
    return c.json({ provider: { ...created, adapter: adapterFor({ ...created, metadata }).id, kinds } }, 201);
  });

  app.patch("/api/admin/media-providers/:id", async c => {
    const auth = await requireAdmin(c);
    const id = c.req.param("id");
    if (!isUuid(id)) return c.json({ error: "INVALID_PROVIDER" }, 400);
    const body = await readBody(c);
    const { data: existing } = await auth.client
      .from("provider_connections")
      .select("id,provider_name,display_name,endpoint,default_model,enabled,metadata,last_error")
      .eq("id", id).maybeSingle();
    if (!existing) return c.json({ error: "PROVIDER_NOT_FOUND" }, 404);
    const status = mediaProviderStatus(existing as MediaConnection);
    if (body?.enabled === true && status.ineffective) {
      return c.json({ error: "MEDIA_PROVIDER_INEFFECTIVE", detail: status.ineffectiveReason }, 409);
    }
    const patch: Record<string, unknown> = {};
    if (typeof body?.enabled === "boolean") patch.enabled = body.enabled;
    if (typeof body?.order === "number") patch.metadata = { ...((existing.metadata ?? {}) as Record<string, unknown>), media_order: Math.round(body.order) };
    if (Object.keys(patch).length === 0) return c.json({ error: "NO_CHANGES" }, 400);
    const { error } = await auth.client.from("provider_connections").update(patch).eq("id", id);
    if (error) return c.json({ error: "MEDIA_PROVIDER_SAVE_FAILED" }, 502);
    return c.json({ ok: true });
  });

  // Admin smoke test: one cheap request with the stored key, no job and no credits.
  app.post("/api/admin/media-providers/:id/test", async c => {
    const auth = await requireAdmin(c);
    const id = c.req.param("id");
    if (!isUuid(id)) return c.json({ error: "INVALID_PROVIDER" }, 400);
    const body = await readBody(c);
    const kind = isKind(body?.kind) ? body.kind : "image";
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const { data: connection } = await svc
      .from("provider_connections")
      .select("id,provider_name,display_name,endpoint,default_model,enabled,metadata")
      .eq("id", id)
      .maybeSingle();
    if (!connection) return c.json({ error: "PROVIDER_NOT_FOUND" }, 404);
    const result = await testMediaConnection(svc, connection as MediaConnection, kind);
    const adapter = adapterFor(connection as MediaConnection);
    // Shared chat+media providers (OpenAI, Gemini, Cloudflare) keep their chat health when an image
    // model is not configured; only media-only providers are switched off and marked ineffective.
    const mediaOnly = ["everypixel", "musicapi"].includes(adapter.id) || adapter.generation === false;
    const update: Record<string, unknown> = { last_tested_at: new Date().toISOString() };
    if (mediaOnly) {
      update.health_status = result.ok && adapter.generation !== false ? "healthy" : "error";
      update.last_error = result.ok && adapter.generation !== false ? null : result.detail.slice(0, 300);
    }
    if (mediaOnly && !result.ok && adapter.generation !== false) {
      update.enabled = false;
      update.metadata = {
        ...((connection.metadata ?? {}) as Record<string, unknown>),
        ineffective: true,
        ineffectiveReason: `تست واقعی ناموفق بود: ${result.detail}`,
      };
    }
    if (adapter.generation === false) {
      update.enabled = false;
      update.metadata = {
        ...((connection.metadata ?? {}) as Record<string, unknown>),
        ineffective: true,
        ineffectiveReason: "این ارائه‌دهنده فقط تحلیل تصویر انجام می‌دهد و خروجی نمی‌سازد؛ از زنجیرهٔ رسانه بیرون است.",
      };
    }
    await svc.from("provider_connections").update(update).eq("id", id);
    await auth.client.from("audit_logs").insert({
      actor_id: auth.user.id,
      action: "admin.media_provider.test",
      metadata: { provider_id: id, kind, ok: result.ok, status: result.status },
    });
    return c.json(result, result.ok ? 200 : 502);
  });

  // Runs one reserved media job through the fallback chain and stores the first finished file.
  app.post("/api/media/jobs/:id/run", async c => {
    const session = await requireUser(c);
    const id = c.req.param("id");
    if (!isUuid(id)) return c.json({ error: "INVALID_JOB" }, 400);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const { data: job } = await svc
      .from("media_jobs")
      .select("id,owner_id,kind,status,prompt,params,reservation_id")
      .eq("id", id)
      .eq("owner_id", session.user.id)
      .maybeSingle();
    if (!job) return c.json({ error: "JOB_NOT_FOUND" }, 404);
    if (["succeeded", "failed", "cancelled"].includes(String(job.status))) return c.json({ job });
    const { data: actor } = await svc.from("profiles").select("role").eq("id", session.user.id).maybeSingle();
    const allowAllProviders = ["admin", "super_admin"].includes(String((actor as { role?: string } | null)?.role ?? ""));
    const outcome = await runMediaJob(svc, {
      id: job.id,
      owner_id: job.owner_id,
      kind: job.kind,
      status: job.status,
      prompt: job.prompt,
      params: (job.params ?? {}) as Record<string, unknown>,
      reservation_id: job.reservation_id,
    }, { allowAllProviders });
    if (outcome.status === "failed") return c.json({ error: outcome.reason, detail: allowAllProviders ? outcome.detail : MEMBER_MEDIA_FAILED_FA, job: { id, status: "failed" } }, 502);
    return c.json({ job: { id, status: "succeeded" }, outputId: outcome.outputId, ...(allowAllProviders ? { provider: outcome.provider, adapter: outcome.adapter } : {}) });
  });
}
