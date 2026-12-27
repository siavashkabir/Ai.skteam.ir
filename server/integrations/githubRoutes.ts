import type { Hono } from "hono";
import type { AppEnv } from "../env";
import { env } from "../env";
import { isUuid, readBody, requireMember } from "../lib/api";
import { decryptSecret, encryptSecret } from "../providerSecrets";
import { createServiceRoleClient } from "../supabase";
import {
  commitGithubFile, createGithubBranch, exchangeGithubCode, githubOAuthUrl, listGithubRepos,
  readGithubFile, readGithubTree, splitRepo, testGithubConnection, tokenEnd,
} from "./github";
import { searchGithubRepos } from "./githubSearch";

/** The secret only decrypts for this row: owner, workspace and provider are part of the AAD. */
const integrationAad = (id: string, ownerId: string, workspaceId: string, provider: string) =>
  `sk|workspace_integrations|${id}|${ownerId}|${workspaceId}|${provider}`;

const LABEL = "github";

type GithubConfig = { repo?: string; login?: string; method?: "token" | "oauth"; tokenEnd?: string };

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

async function ownedWorkspace(client: Awaited<ReturnType<typeof requireMember>>["client"], ownerId: string, workspaceId: string) {
  const { data } = await client.from("workspaces").select("id").eq("id", workspaceId).eq("owner_id", ownerId).maybeSingle();
  return Boolean(data);
}

/** Reads the member's own GitHub row. No SK Team row is ever returned: the query is owner-scoped. */
async function findRow(client: Awaited<ReturnType<typeof requireMember>>["client"], ownerId: string, workspaceId: string) {
  const { data } = await client
    .from("workspace_integrations")
    .select("id,owner_id,workspace_id,provider,label,status,config,encrypted_secret,last_tested_at,last_error")
    .eq("owner_id", ownerId)
    .eq("workspace_id", workspaceId)
    .eq("provider", "github")
    .eq("label", LABEL)
    .maybeSingle();
  return data;
}

async function tokenFor(client: Awaited<ReturnType<typeof requireMember>>["client"], ownerId: string, workspaceId: string) {
  const row = await findRow(client, ownerId, workspaceId);
  if (!row?.encrypted_secret) return { row, token: "" };
  const token = await decryptSecret(String(row.encrypted_secret), integrationAad(String(row.id), ownerId, workspaceId, "github"));
  return { row, token };
}

function base64url(input: string): string {
  return btoa(input).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function signState(payload: string): Promise<string> {
  const secret = env.SK_RUNNER_SECRET?.trim() ?? "";
  if (!secret) return "";
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload)));
  return Array.from(signature).map(byte => byte.toString(16).padStart(2, "0")).join("");
}

export function registerGithubRoutes(app: Hono<AppEnv>): void {
  // ---- status: connected, which account, the token end, the chosen repo ------------------------
  app.get("/api/v1/integrations/github/status", async c => {
    const session = await requireMember(c);
    const workspaceId = c.req.query("workspaceId") ?? "";
    const oauthAvailable = Boolean(env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET);
    // A missing, unknown or foreign workspace is simply "not connected": the settings page must
    // never log a 404 console error just because no workspace exists yet.
    const notConnected = {
      connected: false, stored: false, login: null, tokenEnd: null, method: null, repo: null,
      status: "inactive", lastTestedAt: null, lastError: null, oauthAvailable,
    };
    if (!isUuid(workspaceId)) return c.json(notConnected);
    if (!(await ownedWorkspace(session.client, session.user.id, workspaceId))) return c.json(notConnected);
    const row = await findRow(session.client, session.user.id, workspaceId);
    const config = (row?.config ?? {}) as GithubConfig;
    return c.json({
      connected: Boolean(row?.encrypted_secret) && row?.status === "active",
      stored: Boolean(row?.encrypted_secret),
      login: config.login ?? null,
      tokenEnd: config.tokenEnd ?? null,
      method: config.method ?? null,
      repo: config.repo ?? null,
      status: row?.status ?? "inactive",
      lastTestedAt: row?.last_tested_at ?? null,
      lastError: row?.last_error ?? null,
      oauthAvailable,
    });
  });

  // ---- token entry (works today) ----------------------------------------------------------------
  app.post("/api/v1/integrations/github/token", async c => {
    const session = await requireMember(c);
    const body = await readBody(c);
    const workspaceId = text(body.workspaceId, 60);
    const token = text(body.token, 400);
    if (!isUuid(workspaceId) || !token) return c.json({ error: "INVALID_INPUT" }, 400);
    if (!(await ownedWorkspace(session.client, session.user.id, workspaceId))) return c.json({ error: "WORKSPACE_NOT_FOUND" }, 404);

    const check = await testGithubConnection(fetch, token);
    if (!check.ok) return c.json({ error: "GITHUB_TOKEN_INVALID", detail: check.message }, 422);

    const existing = await findRow(session.client, session.user.id, workspaceId);
    const id = existing?.id ? String(existing.id) : crypto.randomUUID();
    const encrypted = await encryptSecret(token, integrationAad(id, session.user.id, workspaceId, "github"));
    if (!encrypted) return c.json({ error: "SECRET_ENCRYPTION_NOT_CONFIGURED" }, 503);
    const previous = (existing?.config ?? {}) as GithubConfig;
    const config: GithubConfig = { ...previous, login: check.login, method: "token", tokenEnd: tokenEnd(token) };
    const { error } = await session.client.from("workspace_integrations").upsert({
      id,
      owner_id: session.user.id,
      workspace_id: workspaceId,
      provider: "github",
      label: LABEL,
      status: "active",
      encrypted_secret: encrypted,
      config,
      last_tested_at: new Date().toISOString(),
      last_error: null,
      updated_at: new Date().toISOString(),
    }, { onConflict: "workspace_id,provider,label" });
    if (error) return c.json({ error: "GITHUB_SAVE_FAILED", detail: error.message }, 502);
    return c.json({ connected: true, login: check.login, tokenEnd: tokenEnd(token), method: "token" });
  });

  app.post("/api/v1/integrations/github/test", async c => {
    const session = await requireMember(c);
    const body = await readBody(c);
    const workspaceId = text(body.workspaceId, 60);
    if (!isUuid(workspaceId)) return c.json({ error: "INVALID_WORKSPACE" }, 400);
    const { row, token } = await tokenFor(session.client, session.user.id, workspaceId);
    if (!row || !token) return c.json({ error: "GITHUB_NOT_CONNECTED" }, 404);
    const check = await testGithubConnection(fetch, token);
    await session.client.from("workspace_integrations")
      .update({ status: check.ok ? "active" : "error", last_tested_at: new Date().toISOString(), last_error: check.ok ? null : check.message })
      .eq("id", row.id);
    return c.json({ ok: check.ok, login: check.login, message: check.message }, check.ok ? 200 : 422);
  });

  app.delete("/api/v1/integrations/github", async c => {
    const session = await requireMember(c);
    const workspaceId = c.req.query("workspaceId") ?? "";
    if (!isUuid(workspaceId)) return c.json({ error: "INVALID_WORKSPACE" }, 400);
    const { data, error } = await session.client.from("workspace_integrations").delete()
      .eq("owner_id", session.user.id).eq("workspace_id", workspaceId).eq("provider", "github").eq("label", LABEL)
      .select("id").maybeSingle();
    if (error) return c.json({ error: "GITHUB_DISCONNECT_FAILED" }, 502);
    if (!data) return c.json({ error: "GITHUB_NOT_CONNECTED" }, 404);
    return c.body(null, 204);
  });

  // ---- repos, tree, file, branch ----------------------------------------------------------------
  app.get("/api/v1/integrations/github/repos", async c => {
    const session = await requireMember(c);
    const workspaceId = c.req.query("workspaceId") ?? "";
    if (!isUuid(workspaceId)) return c.json({ error: "INVALID_WORKSPACE" }, 400);
    const { token } = await tokenFor(session.client, session.user.id, workspaceId);
    if (!token) return c.json({ error: "GITHUB_NOT_CONNECTED" }, 404);
    const result = await listGithubRepos(fetch, token);
    return c.json({ repos: result.repos, message: result.message }, result.ok ? 200 : 502);
  });

  // Live repository search for the coding page: newest activity, write access marked, paged.
  app.get("/api/v1/integrations/github/search", async c => {
    const session = await requireMember(c);
    const workspaceId = c.req.query("workspaceId") ?? "";
    if (!isUuid(workspaceId)) return c.json({ error: "INVALID_WORKSPACE" }, 400);
    const { token } = await tokenFor(session.client, session.user.id, workspaceId);
    if (!token) return c.json({ error: "GITHUB_NOT_CONNECTED", detailFa: "اتصال گیت‌هاب پیدا نشد. دوباره وصل کن." }, 404);
    const result = await searchGithubRepos(fetch, token, {
      query: c.req.query("q") ?? "",
      page: Number(c.req.query("page") ?? 1) || 1,
    });
    if (!result.ok) {
      if (result.message === "GITHUB_TOKEN_INVALID") {
        return c.json({ error: "GITHUB_TOKEN_INVALID", detailFa: "توکن گیت‌هاب پذیرفته نشد. اتصال را دوباره وصل کن." }, 401);
      }
      return c.json({ error: "GITHUB_SEARCH_FAILED", detail: result.message }, 502);
    }
    return c.json({ repos: result.repos, page: result.page, hasMore: result.hasMore, writable: result.writable });
  });

  app.post("/api/v1/integrations/github/repo", async c => {
    const session = await requireMember(c);
    const body = await readBody(c);
    const workspaceId = text(body.workspaceId, 60);
    const fullName = text(body.fullName, 200);
    if (!isUuid(workspaceId) || !splitRepo(fullName)) return c.json({ error: "INVALID_INPUT" }, 400);
    const { row, token } = await tokenFor(session.client, session.user.id, workspaceId);
    if (!row || !token) return c.json({ error: "GITHUB_NOT_CONNECTED" }, 404);
    const allowed = await listGithubRepos(fetch, token);
    if (!allowed.repos.some(repo => repo.fullName.toLowerCase() === fullName.toLowerCase())) {
      return c.json({ error: "REPO_NOT_AVAILABLE_TO_MEMBER" }, 403);
    }
    const config = { ...((row.config ?? {}) as GithubConfig), repo: fullName };
    await session.client.from("workspace_integrations").update({ config, updated_at: new Date().toISOString() }).eq("id", row.id);
    return c.json({ repo: fullName });
  });

  app.get("/api/v1/integrations/github/tree", async c => {
    const session = await requireMember(c);
    const workspaceId = c.req.query("workspaceId") ?? "";
    const ref = (c.req.query("ref") ?? "main").slice(0, 100);
    if (!isUuid(workspaceId)) return c.json({ error: "INVALID_WORKSPACE" }, 400);
    const { row, token } = await tokenFor(session.client, session.user.id, workspaceId);
    const repo = ((row?.config ?? {}) as GithubConfig).repo;
    if (!row || !token) return c.json({ error: "GITHUB_NOT_CONNECTED" }, 404);
    if (!repo) return c.json({ error: "REPO_NOT_SELECTED" }, 409);
    const result = await readGithubTree(fetch, token, repo, ref);
    return c.json({ entries: result.entries, truncated: result.truncated, message: result.message }, result.ok ? 200 : 502);
  });

  app.get("/api/v1/integrations/github/file", async c => {
    const session = await requireMember(c);
    const workspaceId = c.req.query("workspaceId") ?? "";
    const path = (c.req.query("path") ?? "").slice(0, 400);
    const ref = (c.req.query("ref") ?? "main").slice(0, 100);
    if (!isUuid(workspaceId) || !path) return c.json({ error: "INVALID_INPUT" }, 400);
    const { row, token } = await tokenFor(session.client, session.user.id, workspaceId);
    const repo = ((row?.config ?? {}) as GithubConfig).repo;
    if (!row || !token) return c.json({ error: "GITHUB_NOT_CONNECTED" }, 404);
    if (!repo) return c.json({ error: "REPO_NOT_SELECTED" }, 409);
    const result = await readGithubFile(fetch, token, repo, path, ref);
    if (!result.ok) return c.json({ error: "GITHUB_FILE_FAILED", detail: result.message }, 502);
    return c.json({ path, text: result.text.slice(0, 400_000), sha: result.sha });
  });

  app.post("/api/v1/integrations/github/branch", async c => {
    const session = await requireMember(c);
    const body = await readBody(c);
    const workspaceId = text(body.workspaceId, 60);
    const name = text(body.name, 100);
    const from = text(body.from, 100) || "main";
    if (!isUuid(workspaceId) || !name) return c.json({ error: "INVALID_INPUT" }, 400);
    const { row, token } = await tokenFor(session.client, session.user.id, workspaceId);
    const repo = ((row?.config ?? {}) as GithubConfig).repo;
    if (!row || !token) return c.json({ error: "GITHUB_NOT_CONNECTED" }, 404);
    if (!repo) return c.json({ error: "REPO_NOT_SELECTED" }, 409);
    const result = await createGithubBranch(fetch, token, repo, name, from);
    return c.json({ branch: result.branch, sha: result.sha, message: result.message }, result.ok ? 201 : 422);
  });

  // A commit needs a green test run. main is closed without it (see deployAllowed).
  app.post("/api/v1/integrations/github/commit", async c => {
    const session = await requireMember(c);
    const body = await readBody(c);
    const workspaceId = text(body.workspaceId, 60);
    const branch = text(body.branch, 100);
    const path = text(body.path, 400);
    const content = typeof body.content === "string" ? body.content : "";
    if (!isUuid(workspaceId) || !branch || !path || !content) return c.json({ error: "INVALID_INPUT" }, 400);
    const { row, token } = await tokenFor(session.client, session.user.id, workspaceId);
    const repo = ((row?.config ?? {}) as GithubConfig).repo;
    if (!row || !token) return c.json({ error: "GITHUB_NOT_CONNECTED" }, 404);
    if (!repo) return c.json({ error: "REPO_NOT_SELECTED" }, 409);
    const result = await commitGithubFile(fetch, token, {
      fullName: repo, branch, path, content,
      message: text(body.message, 200) || `Ai.Skteam: update ${path}`,
      sha: text(body.sha, 100) || undefined,
      testsPassed: body.testsPassed === true,
    });
    return c.json({ committed: result.ok, sha: result.sha, message: result.message }, result.ok ? 201 : 409);
  });

  // ---- OAuth (only when the owner sets the two secrets) ------------------------------------------
  app.get("/api/v1/integrations/github/oauth/start", async c => {
    const session = await requireMember(c);
    const workspaceId = c.req.query("workspaceId") ?? "";
    if (!isUuid(workspaceId)) return c.json({ error: "INVALID_WORKSPACE" }, 400);
    const clientId = env.GITHUB_CLIENT_ID?.trim() ?? "";
    const clientSecret = env.GITHUB_CLIENT_SECRET?.trim() ?? "";
    if (!clientId || !clientSecret) return c.json({ error: "GITHUB_OAUTH_NOT_CONFIGURED", detail: "برای OAuth باید GITHUB_CLIENT_ID و GITHUB_CLIENT_SECRET تنظیم شود؛ فعلاً از توکن استفاده کن." }, 503);
    const payload = base64url(JSON.stringify({ u: session.user.id, w: workspaceId, t: Date.now() }));
    const signature = await signState(payload);
    if (!signature) return c.json({ error: "GITHUB_OAUTH_NOT_CONFIGURED", detail: "SK_RUNNER_SECRET برای امضای state لازم است." }, 503);
    const redirectUri = `${env.APP_ORIGIN ?? "https://ai.skteam.ir"}/api/v1/integrations/github/oauth/callback`;
    return c.json({ url: githubOAuthUrl({ clientId, redirectUri, state: `${payload}.${signature}` }) });
  });

  app.get("/api/v1/integrations/github/oauth/callback", async c => {
    const code = c.req.query("code") ?? "";
    const state = c.req.query("state") ?? "";
    const [payload, signature] = state.split(".");
    if (!code || !payload || !signature) return c.redirect("/settings?github=error", 302);
    const expected = await signState(payload);
    if (!expected || expected !== signature) return c.redirect("/settings?github=error", 302);
    let parsed: { u?: string; w?: string } = {};
    try {
      parsed = JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/"))) as { u?: string; w?: string };
    } catch { return c.redirect("/settings?github=error", 302); }
    if (!parsed.u || !parsed.w) return c.redirect("/settings?github=error", 302);
    const exchanged = await exchangeGithubCode(fetch, { clientId: env.GITHUB_CLIENT_ID ?? "", clientSecret: env.GITHUB_CLIENT_SECRET ?? "", code });
    if (!exchanged.ok) return c.redirect("/settings?github=error", 302);
    const check = await testGithubConnection(fetch, exchanged.token);
    const svc = createServiceRoleClient();
    if (!svc) return c.redirect("/settings?github=error", 302);
    const { data: existing } = await svc.from("workspace_integrations")
      .select("id,config").eq("owner_id", parsed.u).eq("workspace_id", parsed.w).eq("provider", "github").eq("label", LABEL).maybeSingle();
    const id = existing?.id ? String(existing.id) : crypto.randomUUID();
    const encrypted = await encryptSecret(exchanged.token, integrationAad(id, parsed.u, parsed.w, "github"));
    if (!encrypted) return c.redirect("/settings?github=error", 302);
    const config = { ...((existing?.config ?? {}) as GithubConfig), login: check.login, method: "oauth", tokenEnd: tokenEnd(exchanged.token) };
    await svc.from("workspace_integrations").upsert({
      id, owner_id: parsed.u, workspace_id: parsed.w, provider: "github", label: LABEL,
      status: "active", encrypted_secret: encrypted, config, last_tested_at: new Date().toISOString(), last_error: null,
      updated_at: new Date().toISOString(),
    }, { onConflict: "workspace_id,provider,label" });
    return c.redirect("/settings?github=connected", 302);
  });
}
