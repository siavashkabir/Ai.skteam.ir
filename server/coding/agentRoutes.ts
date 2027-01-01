import type { Hono } from "hono";
import type { AppEnv } from "../env";
import { isUuid, readBody, requireMember } from "../lib/api";
import { decryptSecret } from "../providerSecrets";
import { deleteGithubFile, ensureGithubBranch, splitRepo } from "../integrations/github";
import { agentReasonFa, diffLines, type AgentStep } from "./agent";
import { runCodingAgent } from "./agentLoop";
import { askCodingModel, type ModelAnswer } from "./model";
import { runPromptForJob } from "../chat";
import {
  approvalRequired, deleteFileGate, dispatchFailure, dispatchRun, ensureRunWorkflow, getRun, getRunLines,
  latestRun, repoInfo,
} from "./githubRunner";
import { buildPreviewDocument, type PreviewReport } from "./workspace";
import { findWorkspace, listFiles, readAllFiles, readWorkspaceFile, writeWorkspaceFile } from "./workspaceStore";

const integrationAad = (id: string, ownerId: string, workspaceId: string, provider: string) =>
  `sk|workspace_integrations|${id}|${ownerId}|${workspaceId}|${provider}`;

const text = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");

type Ctx = Awaited<ReturnType<typeof requireMember>>["client"];

async function github(client: Ctx, ownerId: string, workspaceId: string) {
  const { data } = await client.from("workspace_integrations")
    .select("id,config,encrypted_secret")
    .eq("owner_id", ownerId).eq("workspace_id", workspaceId).eq("provider", "github").eq("label", "github")
    .maybeSingle();
  if (!data?.encrypted_secret) return { token: "", repo: "" };
  const token = await decryptSecret(String(data.encrypted_secret), integrationAad(String(data.id), ownerId, workspaceId, "github"));
  return { token: token ?? "", repo: ((data.config ?? {}) as { repo?: string }).repo ?? "" };
}

/** The coding category of the panel is the one source of the model: same chain, keys and fallbacks. */
function askCoding(ownerId: string, prompt: string): Promise<ModelAnswer> {
  return askCodingModel(input => runPromptForJob(input), ownerId, prompt);
}

/**
 * Runs one terminal command on the member's own GitHub runner and returns the real output.
 * Without a connected repository the member gets one clear sentence instead of a fake success.
 */
async function runCommandInRepo(input: {
  token: string; repo: string; branch: string; command: string; isCancelled: () => Promise<boolean>;
}): Promise<{ ok: boolean; output: string }> {
  if (!input.token || !input.repo || !splitRepo(input.repo)) {
    return { ok: false, output: "برای اجرای دستور ترمینال اول گیت‌هاب را وصل کن و یک مخزن انتخاب کن. تغییر فایل‌ها در ورک‌اسپیس ذخیره شد." };
  }
  const info = await repoInfo(fetch, input.token, input.repo);
  const defaultBranch = info.ok ? info.defaultBranch : "main";
  const ensured = await ensureGithubBranch(fetch, input.token, input.repo, input.branch, defaultBranch);
  if (!ensured.ok) return { ok: false, output: `ساخت شاخهٔ ${input.branch} انجام نشد: ${ensured.message}` };
  const workflow = await ensureRunWorkflow(fetch, input.token, input.repo, defaultBranch);
  if (!workflow.ok) return { ok: false, output: `ورک‌فلوی اجرا ساخته نشد: ${workflow.message}` };
  const dispatched = await dispatchRun(fetch, input.token, input.repo, input.command, input.branch, defaultBranch);
  if (!dispatched.ok) return { ok: false, output: dispatchFailure(dispatched, input.branch).detail };

  let runId: number | null = null;
  for (let attempt = 0; attempt < 4 && !runId; attempt += 1) {
    if (attempt) await new Promise(resolve => setTimeout(resolve, 1000));
    const latest = await latestRun(fetch, input.token, input.repo, input.branch);
    runId = latest.run?.id ?? null;
  }
  if (!runId) return { ok: false, output: "اجرای دستور در گیت‌هاب پیدا نشد؛ دسترسی Actions توکن را بررسی کن." };

  for (let attempt = 0; attempt < 15; attempt += 1) {
    await new Promise(resolve => setTimeout(resolve, 3000));
    if (await input.isCancelled()) {
      const cancelled = await fetch(`https://api.github.com/repos/${input.repo}/actions/runs/${runId}/cancel`, {
        method: "POST",
        headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${input.token}`, "User-Agent": "Ai.Skteam-Agent" },
      }).catch(() => null);
      void cancelled;
      return { ok: false, output: "دستور به‌خاطر توقف کار لغو شد." };
    }
    const state = await getRun(fetch, input.token, input.repo, runId);
    if (!state.ok || !state.run) continue;
    if (state.run.status === "completed") {
      const lines = await getRunLines(fetch, input.token, input.repo, runId);
      const output = lines.ok && lines.lines.length > 0 ? lines.lines.join("\n") : `(بدون خروجی) · نتیجه: ${state.run.conclusion ?? "نامشخص"}`;
      return { ok: state.run.conclusion === "success", output };
    }
  }
  return { ok: false, output: "زمان اجرای دستور تمام شد و خروجی کامل نیامد. دستور را کوتاه‌تر کن یا دوباره اجرا کن." };
}

const RUN_FIELDS = "id,status,reason,summary,model,steps,edits,preview,pr_url,request,branch,repo,created_at,updated_at";

/** A clear Persian sentence for a finished run, taken from its own steps. */
function runDetailFa(row: { status: string; reason?: string | null; summary?: string | null; steps?: unknown }): string {
  const status = String(row.status);
  if (status === "green") return String(row.summary ?? "").trim() || agentReasonFa("DONE");
  if (status === "cancelled") return agentReasonFa("CANCELLED");
  if (status === "running") return "";
  const steps = (row.steps ?? []) as AgentStep[];
  const failed = [...steps].reverse().find(step => step.status === "failed");
  if (failed?.detail) return failed.detail;
  if (row.reason) return agentReasonFa(String(row.reason));
  return "عامل متوقف شد.";
}

export function registerCodingAgentRoutes(app: Hono<AppEnv>): void {
  // Start the agent on the member's own stored workspace. The row exists at once, so a refresh
  // still shows the steps and the work continues in the background.
  app.post("/api/coding/agent", async c => {
    const session = await requireMember(c);
    const body = await readBody(c);
    const workspaceId = text(body.workspaceId, 60);
    const request = text(body.request, 2_000);
    const branch = text(body.branch, 100) || "skteam/agent";
    if (!isUuid(workspaceId) || !request) return c.json({ error: "INVALID_INPUT" }, 400);
    const workspace = await findWorkspace(session.client, session.user.id, workspaceId);
    if (!workspace) return c.json({ error: "WORKSPACE_NOT_FOUND", detailFa: "این ورک‌اسپیس مال تو نیست یا پیدا نشد." }, 404);
    if (/^main$/i.test(branch)) return c.json({ error: "MAIN_LOCKED", detailFa: "عامل روی main کار نمی‌کند؛ شاخهٔ کاری بده." }, 403);
    const gh = await github(session.client, session.user.id, workspaceId);
    const repo = gh.repo || "workspace";
    const ownerId = session.user.id;

    const { data: run, error } = await session.client.from("coding_agent_runs").insert({
      owner_id: ownerId, workspace_id: workspaceId, repo, branch, request,
      status: "running", steps: [], preview: {},
    }).select("id").single();
    if (error || !run) return c.json({ error: "AGENT_SAVE_FAILED" }, 502);
    const runId = String(run.id);

    const record = async (step: Omit<AgentStep, "at">) => {
      const { data: current } = await session.client.from("coding_agent_runs").select("steps").eq("id", runId).maybeSingle();
      const steps = [...((current?.steps ?? []) as AgentStep[]), { ...step, at: new Date().toISOString() }];
      await session.client.from("coding_agent_runs").update({ steps, updated_at: new Date().toISOString() }).eq("id", runId);
    };
    const isCancelled = async () => {
      const { data } = await session.client.from("coding_agent_runs").select("status").eq("id", runId).maybeSingle();
      return (data as { status?: string } | null)?.status === "cancelled";
    };

    // Opens the preview in the member's panel and waits a short while for what the panel saw.
    const preview = async (path?: string): Promise<{ report: PreviewReport; entry?: string }> => {
      const reportId = crypto.randomUUID();
      const files = await readAllFiles(session.client, ownerId, workspaceId);
      const previewDoc = buildPreviewDocument(files, { entry: path, reportId });
      if (!previewDoc.ok) {
        return { report: { opened: false, consoleErrors: [], reasonFa: previewDoc.detailFa } };
      }
      await session.client.from("coding_agent_runs").update({
        preview: { id: reportId, path: path ?? null, entry: previewDoc.entry, at: new Date().toISOString() },
        updated_at: new Date().toISOString(),
      }).eq("id", runId);
      for (let attempt = 0; attempt < 25; attempt += 1) {
        await new Promise(resolve => setTimeout(resolve, 800));
        const { data } = await session.client.from("coding_agent_runs").select("preview").eq("id", runId).maybeSingle();
        const stored = ((data as { preview?: { id?: string; report?: PreviewReport } } | null)?.preview) ?? {};
        if (stored.id === reportId && stored.report) return { report: stored.report, entry: previewDoc.entry };
        if (await isCancelled()) {
          return { report: { opened: false, consoleErrors: [], reasonFa: "کار متوقف شد و پیش‌نمایش باز نشد." }, entry: previewDoc.entry };
        }
      }
      return {
        report: { opened: false, consoleErrors: [], timedOut: true, reasonFa: "پیش‌نمایش در پنل باز نشد؛ صفحه را ندیدی. ادعای «درست شد» نکن." },
        entry: previewDoc.entry,
      };
    };

    const edits: Array<{ path: string; diff: ReturnType<typeof diffLines> }> = [];

    const work = async () => {
      let status = "failed";
      let reason = "AGENT_ERROR";
      let summary = "";
      let model: string | null = null;
      try {
        const result = await runCodingAgent({
          listFiles: async () => (await listFiles(session.client, ownerId, workspaceId)).map(file => ({ path: file.path, size: file.size })),
          readFile: async path => {
            const file = await readWorkspaceFile(session.client, ownerId, workspaceId, path);
            return file ? { ok: true, content: file.content } : { ok: false, content: "", message: "فایل در ورک‌اسپیس نیست." };
          },
          writeFile: async (path, content) => {
            const previous = await readWorkspaceFile(session.client, ownerId, workspaceId, path);
            const saved = await writeWorkspaceFile(session.client, ownerId, workspaceId, { path, content, reason: "agent" });
            if (!saved.ok) return { ok: false, message: saved.detailFa };
            edits.push({ path, diff: diffLines(previous?.content ?? "", content) });
            return { ok: true, version: saved.version.version };
          },
          runCommand: command => runCommandInRepo({ token: gh.token, repo: gh.repo, branch, command, isCancelled }),
          preview,
          askModel: prompt => askCoding(ownerId, prompt),
          record,
          isCancelled,
        }, { request });
        status = result.status === "green" ? "green" : result.status === "cancelled" ? "cancelled" : "failed";
        reason = result.reason;
        summary = result.summary;
        model = result.model ?? null;
      } catch (error) {
        reason = "AGENT_ERROR";
        await record({
          key: "stop", title: "توقف",
          detail: `خطای غیرمنتظره در عامل رخ داد: ${error instanceof Error ? error.message.slice(0, 160) : "خطای نامشخص"}`,
          status: "failed",
        });
      }
      // A stop from the member always wins: late work must not turn "cancelled" back to running/failed.
      const cancelled = await isCancelled();
      if (cancelled) { status = "cancelled"; reason = "CANCELLED"; summary = ""; }
      await session.client.from("coding_agent_runs").update({
        status, reason, summary: summary || null, model, pr_url: null, edits,
        updated_at: new Date().toISOString(),
      }).eq("id", runId);
      // detailFa is derived from the saved steps by GET /api/coding/agent/:id.
    };

    try {
      c.executionCtx.waitUntil(work());
    } catch {
      await work();
    }
    return c.json({ run: { id: runId, status: "running", branch, repo, model: null } }, 202);
  });

  // Steps survive a refresh: read them back from the table with a clear Persian result sentence.
  app.get("/api/coding/agent/:id", async c => {
    const session = await requireMember(c);
    const id = c.req.param("id");
    if (!isUuid(id)) return c.json({ error: "INVALID_RUN" }, 400);
    const { data } = await session.client.from("coding_agent_runs")
      .select(RUN_FIELDS)
      .eq("id", id).eq("owner_id", session.user.id).maybeSingle();
    if (!data) return c.json({ error: "RUN_NOT_FOUND" }, 404);
    const row = data as { status: string; reason?: string | null; summary?: string | null; steps?: unknown };
    return c.json({ run: { ...data, detailFa: runDetailFa(row) } });
  });

  // The panel posts what the live preview iframe really saw: console errors, title and visible text.
  app.post("/api/coding/agent/:id/preview-report", async c => {
    const session = await requireMember(c);
    const id = c.req.param("id");
    const body = await readBody(c);
    const reportId = text(body.reportId, 80);
    if (!isUuid(id) || !reportId) return c.json({ error: "INVALID_INPUT" }, 400);
    const { data } = await session.client.from("coding_agent_runs")
      .select("id,preview").eq("id", id).eq("owner_id", session.user.id).maybeSingle();
    if (!data) return c.json({ error: "RUN_NOT_FOUND" }, 404);
    const previewRow = ((data as { preview?: { id?: string; entry?: string; path?: string | null } }).preview) ?? {};
    if (previewRow.id !== reportId) return c.json({ error: "PREVIEW_NOT_REQUESTED" }, 409);
    const consoleErrors = Array.isArray(body.consoleErrors)
      ? body.consoleErrors.filter((item: unknown) => typeof item === "string").slice(0, 20).map((item: string) => item.slice(0, 300))
      : [];
    const report: PreviewReport = {
      opened: body.opened === true,
      consoleErrors,
      title: text(body.title, 200),
      text: text(body.text, 4_000),
    };
    await session.client.from("coding_agent_runs").update({
      preview: { ...previewRow, report, at: new Date().toISOString() },
      updated_at: new Date().toISOString(),
    }).eq("id", id);
    return c.json({ saved: true });
  });

  // Stop one run: the member sees "stopped" at once, and the loop stops before its next step.
  app.post("/api/coding/agent/:id/stop", async c => {
    const session = await requireMember(c);
    const id = c.req.param("id");
    if (!isUuid(id)) return c.json({ error: "INVALID_RUN" }, 400);
    const { data } = await session.client.from("coding_agent_runs")
      .update({ status: "cancelled", reason: "CANCELLED", updated_at: new Date().toISOString() })
      .eq("id", id).eq("owner_id", session.user.id)
      .select("id,status").maybeSingle();
    if (!data) return c.json({ error: "RUN_NOT_FOUND" }, 404);
    return c.json({ run: data });
  });

  app.get("/api/coding/agent", async c => {
    const session = await requireMember(c);
    const workspaceId = c.req.query("workspaceId") ?? "";
    if (!isUuid(workspaceId)) return c.json({ error: "INVALID_WORKSPACE" }, 400);
    const { data } = await session.client.from("coding_agent_runs")
      .select("id,status,reason,summary,model,pr_url,request,branch,created_at")
      .eq("owner_id", session.user.id).eq("workspace_id", workspaceId)
      .order("created_at", { ascending: false }).limit(10);
    return c.json({ runs: data ?? [] });
  });

  // A real model probe on the panel's coding category: does the coding model answer at all?
  app.post("/api/coding/agent/model", async c => {
    const session = await requireMember(c);
    const answer = await askCoding(session.user.id, "Reply with only: {\"tool\":\"list_files\"}");
    return c.json({
      configured: answer.via !== "none" && answer.reason !== "MODEL_NOT_CONFIGURED" && answer.reason !== "AI_NOT_CONFIGURED",
      via: answer.via,
      model: answer.model ?? null,
      ok: answer.ok,
      reason: answer.reason,
      detailFa: answer.detailFa ?? null,
      text: answer.text.slice(0, 500),
    }, answer.ok ? 200 : 503);
  });

  // Delete a file only with an approved card.
  app.delete("/api/coding/file", async c => {
    const session = await requireMember(c);
    const body = await readBody(c);
    const workspaceId = text(body.workspaceId, 60);
    const path = text(body.path, 400);
    const branch = text(body.branch, 100) || "skteam/work";
    const approvalId = text(body.approvalId, 60);
    if (!isUuid(workspaceId)) return c.json({ error: "INVALID_WORKSPACE" }, 400);
    let approval: { status: string } | null = null;
    if (isUuid(approvalId)) {
      const { data } = await session.client.from("coding_approvals").select("status,path,branch")
        .eq("id", approvalId).eq("owner_id", session.user.id).maybeSingle();
      if (data && data.path === path) approval = { status: String(data.status) };
    }
    const gate = deleteFileGate({ path, branch, approval });
    if (!gate.ok) return c.json({ error: gate.error }, gate.code as 400 | 403 | 428);
    const { token, repo } = await github(session.client, session.user.id, workspaceId);
    if (!token) return c.json({ error: "GITHUB_NOT_CONNECTED" }, 404);
    if (!repo || !splitRepo(repo)) return c.json({ error: "REPO_NOT_SELECTED" }, 409);
    const result = await deleteGithubFile(fetch, token, { fullName: repo, branch, path, message: `AI.Skteam: delete ${path}` });
    if (!result.ok) return c.json({ error: "DELETE_FAILED", detail: result.message }, 502);
    return c.json({ deleted: true, path, branch });
  });
}
