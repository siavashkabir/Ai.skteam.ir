import type { Hono } from "hono";
import type { AppEnv } from "../env";
import { ApiError, isUuid, readBody, requireUser } from "../lib/api";
import { calculateDiffStats, validateUnifiedDiff } from "./diff";
import { getIntegrationAdapter } from "../integrations/adapters";
import { decryptSecret, encryptSecret } from "../providerSecrets";

/** The secret only decrypts for this row: owner, workspace and provider are part of the AAD. */
const integrationAad = (id: string, ownerId: string, workspaceId: string, provider: string) =>
  `sk|workspace_integrations|${id}|${ownerId}|${workspaceId}|${provider}`;

function text(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const result = value.trim();
  return result ? result.slice(0, max) : null;
}

async function ownedWorkspace(
  client: Awaited<ReturnType<typeof requireUser>>["client"],
  ownerId: string,
  workspaceId: string,
) {
  const { data, error } = await client
    .from("workspaces")
    .select("id")
    .eq("id", workspaceId)
    .eq("owner_id", ownerId)
    .maybeSingle();

  if (error) throw new ApiError(502, "WORKSPACE_READ_FAILED");
  if (!data) throw new ApiError(404, "WORKSPACE_NOT_FOUND");
  return data;
}

async function ownedRun(
  client: Awaited<ReturnType<typeof requireUser>>["client"],
  ownerId: string,
  runId: string,
) {
  const { data, error } = await client
    .from("agent_runs")
    .select("*")
    .eq("id", runId)
    .eq("owner_id", ownerId)
    .maybeSingle();

  if (error) throw new ApiError(502, "RUN_READ_FAILED");
  if (!data) throw new ApiError(404, "RUN_NOT_FOUND");
  return data as Record<string, unknown>;
}

export function registerAgentRoutes(app: Hono<AppEnv>): void {
  app.get("/api/workspaces/:id/integrations", async (c) => {
    const auth = await requireUser(c);
    const workspaceId = c.req.param("id");
    if (!isUuid(workspaceId)) {
      return c.json({ error: "INVALID_WORKSPACE" }, 400);
    }

    await ownedWorkspace(auth.client, auth.user.id, workspaceId);

    const { data, error } = await auth.client
      .from("workspace_integrations")
      .select("id,workspace_id,provider,label,status,config,last_tested_at,last_error,created_at,updated_at")
      .eq("workspace_id", workspaceId)
      .eq("owner_id", auth.user.id)
      .order("created_at", { ascending: true });

    if (error) {
      return c.json({ error: "INTEGRATIONS_READ_FAILED" }, 502);
    }

    return c.json({ integrations: data ?? [] });
  });

  app.post("/api/workspaces/:id/integrations", async (c) => {
    const auth = await requireUser(c);
    const workspaceId = c.req.param("id");
    if (!isUuid(workspaceId)) {
      return c.json({ error: "INVALID_WORKSPACE" }, 400);
    }

    await ownedWorkspace(auth.client, auth.user.id, workspaceId);

    const body = await readBody(c);
    const provider = text(body.provider, 20);
    const label = text(body.label, 80);
    const secret = text(body.secret, 20_000);
    const config = body.config && typeof body.config === "object" ? body.config : {};

    if (!provider || !["github", "gitlab", "supabase", "turso"].includes(provider) || !label || !secret) {
      return c.json({ error: "INVALID_INTEGRATION" }, 400);
    }

    // The row id is generated here so the secret can be bound to it (AAD) before the insert.
    const id = crypto.randomUUID();
    const encrypted = await encryptSecret(secret, integrationAad(id, auth.user.id, workspaceId, provider));
    if (!encrypted) return c.json({ error: "SECRET_ENCRYPTION_NOT_CONFIGURED" }, 503);

    const { data, error } = await auth.client
      .from("workspace_integrations")
      .insert({
        id,
        owner_id: auth.user.id,
        workspace_id: workspaceId,
        provider,
        label,
        status: "inactive",
        encrypted_secret: encrypted,
        config,
      })
      .select("id,workspace_id,provider,label,status,config,last_tested_at,last_error,created_at,updated_at")
      .single();

    if (error || !data) {
      return c.json({ error: "INTEGRATION_CREATE_FAILED" }, 502);
    }

    return c.json({ integration: data }, 201);
  });

  // Test one saved integration with its stored key (no secret travels through the browser).
  app.post("/api/workspaces/:workspaceId/integrations/:id/test", async (c) => {
    const auth = await requireUser(c);
    const workspaceId = c.req.param("workspaceId");
    const id = c.req.param("id");
    if (!isUuid(workspaceId) || !isUuid(id)) return c.json({ error: "INVALID_INTEGRATION" }, 400);
    await ownedWorkspace(auth.client, auth.user.id, workspaceId);
    const { data: row } = await auth.client
      .from("workspace_integrations")
      .select("id,owner_id,workspace_id,provider,label,config,encrypted_secret")
      .eq("id", id)
      .eq("workspace_id", workspaceId)
      .maybeSingle();
    if (!row) return c.json({ error: "INTEGRATION_NOT_FOUND" }, 404);
    if (!row.encrypted_secret) return c.json({ error: "SECRET_NOT_STORED" }, 409);
    const secret = await decryptSecret(String(row.encrypted_secret), integrationAad(id, auth.user.id, workspaceId, String(row.provider)));
    if (!secret) return c.json({ error: "SECRET_UNREADABLE" }, 409);
    const adapter = getIntegrationAdapter(String(row.provider));
    if (!adapter) return c.json({ error: "UNSUPPORTED_INTEGRATION" }, 400);
    const result = await adapter.test({
      id,
      provider: row.provider as "github" | "gitlab" | "supabase" | "turso",
      label: String(row.label),
      secret,
      config: (row.config ?? {}) as Record<string, unknown>,
    });
    await auth.client
      .from("workspace_integrations")
      .update({ status: result.ok ? "active" : "error", last_tested_at: new Date().toISOString(), last_error: result.ok ? null : result.message })
      .eq("id", id);
    return c.json(result, result.ok ? 200 : 422);
  });

  app.delete("/api/workspaces/:workspaceId/integrations/:id", async (c) => {
    const auth = await requireUser(c);
    const workspaceId = c.req.param("workspaceId");
    const id = c.req.param("id");
    if (!isUuid(workspaceId) || !isUuid(id)) return c.json({ error: "INVALID_INTEGRATION" }, 400);
    const { data, error } = await auth.client
      .from("workspace_integrations")
      .delete()
      .eq("id", id)
      .eq("workspace_id", workspaceId)
      .eq("owner_id", auth.user.id)
      .select("id")
      .maybeSingle();
    if (error) return c.json({ error: "INTEGRATION_DELETE_FAILED" }, 502);
    if (!data) return c.json({ error: "INTEGRATION_NOT_FOUND" }, 404);
    return c.body(null, 204);
  });

  app.post("/api/workspaces/:workspaceId/integrations/test", async (c) => {
    const auth = await requireUser(c);
    const workspaceId = c.req.param("workspaceId");
    if (!isUuid(workspaceId)) {
      return c.json({ error: "INVALID_WORKSPACE" }, 400);
    }

    await ownedWorkspace(auth.client, auth.user.id, workspaceId);

    const body = await readBody(c);
    const provider = text(body.provider, 20);
    const secret = text(body.secret, 20_000);
    const label = text(body.label, 80) ?? provider ?? "integration";
    const config = body.config && typeof body.config === "object" ? (body.config as Record<string, unknown>) : {};

    if (!provider || !secret) {
      return c.json({ error: "PROVIDER_AND_SECRET_REQUIRED" }, 400);
    }

    const adapter = getIntegrationAdapter(provider);
    if (!adapter) {
      return c.json({ error: "UNSUPPORTED_INTEGRATION" }, 400);
    }

    const result = await adapter.test({
      id: "temporary-test",
      provider: provider as "github" | "gitlab" | "supabase" | "turso",
      label,
      secret,
      config,
    });

    return c.json(result, result.ok ? 200 : 422);
  });

  app.post("/api/runs/:runId/patches", async (c) => {
    const auth = await requireUser(c);
    const runId = c.req.param("runId");
    if (!isUuid(runId)) {
      return c.json({ error: "INVALID_RUN" }, 400);
    }

    const run = await ownedRun(auth.client, auth.user.id, runId);
    const body = await readBody(c);
    const title = text(body.title, 160);
    const diff = text(body.diff, 2_000_000);

    if (!title || !diff) {
      return c.json({ error: "TITLE_AND_DIFF_REQUIRED" }, 400);
    }

    try {
      validateUnifiedDiff(diff);
    } catch (error) {
      return c.json(
        { error: error instanceof Error ? error.message : "INVALID_UNIFIED_DIFF" },
        400,
      );
    }

    const stats = calculateDiffStats(diff);

    const { data: patch, error } = await auth.client
      .from("agent_patches")
      .insert({
        run_id: runId,
        owner_id: auth.user.id,
        workspace_id: run.workspace_id,
        title,
        base_ref: text(body.baseRef, 200),
        target_branch: text(body.targetBranch, 200),
        status: "proposed",
        summary: text(body.summary, 4_000),
        diff_text: diff,
        file_count: stats.fileCount,
        additions: stats.additions,
        deletions: stats.deletions,
      })
      .select("*")
      .single();

    if (error || !patch) {
      return c.json({ error: "PATCH_CREATE_FAILED" }, 502);
    }

    await auth.client.rpc("append_run_event", {
      p_run_id: runId,
      p_event_type: "artifact.created",
      p_payload: {
        artifactId: patch.id,
        artifactName: patch.title,
        metadata: {
          kind: "patch",
          fileCount: stats.fileCount,
          additions: stats.additions,
          deletions: stats.deletions,
        },
      },
    });

    return c.json({ patch }, 201);
  });

  app.get("/api/runs/:runId/patches", async (c) => {
    const auth = await requireUser(c);
    const runId = c.req.param("runId");
    if (!isUuid(runId)) {
      return c.json({ error: "INVALID_RUN" }, 400);
    }

    await ownedRun(auth.client, auth.user.id, runId);

    const { data, error } = await auth.client
      .from("agent_patches")
      .select("*")
      .eq("run_id", runId)
      .eq("owner_id", auth.user.id)
      .order("created_at", { ascending: true });

    if (error) {
      return c.json({ error: "PATCHES_READ_FAILED" }, 502);
    }

    return c.json({ patches: data ?? [] });
  });

  app.post("/api/runs/:runId/patches/:patchId/decision", async (c) => {
    const auth = await requireUser(c);
    const runId = c.req.param("runId");
    const patchId = c.req.param("patchId");
    if (!isUuid(runId) || !isUuid(patchId)) {
      return c.json({ error: "INVALID_PATCH" }, 400);
    }

    await ownedRun(auth.client, auth.user.id, runId);

    const body = await readBody(c);
    const status =
      body.decision === "approve" ? "approved" : body.decision === "reject" ? "rejected" : null;
    if (!status) {
      return c.json({ error: "INVALID_DECISION" }, 400);
    }

    const update =
      status === "approved"
        ? { status, approved_by: auth.user.id, approved_at: new Date().toISOString() }
        : { status, approved_by: null, approved_at: null };

    const { data, error } = await auth.client
      .from("agent_patches")
      .update(update)
      .eq("id", patchId)
      .eq("run_id", runId)
      .eq("owner_id", auth.user.id)
      .eq("status", "proposed")
      .select("*")
      .maybeSingle();

    if (error) {
      return c.json({ error: "PATCH_DECISION_FAILED" }, 502);
    }
    if (!data) {
      return c.json({ error: "PATCH_NOT_PENDING" }, 409);
    }

    return c.json({
      patch: data,
      executionPending: status === "approved" ? "ISOLATED_RUNNER_REQUIRED" : null,
    });
  });
}
