import type { SupabaseClient } from "@supabase/supabase-js";
import { runPromptForJob } from "./chat";
import { sendPushToOwner } from "./push/sendPush";

/**
 * A chat or coding request that runs in the Worker, not in the open page.
 *
 * The job row in `jobs` is the source of truth: `running` while it works, `completed` or `failed`
 * at the end. The steps live in `visible_steps`, so a member who closes the page and comes back
 * sees the whole log. A push goes out when the job ends.
 */

export const JOB_KEEP_DAYS = 7;
/** At most this many steps are kept: the panel shows the last ones and the row stays small. */
const MAX_STEPS = 400;

export type JobCategory = "chat" | "coding";

export function appendStep(steps: unknown, line: string): string[] {
  const list = Array.isArray(steps) ? steps.filter((item): item is string => typeof item === "string") : [];
  const next = [...list, line];
  return next.length > MAX_STEPS ? next.slice(next.length - MAX_STEPS) : next;
}

/** A short, safe line for the log: no newlines, no more than 500 characters. */
export function stepLine(text: string): string {
  return text.replace(/\s+/g, " ").trim().slice(0, 500);
}

async function saveSteps(svc: SupabaseClient, jobId: string, steps: string[], status?: string) {
  const patch: Record<string, unknown> = { visible_steps: steps };
  if (status) patch.status = status;
  if (status === "completed" || status === "failed") patch.finished_at = new Date().toISOString();
  await svc.from("jobs").update(patch).eq("id", jobId);
}

/** Runs one job to the end. Errors become a `failed` row with a clear last line. */
export async function runJob(input: {
  svc: SupabaseClient;
  jobId: string;
  ownerId: string;
  prompt: string;
  category: JobCategory;
}): Promise<void> {
  const { svc, jobId, ownerId, prompt, category } = input;
  let steps: string[] = [];
  const push = async (line: string, status?: string) => {
    steps = appendStep(steps, stepLine(line));
    await saveSteps(svc, jobId, steps, status);
  };
  await push("کار در سرور شروع شد.");
  try {
    const result = await runPromptForJob({ ownerId, prompt, category });
    const answer = result.text.trim();
    for (const line of answer.split(/\n+/).slice(0, 60)) if (line.trim()) steps = appendStep(steps, stepLine(line));
    steps = appendStep(steps, `پایان کار · ${result.model} · ${result.latencyMs}ms`);
    await saveSteps(svc, jobId, steps, "completed");
    void sendPushToOwner(svc, ownerId, { title: "کار تمام شد", body: "پاسخ آماده است. برای دیدن نتیجه پنل را باز کن.", tag: `job-${jobId}`, jobId });
  } catch (error) {
    const code = error instanceof Error ? error.message.slice(0, 80) : "JOB_FAILED";
    steps = appendStep(steps, `خطا: ${code}`);
    await saveSteps(svc, jobId, steps, "failed");
    void sendPushToOwner(svc, ownerId, { title: "کار خطا داد", body: "اجرا کامل نشد. برای دیدن دلیل پنل را باز کن.", tag: `job-${jobId}`, jobId });
  }
}

/** Removes old finished jobs. Called by the cron trigger; bounded so it stays quick. */
export async function cleanupOldJobs(svc: SupabaseClient): Promise<number> {
  const cutoff = new Date(Date.now() - JOB_KEEP_DAYS * 24 * 3600 * 1000).toISOString();
  const { data } = await svc
    .from("jobs")
    .select("id")
    .in("status", ["completed", "failed", "cancelled"])
    .lt("finished_at", cutoff)
    .limit(200);
  const ids = (data ?? []).map(row => String((row as { id: string }).id));
  if (ids.length === 0) return 0;
  await svc.from("jobs").delete().in("id", ids);
  return ids.length;
}
