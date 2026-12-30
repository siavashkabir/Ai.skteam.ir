import type { Hono } from "hono";
import type { AppEnv } from "../env";
import { env } from "../env";
import { isUuid, readBody, requireMember } from "../lib/api";
import { decryptSecret } from "../providerSecrets";
import {
  commitGithubFile, createGithubPull, deleteGithubFile, ensureGithubBranch, readGithubFile, readGithubTree, splitRepo,
} from "../integrations/github";
import { agentReasonFa, executeAgent, type AgentStep } from "./agent";
import { loadFiles, pickFiles } from "./filePick";
import { approvalRequired, deleteFileGate, dispatchFailure, dispatchRun, ensureRunWorkflow, getRun, latestRun, repoInfo } from "./githubRunner";
import { detectTestPlan, NO_TESTS_FA, TEST_TIMEOUT_FA } from "./testPlan";
import { AGENT_MODEL, askModel } from "./model";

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

/** The model: Workers AI binding first, panel AI settings second. */
function askWithEnv(prompt: string) {
  return askModel({
    ai: env.AI,
    baseUrl: env.SK_AI_BASE_URL,
    apiKey: env.SK_AI_API_KEY,
    model: env.SK_AI_MODEL,
  }, prompt);
}

const RUN_STATES = new Set(["completed"]);

/** Reads the branch tree, finds the real test command and runs it through GitHub Actions. */
async function runTestsInRepo(
  token: string, repo: string, branch: string, defaultBranch: string,
): Promise<{ status: "green" | "red" | "unknown" | "none"; detail: string }> {
  const tree = await readGithubTree(fetch, token, repo, branch);
  const treeResult = tree.ok ? tree : await readGithubTree(fetch, token, repo, defaultBranch);
  if (!treeResult.ok) return { status: "unknown", detail: `خواندن فایل‌های مخزن انجام نشد: ${treeResult.message || "GITHUB_TREE"}` };
  const paths = treeResult.entries.filter(entry => entry.type === "blob").map(entry => entry.path);
  const plan = await detectTestPlan({
    paths,
    readFile: async path => {
      const file = await readGithubFile(fetch, token, repo, path, branch);
      return { ok: file.ok, text: file.text };
    },
  });
  // No test script and no test file: this is "no tests", never a red test run.
  if (!plan.command) return { status: "none", detail: plan.reasonFa || NO_TESTS_FA };

  const workflow = await ensureRunWorkflow(fetch, token, repo, defaultBranch);
  if (!workflow.ok) return { status: "unknown", detail: workflow.message };
  const dispatched = await dispatchRun(fetch, token, repo, plan.command, branch, defaultBranch);
  if (!dispatched.ok) return { status: "unknown", detail: dispatchFailure(dispatched, branch).detail };
  let runId: number | null = null;
  for (let attempt = 0; attempt < 4 && !runId; attempt += 1) {
    if (attempt) await new Promise(resolve => setTimeout(resolve, 1000));
    const latest = await latestRun(fetch, token, repo, branch);
    runId = latest.run?.id ?? null;
  }
  if (!runId) return { status: "unknown", detail: "اجرای تست در گیت‌هاب پیدا نشد؛ دسترسی Actions توکن را بررسی کن." };
  for (let attempt = 0; attempt < 40; attempt += 1) {
    await new Promise(resolve => setTimeout(resolve, 3000));
    const state = await getRun(fetch, token, repo, runId);
    if (!state.ok || !state.run) continue;
    if (RUN_STATES.has(state.run.status)) {
      return state.run.conclusion === "success"
        ? { status: "green", detail: `تست سبز شد · ${plan.command}` }
        : { status: "red", detail: `تست قرمز شد · ${plan.command} · run ${runId} (${state.run.conclusion ?? "failed"})` };
    }
  }
  return { status: "unknown", detail: TEST_TIMEOUT_FA };
}

export function registerCodingAgentRoutes(app: Hono<AppEnv>): void {
  // Start the agent. The row exists at once, so a refresh still shows the steps.
  app.post("/api/coding/agent", async c => {
    const session = await requireMember(c);
    const body = await readBody(c);
    const workspaceId = text(body.workspaceId, 60);
    const request = text(body.request, 2_000);
    const branch = text(body.branch, 100) || "skteam/agent";
    if (!isUuid(workspaceId) || !request) return c.json({ error: "INVALID_INPUT" }, 400);
    const { token, repo } = await github(session.client, session.user.id, workspaceId);
    if (!token) return c.json({ error: "GITHUB_NOT_CONNECTED" }, 404);
    if (!repo) return c.json({ error: "REPO_NOT_SELECTED" }, 409);
    if (/^main$/i.test(branch)) return c.json({ error: "MAIN_LOCKED", detail: "عامل روی main کار نمی‌کند؛ شاخهٔ کاری بده." }, 403);

    const { data: run, error } = await session.client.from("coding_agent_runs").insert({
      owner_id: session.user.id, workspace_id: workspaceId, repo, branch, request,
      status: "running", steps: [],
    }).select("id").single();
    if (error || !run) return c.json({ error: "AGENT_SAVE_FAILED" }, 502);
    const runId = String(run.id);

    const record = async (step: Omit<AgentStep, "at">) => {
      const { data: current } = await session.client.from("coding_agent_runs").select("steps").eq("id", runId).maybeSingle();
      const steps = [...((current?.steps ?? []) as AgentStep[]), { ...step, at: new Date().toISOString() }];
      await session.client.from("coding_agent_runs").update({ steps, updated_at: new Date().toISOString() }).eq("id", runId);
    };

    const work = async () => {
      let status = "failed";
      let reason = "";
      let prUrl = "";
      let edits: unknown[] = [];
      try {
        // Use the repository's real default branch, never a hard-coded main.
        const info = await repoInfo(fetch, token, repo);
        const baseBranch = info.ok ? info.defaultBranch : "main";
        // A fresh working branch may not exist yet; create it from the default branch first.
        const ensured = await ensureGithubBranch(fetch, token, repo, branch, baseBranch);
        if (!ensured.ok) {
          await record({ key: "stop", title: "توقف", detail: `ساخت شاخهٔ ${branch} از ${baseBranch} انجام نشد: ${ensured.message}`, status: "failed" });
          throw new Error("BRANCH_CREATE_FAILED");
        }
        const tree = await readGithubTree(fetch, token, repo, branch);
        if (!tree.ok) {
          const fallback = await readGithubTree(fetch, token, repo, baseBranch);
          if (!fallback.ok) throw new Error(tree.message || "TREE_READ_FAILED");
          tree.entries = fallback.entries;
          tree.truncated = fallback.truncated;
        }
        const readPlan = async () => {
          const fresh = await readGithubTree(fetch, token, repo, branch);
          const current = fresh.ok ? fresh : tree;
          const paths = current.entries.filter(entry => entry.type === "blob").map(entry => entry.path);
          return detectTestPlan({
            paths,
            readFile: async path => {
              const file = await readGithubFile(fetch, token, repo, path, branch);
              return { ok: file.ok, text: file.text };
            },
          });
        };
        const result = await executeAgent({
          listFiles: async () => tree.entries,
          readFile: path => readGithubFile(fetch, token, repo, path, branch),
          askModel: askWithEnv,
          // Existing files need their current sha to be updated on the branch.
          writeFile: async input => {
            const current = await readGithubFile(fetch, token, repo, input.path, branch);
            const committed = await commitGithubFile(fetch, token, {
              fullName: repo, branch, path: input.path, content: input.content, message: input.message,
              sha: current.ok && current.sha ? current.sha : undefined, testsPassed: false,
            });
            return { ok: committed.ok, message: committed.message };
          },
          testPlan: readPlan,
          runTests: () => runTestsInRepo(token, repo, branch, baseBranch),
          createPull: async input => {
            const pull = await createGithubPull(fetch, token, { fullName: repo, head: input.branch, base: baseBranch, title: input.title, body: input.body });
            return { ok: pull.ok, url: pull.url };
          },
          needsApproval: path => approvalRequired({ action: "commit-main", path, branch }).required || /^\.env(\.|$)/i.test(path),
          record,
        }, {
          request,
          branch,
          pick: async entries => {
            const selected = pickFiles(entries, request).files;
            const loaded = await loadFiles(path => readGithubFile(fetch, token, repo, path, branch), selected);
            return loaded.files.map(file => file.path);
          },
        });
        status = result.status;
        reason = result.reason;
        prUrl = result.prUrl;
        edits = result.edits;
      } catch (error) {
        reason = error instanceof Error && error.message === "BRANCH_CREATE_FAILED" ? "BRANCH_CREATE_FAILED" : "AGENT_ERROR";
        if (reason === "AGENT_ERROR") {
          await record({ key: "stop", title: "توقف", detail: "خطای غیرمنتظره در عامل رخ داد؛ هیچ تغییری روی main انجام نشد.", status: "failed" });
        }
      }
      await session.client.from("coding_agent_runs").update({
        status, reason, pr_url: prUrl || null, edits, updated_at: new Date().toISOString(),
      }).eq("id", runId);
    };

    try {
      c.executionCtx.waitUntil(work());
    } catch {
      await work();
    }
    return c.json({ run: { id: runId, status: "running", branch, repo } }, 202);
  });

  // Steps survive a refresh: read them back from the table with a clear Persian result sentence.
  app.get("/api/coding/agent/:id", async c => {
    const session = await requireMember(c);
    const id = c.req.param("id");
    if (!isUuid(id)) return c.json({ error: "INVALID_RUN" }, 400);
    const { data } = await session.client.from("coding_agent_runs")
      .select("id,status,reason,steps,edits,pr_url,request,branch,repo,created_at,updated_at")
      .eq("id", id).eq("owner_id", session.user.id).maybeSingle();
    if (!data) return c.json({ error: "RUN_NOT_FOUND" }, 404);
    const steps = (data.steps ?? []) as AgentStep[];
    const stopStep = [...steps].reverse().find(step => step.key === "stop" || step.key === "approval");
    const reason = data.reason ? String(data.reason) : "";
    const detailFa = data.status === "green"
      ? agentReasonFa("GREEN")
      : stopStep?.detail || (reason ? agentReasonFa(reason) : null);
    return c.json({ run: { ...data, detailFa } });
  });

  // Stop one run: the member sees "stopped" at once, and no new step is added to the row.
  app.post("/api/coding/agent/:id/stop", async c => {
    const session = await requireMember(c);
    const id = c.req.param("id");
    if (!isUuid(id)) return c.json({ error: "INVALID_RUN" }, 400);
    const { data } = await session.client.from("coding_agent_runs")
      .update({ status: "cancelled", updated_at: new Date().toISOString() })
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
      .select("id,status,reason,pr_url,request,branch,created_at")
      .eq("owner_id", session.user.id).eq("workspace_id", workspaceId)
      .order("created_at", { ascending: false }).limit(10);
    return c.json({ runs: data ?? [] });
  });

  // A real model probe: does the agent model answer with a valid file block?
  app.post("/api/coding/agent/model", async c => {
    await requireMember(c);
    const answer = await askWithEnv("Reply only with this block: ===FILE: probe.txt===\nok\n===END===");
    return c.json({
      configured: answer.via !== "none",
      via: answer.via,
      model: env.SK_AI_MODEL?.trim() || AGENT_MODEL,
      ok: answer.ok,
      reason: answer.reason,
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
