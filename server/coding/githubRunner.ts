/**
 * GitHub Actions is the runner. No extra server, no sandbox: the member's own token
 * starts a workflow_dispatch run in the member's own repo, and the routes only read it.
 */
import type { Fetcher } from "../integrations/github";
import { splitRepo } from "../integrations/github";

const API = "https://api.github.com";
export const RUN_WORKFLOW_PATH = ".github/workflows/skteam-run.yml";

export const RUN_WORKFLOW = `name: skteam-run
on:
  workflow_dispatch:
    inputs:
      command:
        description: Command to run
        required: true
      branch:
        description: Branch to check out
        required: false
        default: main
permissions:
  contents: read
jobs:
  run:
    runs-on: ubuntu-latest
    timeout-minutes: 20
    steps:
      - uses: actions/checkout@v4
        with:
          ref: \${{ inputs.branch }}
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - name: Install
        run: |
          if [ -f package.json ]; then
            if [ -f package-lock.json ]; then npm ci; else npm install --no-audit --no-fund; fi
          fi
          if [ -f requirements.txt ]; then python3 -m pip install -q -r requirements.txt; fi
      - name: Command
        run: \${{ inputs.command }}
`;

function headers(token: string): Record<string, string> {
  return {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${token}`,
    "User-Agent": "Ai.Skteam-Runner",
    "X-GitHub-Api-Version": "2022-11-28",
    "Content-Type": "application/json",
  };
}

async function call<T>(fetcher: Fetcher, token: string, path: string, init: RequestInit = {}) {
  const response = await fetcher(`${API}${path}`, { ...init, headers: { ...headers(token), ...(init.headers as Record<string, string> | undefined) } });
  const text = await response.text();
  let data: T | null = null;
  try { data = text ? JSON.parse(text) as T : null; } catch { data = null; }
  return { ok: response.ok, status: response.status, data, message: (data as { message?: string } | null)?.message ?? "" };
}

const repoPath = (fullName: string) => {
  const parts = splitRepo(fullName);
  return parts ? `/repos/${parts.owner}/${parts.repo}` : "";
};

/** The repository default branch, so main is never assumed to be the only base branch. */
export async function repoInfo(fetcher: Fetcher, token: string, fullName: string): Promise<{ ok: boolean; defaultBranch: string; message: string }> {
  const base = repoPath(fullName);
  if (!base) return { ok: false, defaultBranch: "main", message: "INVALID_REPO" };
  const result = await call<{ default_branch?: string }>(fetcher, token, base);
  return {
    ok: result.ok,
    defaultBranch: result.ok && result.data?.default_branch ? result.data.default_branch : "main",
    message: result.ok ? "REPO_INFO" : result.message || `GITHUB_${result.status}`,
  };
}

/** Puts the workflow in the repo when it is missing. Returns whether a new file was written. */
export async function ensureRunWorkflow(
  fetcher: Fetcher, token: string, fullName: string, baseBranch = "main",
): Promise<{ ok: boolean; created: boolean; message: string }> {
  const base = repoPath(fullName);
  if (!base) return { ok: false, created: false, message: "INVALID_REPO" };
  // GitHub only dispatches a workflow that lives on the default branch, so it goes there.
  const existing = await call<{ sha?: string }>(fetcher, token, `${base}/contents/${RUN_WORKFLOW_PATH}?ref=${encodeURIComponent(baseBranch)}`);
  if (existing.ok) return { ok: true, created: false, message: "WORKFLOW_PRESENT" };
  if (existing.status !== 404) return { ok: false, created: false, message: existing.message || `GITHUB_${existing.status}` };
  const created = await call(fetcher, token, `${base}/contents/${RUN_WORKFLOW_PATH}`, {
    method: "PUT",
    body: JSON.stringify({
      message: "AI.Skteam: add skteam-run workflow",
      content: Buffer.from(RUN_WORKFLOW, "utf8").toString("base64"),
      branch: baseBranch,
    }),
  });
  return { ok: created.ok, created: created.ok, message: created.ok ? "WORKFLOW_CREATED" : created.message || `GITHUB_${created.status}` };
}

export async function dispatchRun(
  fetcher: Fetcher, token: string, fullName: string, command: string, branch: string, ref = "main",
): Promise<{ ok: boolean; message: string; status: number }> {
  const base = repoPath(fullName);
  if (!base) return { ok: false, message: "INVALID_REPO", status: 0 };
  // The workflow file lives on the default branch. Dispatch from it and let the workflow check
  // out `inputs.branch`, so a new working branch never causes a 404 from GitHub.
  const result = await call(fetcher, token, `${base}/actions/workflows/skteam-run.yml/dispatches`, {
    method: "POST",
    body: JSON.stringify({ ref: ref || "main", inputs: { command, branch } }),
  });
  return { ok: result.ok || result.status === 204, message: result.ok ? "DISPATCHED" : result.message || `GITHUB_${result.status}`, status: result.status };
}

export type DispatchFailure = { error: string; detail: string; status: 403 | 404 | 502 };

/** Turns a GitHub dispatch error into a clear Persian message the member can act on. */
export function dispatchFailure(result: { status: number; message: string }, branch: string): DispatchFailure {
  const raw = String(result.message ?? "");
  if (result.status === 403 || /not accessible|forbidden|permission/i.test(raw)) {
    return {
      error: "GITHUB_ACTIONS_PERMISSION",
      detail: "توکن گیت‌هاب به دسترسی Actions: Read and write نیاز دارد. توکن را در GitHub ویرایش کن، دسترسی Actions را روی Read and write بگذار و دوباره وصل کن.",
      status: 403,
    };
  }
  if (result.status === 404 || /not found/i.test(raw)) {
    return {
      error: "DISPATCH_FAILED",
      detail: `ورک‌فلو skteam-run روی شاخهٔ اصلی پیدا نشد یا شاخهٔ ${branch} وجود ندارد. ورک‌فلو را در GitHub بررسی کن و دوباره تلاش کن.`,
      status: 404,
    };
  }
  return {
    error: "DISPATCH_FAILED",
    detail: `ارسال اجرا به GitHub انجام نشد (${raw || `HTTP ${result.status}`}). دسترسی Actions: Read and write توکن را بررسی کن.`,
    status: 502,
  };
}

export type RunState = {
  id: number;
  status: string;
  conclusion: string | null;
  createdAt: string | null;
  startedAt: string | null;
  updatedAt: string | null;
  htmlUrl: string;
  headBranch: string | null;
};

type RawRun = { id?: number; status?: string; conclusion?: string | null; created_at?: string; run_started_at?: string; updated_at?: string; html_url?: string; head_branch?: string };

function toRun(row: RawRun | null): RunState | null {
  if (!row?.id) return null;
  return {
    id: row.id,
    status: String(row.status ?? "queued"),
    conclusion: row.conclusion ?? null,
    createdAt: row.created_at ?? null,
    startedAt: row.run_started_at ?? null,
    updatedAt: row.updated_at ?? null,
    htmlUrl: row.html_url ?? "",
    headBranch: row.head_branch ?? null,
  };
}

/** The newest dispatch run, used once after a dispatch to learn its id. */
export async function latestRun(fetcher: Fetcher, token: string, fullName: string, branch?: string): Promise<{ ok: boolean; run: RunState | null; message: string }> {
  const base = repoPath(fullName);
  if (!base) return { ok: false, run: null, message: "INVALID_REPO" };
  const result = await call<{ workflow_runs?: RawRun[] }>(fetcher, token, `${base}/actions/runs?event=workflow_dispatch&per_page=10`);
  const rows = result.data?.workflow_runs ?? [];
  const picked = branch ? rows.find(row => row.head_branch === branch) ?? rows[0] : rows[0];
  const run = toRun(picked ?? null);
  return { ok: result.ok, run, message: result.ok ? "RUN_FOUND" : result.message || `GITHUB_${result.status}` };
}

export async function getRun(fetcher: Fetcher, token: string, fullName: string, runId: number): Promise<{ ok: boolean; run: RunState | null; message: string }> {
  const base = repoPath(fullName);
  if (!base) return { ok: false, run: null, message: "INVALID_REPO" };
  const result = await call<RawRun>(fetcher, token, `${base}/actions/runs/${runId}`);
  return { ok: result.ok, run: toRun(result.data), message: result.ok ? "RUN_FOUND" : result.message || `GITHUB_${result.status}` };
}

/** Line by line output: the steps of each job, with status and conclusion. */
export async function getRunLines(fetcher: Fetcher, token: string, fullName: string, runId: number): Promise<{ ok: boolean; lines: string[]; message: string }> {
  const base = repoPath(fullName);
  if (!base) return { ok: false, lines: [], message: "INVALID_REPO" };
  const result = await call<{ jobs?: Array<{ name?: string; status?: string; conclusion?: string | null; steps?: Array<{ number?: number; name?: string; status?: string; conclusion?: string | null }> }> }>(
    fetcher, token, `${base}/actions/runs/${runId}/jobs`,
  );
  if (!result.ok) return { ok: false, lines: [], message: result.message || `GITHUB_${result.status}` };
  const lines: string[] = [];
  for (const job of result.data?.jobs ?? []) {
    lines.push(`[${job.status ?? "?"}${job.conclusion ? `/${job.conclusion}` : ""}] ${job.name ?? "job"}`);
    for (const step of job.steps ?? []) {
      const mark = step.conclusion === "success" ? "✓" : step.conclusion ? `✗(${step.conclusion})` : "…";
      lines.push(`  ${mark} ${step.name ?? "step"}`);
    }
  }
  return { ok: true, lines, message: "RUN_LINES" };
}

export async function cancelRun(fetcher: Fetcher, token: string, fullName: string, runId: number): Promise<{ ok: boolean; message: string }> {
  const base = repoPath(fullName);
  if (!base) return { ok: false, message: "INVALID_REPO" };
  const result = await call(fetcher, token, `${base}/actions/runs/${runId}/cancel`, { method: "POST" });
  return { ok: result.ok || result.status === 202, message: result.ok ? "CANCEL_REQUESTED" : result.message || `GITHUB_${result.status}` };
}

/** Files that differ between two branches, for the download list. */
export async function compareFiles(fetcher: Fetcher, token: string, fullName: string, baseBranch: string, headBranch: string) {
  const base = repoPath(fullName);
  if (!base) return { ok: false, files: [] as Array<{ path: string; status: string }>, message: "INVALID_REPO" };
  const result = await call<{ files?: Array<{ filename?: string; status?: string }> }>(
    fetcher, token, `${base}/compare/${encodeURIComponent(baseBranch)}...${encodeURIComponent(headBranch)}`,
  );
  const files = (result.data?.files ?? []).map(row => ({ path: String(row.filename ?? ""), status: String(row.status ?? "modified") })).filter(row => row.path);
  return { ok: result.ok, files, message: result.ok ? "COMPARE_OK" : result.message || `GITHUB_${result.status}` };
}

export type ApprovalAction = "delete-file" | "edit-env" | "deploy" | "commit-main";

/** Which actions need a card before anything happens. */
export function approvalRequired(input: { action: ApprovalAction; path?: string; branch?: string }): { required: boolean; reason: string } {
  if (input.action === "delete-file") return { required: true, reason: "DELETE" };
  if (input.action === "edit-env") return { required: true, reason: "ENV" };
  if (input.action === "deploy") return { required: true, reason: "DEPLOY" };
  if (/^\.env(\.|$)/i.test(input.path ?? "")) return { required: true, reason: "ENV" };
  if (/^(main|master)$/i.test(input.branch ?? "")) return { required: true, reason: "MAIN" };
  return { required: false, reason: "NONE" };
}

/** Delete needs an approved card: 428 when there is none, 403 when it was rejected. */
export function deleteFileGate(input: { path: string; branch: string; approval: { status: string } | null }): { ok: boolean; code: number; error?: string } {
  if (!input.path.trim()) return { ok: false, code: 400, error: "PATH_REQUIRED" };
  if (!input.approval) return { ok: false, code: 428, error: "NEED_APPROVAL" };
  if (input.approval.status === "rejected") return { ok: false, code: 403, error: "APPROVAL_REJECTED" };
  if (input.approval.status !== "approved") return { ok: false, code: 428, error: "NEED_APPROVAL" };
  return { ok: true, code: 200 };
}

/** A small ZIP (stored, no compression) so the browser can download the changed files. */
const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

export function zipStored(files: Array<{ path: string; content: string }>): Uint8Array {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const file of files) {
    const name = encoder.encode(file.path);
    const data = encoder.encode(file.content);
    const crc = crc32(data);
    const local = new Uint8Array(30 + name.length);
    const view = new DataView(local.buffer);
    view.setUint32(0, 0x04034b50, true);
    view.setUint16(4, 20, true);
    view.setUint16(6, 0x0800, true);
    view.setUint16(8, 0, true);
    view.setUint16(10, 0, true);
    view.setUint16(12, 0, true);
    view.setUint32(14, crc, true);
    view.setUint32(18, data.length, true);
    view.setUint32(22, data.length, true);
    view.setUint16(26, name.length, true);
    local.set(name, 30);
    chunks.push(local, data);
    const entry = new Uint8Array(46 + name.length);
    const entryView = new DataView(entry.buffer);
    entryView.setUint32(0, 0x02014b50, true);
    entryView.setUint16(4, 20, true);
    entryView.setUint16(6, 20, true);
    entryView.setUint16(8, 0x0800, true);
    entryView.setUint32(16, crc, true);
    entryView.setUint32(20, data.length, true);
    entryView.setUint32(24, data.length, true);
    entryView.setUint16(28, name.length, true);
    entryView.setUint32(42, offset, true);
    entry.set(name, 46);
    central.push(entry);
    offset += local.length + data.length;
  }
  const centralSize = central.reduce((sum, chunk) => sum + chunk.length, 0);
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, files.length, true);
  endView.setUint16(10, files.length, true);
  endView.setUint32(12, centralSize, true);
  endView.setUint32(16, offset, true);
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0) + centralSize + 22;
  const output = new Uint8Array(total);
  let cursor = 0;
  for (const chunk of [...chunks, ...central, end]) { output.set(chunk, cursor); cursor += chunk.length; }
  return output;
}
