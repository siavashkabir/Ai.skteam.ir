import type { Hono } from "hono";
import type { AppEnv } from "../env";
import { isUuid, readBody, requireMember } from "../lib/api";
import { decryptSecret } from "../providerSecrets";
import { commitGithubFile, ensureGithubBranch, readGithubFile, splitRepo } from "../integrations/github";
import {
  approvalRequired, cancelRun, compareFiles, dispatchFailure, dispatchRun, ensureRunWorkflow, getRun, getRunLines,
  latestRun, repoInfo, zipStored, type ApprovalAction,
} from "./githubRunner";

const integrationAad = (id: string, ownerId: string, workspaceId: string, provider: string) =>
  `sk|workspace_integrations|${id}|${ownerId}|${workspaceId}|${provider}`;

const text = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");

type Ctx = Awaited<ReturnType<typeof requireMember>>["client"];

/** The member's own GitHub row: token plus the chosen repo. */
async function githubToken(client: Ctx, ownerId: string, workspaceId: string) {
  const { data } = await client
    .from("workspace_integrations")
    .select("id,config,encrypted_secret,status")
    .eq("owner_id", ownerId).eq("workspace_id", workspaceId).eq("provider", "github").eq("label", "github")
    .maybeSingle();
  if (!data?.encrypted_secret) return { token: "", repo: "", rowId: "" };
  const token = await decryptSecret(String(data.encrypted_secret), integrationAad(String(data.id), ownerId, workspaceId, "github"));
  const config = (data.config ?? {}) as { repo?: string };
  return { token: token ?? "", repo: config.repo ?? "", rowId: String(data.id) };
}

const RUN_FIELDS = "id,owner_id,workspace_id,repo,branch,command,gh_run_id,status,conclusion,lines,changed_files,started_at,finished_at,created_at";

export function registerCodingRoutes(app: Hono<AppEnv>): void {
  // 1. Start a run: put the workflow in the repo if it is missing, then dispatch it.
  app.post("/api/coding/run", async c => {
    const session = await requireMember(c);
    const body = await readBody(c);
    const workspaceId = text(body.workspaceId, 60);
    const command = text(body.command, 400);
    const branch = text(body.branch, 100) || "main";
    if (!isUuid(workspaceId) || !command) return c.json({ error: "INVALID_INPUT" }, 400);
    const { token, repo } = await githubToken(session.client, session.user.id, workspaceId);
    if (!token) return c.json({ error: "GITHUB_NOT_CONNECTED" }, 404);
    if (!repo || !splitRepo(repo)) return c.json({ error: "REPO_NOT_SELECTED" }, 409);

    const info = await repoInfo(fetch, token, repo);
    const defaultBranch = info.ok ? info.defaultBranch : "main";
    const workflow = await ensureRunWorkflow(fetch, token, repo, defaultBranch);
    if (!workflow.ok) {
      const forbidden = /not accessible|forbidden|permission/i.test(workflow.message);
      return c.json({
        error: forbidden ? "GITHUB_ACTIONS_PERMISSION" : "WORKFLOW_SETUP_FAILED",
        detail: forbidden
          ? "توکن گیت‌هاب به دسترسی Actions: Read and write نیاز دارد. توکن را در GitHub ویرایش کن و این دسترسی را بده."
          : `بررسی ورک‌فلوی skteam-run انجام نشد: ${workflow.message}`,
      }, forbidden ? 403 : 502);
    }
    // The frontend often runs on a working branch that does not exist yet; create it from main
    // before dispatch instead of letting GitHub answer 404.
    if (branch.toLowerCase() !== defaultBranch.toLowerCase()) {
      const ensured = await ensureGithubBranch(fetch, token, repo, branch, defaultBranch);
      if (!ensured.ok) {
        return c.json({
          error: "BRANCH_CREATE_FAILED",
          detail: `ساخت شاخهٔ ${branch} از ${defaultBranch} انجام نشد: ${ensured.message}`,
        }, 502);
      }
    }
    const dispatched = await dispatchRun(fetch, token, repo, command, branch, defaultBranch);
    if (!dispatched.ok) {
      const failure = dispatchFailure(dispatched, branch);
      return c.json({ error: failure.error, detail: failure.detail }, failure.status);
    }

    // The dispatch route returns nothing, so wait a moment for the run to appear.
    let run = null;
    for (let attempt = 0; attempt < 5 && !run; attempt += 1) {
      if (attempt) await new Promise(resolve => setTimeout(resolve, 1000));
      run = (await latestRun(fetch, token, repo)).run;
    }

    const { data, error } = await session.client.from("coding_runs").insert({
      owner_id: session.user.id,
      workspace_id: workspaceId,
      repo,
      branch,
      command,
      gh_run_id: run?.id ?? null,
      status: run?.status ?? "queued",
      started_at: new Date().toISOString(),
      lines: workflow.created ? ["ورک‌فلوی skteam-run ساخته و فرستاده شد."] : [],
    }).select(RUN_FIELDS).single();
    if (error || !data) return c.json({ error: "RUN_SAVE_FAILED" }, 502);
    return c.json({ run: data, workflowCreated: workflow.created }, 201);
  });

  // 2. Poll one run every 2 seconds from the page: status, line by line output, timing.
  app.get("/api/coding/run/:id", async c => {
    const session = await requireMember(c);
    const id = c.req.param("id");
    if (!isUuid(id)) return c.json({ error: "INVALID_RUN" }, 400);
    const { data: row } = await session.client.from("coding_runs").select(RUN_FIELDS)
      .eq("id", id).eq("owner_id", session.user.id).maybeSingle();
    if (!row) return c.json({ error: "RUN_NOT_FOUND" }, 404);
    const { token, repo } = await githubToken(session.client, session.user.id, String(row.workspace_id));
    if (!token || !repo) return c.json({ error: "GITHUB_NOT_CONNECTED" }, 404);

    const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
    let lines = (row.lines ?? []) as string[];
    let runStatus = String(row.status);
    let conclusion = row.conclusion as string | null;
    let startedAt = row.started_at as string | null;
    let endedAt = row.finished_at as string | null;

    if (row.gh_run_id) {
      const state = await getRun(fetch, token, repo, Number(row.gh_run_id));
      if (state.ok && state.run) {
        runStatus = state.run.status;
        conclusion = state.run.conclusion;
        startedAt = state.run.startedAt ?? startedAt;
        const linesResult = await getRunLines(fetch, token, repo, Number(row.gh_run_id));
        if (linesResult.ok && linesResult.lines.length > 0) lines = linesResult.lines;
        if (runStatus === "completed") endedAt = state.run.updatedAt ?? new Date().toISOString();
        update.status = runStatus;
        update.conclusion = conclusion;
        update.lines = lines;
        update.started_at = startedAt;
        update.finished_at = endedAt;
        if (endedAt && !row.finished_at && row.branch) {
          const info = await repoInfo(fetch, token, repo);
          const changed = await compareFiles(fetch, token, repo, info.ok ? info.defaultBranch : "main", String(row.branch));
          if (changed.ok) { update.changed_files = changed.files; }
        }
      }
    }
    await session.client.from("coding_runs").update(update).eq("id", id);

    const startMs = startedAt ? new Date(startedAt).getTime() : null;
    const endMs = endedAt ? new Date(endedAt).getTime() : null;
    return c.json({
      run: {
        ...row, status: runStatus, conclusion, lines, startedAt, finishedAt: endedAt,
        durationMs: startMs ? (endMs ?? Date.now()) - startMs : null,
        changedFiles: (update.changed_files ?? row.changed_files ?? []) as Array<{ path: string; status: string }>,
      },
    });
  });

  // 3. Stop: cancel the GitHub run itself.
  app.post("/api/coding/run/:id/stop", async c => {
    const session = await requireMember(c);
    const id = c.req.param("id");
    if (!isUuid(id)) return c.json({ error: "INVALID_RUN" }, 400);
    const { data: row } = await session.client.from("coding_runs").select("*").eq("id", id).eq("owner_id", session.user.id).maybeSingle();
    if (!row) return c.json({ error: "RUN_NOT_FOUND" }, 404);
    const { token, repo } = await githubToken(session.client, session.user.id, String(row.workspace_id));
    if (!token || !repo || !row.gh_run_id) return c.json({ error: "RUN_NOT_CONNECTED" }, 409);
    const result = await cancelRun(fetch, token, repo, Number(row.gh_run_id));
    if (!result.ok) return c.json({ error: "CANCEL_FAILED", detail: result.message }, 502);
    await session.client.from("coding_runs").update({ status: "cancelled", finished_at: new Date().toISOString() }).eq("id", id);
    return c.json({ stopped: true });
  });

  app.get("/api/coding/runs", async c => {
    const session = await requireMember(c);
    const workspaceId = c.req.query("workspaceId") ?? "";
    if (!isUuid(workspaceId)) return c.json({ error: "INVALID_WORKSPACE" }, 400);
    const { data } = await session.client.from("coding_runs").select(RUN_FIELDS)
      .eq("owner_id", session.user.id).eq("workspace_id", workspaceId).order("created_at", { ascending: false }).limit(10);
    return c.json({ runs: data ?? [] });
  });

  // 7. All changed files of one run as a zip.
  app.get("/api/coding/run/:id/files.zip", async c => {
    const session = await requireMember(c);
    const id = c.req.param("id");
    if (!isUuid(id)) return c.json({ error: "INVALID_RUN" }, 400);
    const { data: row } = await session.client.from("coding_runs").select("*").eq("id", id).eq("owner_id", session.user.id).maybeSingle();
    if (!row) return c.json({ error: "RUN_NOT_FOUND" }, 404);
    const { token, repo } = await githubToken(session.client, session.user.id, String(row.workspace_id));
    if (!token || !repo) return c.json({ error: "GITHUB_NOT_CONNECTED" }, 404);
    const branch = String(row.branch);
    const info = await repoInfo(fetch, token, repo);
    const changed = await compareFiles(fetch, token, repo, info.ok ? info.defaultBranch : "main", branch);
    const files = changed.files.length > 0 ? changed.files : ((row.changed_files ?? []) as Array<{ path: string; status: string }>);
    if (files.length === 0) return c.json({ error: "NO_CHANGED_FILES" }, 404);
    const collected: Array<{ path: string; content: string }> = [];
    for (const file of files.slice(0, 100)) {
      if (file.status === "removed") continue;
      const read = await readGithubFile(fetch, token, repo, file.path, branch);
      if (read.ok) collected.push({ path: file.path, content: read.text });
    }
    if (collected.length === 0) return c.json({ error: "NO_FILE_CONTENT" }, 404);
    const zip = zipStored(collected);
    return new Response(zip, {
      headers: {
        "content-type": "application/zip",
        "content-disposition": `attachment; filename="skteam-${id.slice(0, 8)}.zip"`,
      },
    });
  });

  // 6. Approval cards: ask first, act only after an approved card.
  app.post("/api/coding/approvals", async c => {
    const session = await requireMember(c);
    const body = await readBody(c);
    const workspaceId = text(body.workspaceId, 60);
    const action = text(body.action, 20) as ApprovalAction;
    const path = text(body.path, 400);
    const branch = text(body.branch, 100) || "main";
    if (!isUuid(workspaceId) || !["delete-file", "edit-env", "deploy", "commit-main"].includes(action)) {
      return c.json({ error: "INVALID_INPUT" }, 400);
    }
    const { repo } = await githubToken(session.client, session.user.id, workspaceId);
    if (!repo) return c.json({ error: "REPO_NOT_SELECTED" }, 409);
    const rule = approvalRequired({ action, path, branch });
    if (!rule.required) return c.json({ required: false, reason: rule.reason });
    const { data, error } = await session.client.from("coding_approvals").insert({
      owner_id: session.user.id, workspace_id: workspaceId, repo, action, path, branch, reason: rule.reason,
    }).select("id,action,path,branch,reason,status,repo,created_at").single();
    if (error || !data) return c.json({ error: "APPROVAL_CREATE_FAILED" }, 502);
    return c.json({ required: true, approval: data }, 201);
  });

  app.post("/api/coding/approvals/:id/decision", async c => {
    const session = await requireMember(c);
    const id = c.req.param("id");
    const body = await readBody(c);
    const decision = text(body.decision, 10);
    if (!isUuid(id) || !["approve", "reject"].includes(decision)) return c.json({ error: "INVALID_INPUT" }, 400);
    const { data, error } = await session.client.from("coding_approvals")
      .update({ status: decision === "approve" ? "approved" : "rejected", decided_at: new Date().toISOString() })
      .eq("id", id).eq("owner_id", session.user.id).eq("status", "pending")
      .select("id,status,action,path,branch").maybeSingle();
    if (error) return c.json({ error: "APPROVAL_UPDATE_FAILED" }, 502);
    if (!data) return c.json({ error: "APPROVAL_NOT_PENDING" }, 409);
    return c.json({ approval: data });
  });

  app.get("/api/coding/approvals", async c => {
    const session = await requireMember(c);
    const workspaceId = c.req.query("workspaceId") ?? "";
    if (!isUuid(workspaceId)) return c.json({ error: "INVALID_WORKSPACE" }, 400);
    const { data } = await session.client.from("coding_approvals")
      .select("id,action,path,branch,reason,status,repo,created_at,decided_at")
      .eq("owner_id", session.user.id).eq("workspace_id", workspaceId).eq("status", "pending")
      .order("created_at", { ascending: false });
    return c.json({ approvals: data ?? [] });
  });

  // 5. Editor save: commit on the working branch. A sensitive path needs a card first.
  app.post("/api/coding/save", async c => {
    const session = await requireMember(c);
    const body = await readBody(c);
    const workspaceId = text(body.workspaceId, 60);
    const path = text(body.path, 400);
    const branch = text(body.branch, 100);
    const content = typeof body.content === "string" ? body.content : "";
    const message = text(body.message, 200) || `AI.Skteam: update ${path}`;
    const approvalId = text(body.approvalId, 60);
    if (!isUuid(workspaceId) || !path || !branch) return c.json({ error: "INVALID_INPUT" }, 400);
    const { token, repo } = await githubToken(session.client, session.user.id, workspaceId);
    if (!token) return c.json({ error: "GITHUB_NOT_CONNECTED" }, 404);
    if (!repo) return c.json({ error: "REPO_NOT_SELECTED" }, 409);

    const rule = approvalRequired({ action: /^\.env(\.|$)/i.test(path) ? "edit-env" : "commit-main", path, branch });
    if (rule.required) {
      if (!isUuid(approvalId)) return c.json({ error: "NEED_APPROVAL", reason: rule.reason }, 428);
      const { data: approval } = await session.client.from("coding_approvals").select("id,status,path,branch")
        .eq("id", approvalId).eq("owner_id", session.user.id).maybeSingle();
      if (!approval || approval.status !== "approved") return c.json({ error: "APPROVAL_NOT_APPROVED" }, 403);
    }

    const result = await commitGithubFile(fetch, token, { fullName: repo, branch, path, content, message, testsPassed: true });
    if (!result.ok) return c.json({ error: "COMMIT_FAILED", detail: result.message }, 502);
    const saved = await readGithubFile(fetch, token, repo, path, branch);
    return c.json({ saved: saved.ok && saved.text === content, sha: result.sha, branch, path });
  });
}
