import type { SupabaseClient } from "@supabase/supabase-js";
import type { AccountRow, ActionRow } from "./service";

export type StatusSummary = {
  generatedAt: string;
  account: { id: string; platform: string; username: string | null; status: string } | null;
  publishedPosts: Array<Record<string, unknown>>;
  publishedStories: Array<Record<string, unknown>>;
  drafts: Array<Record<string, unknown>>;
  unpublished: Array<Record<string, unknown>>;
  unfinished: Array<Record<string, unknown>>;
  scheduled: Array<Record<string, unknown>>;
  latestSuggestions: string[];
  counts: {
    publishedPosts: number; publishedStories: number; drafts: number;
    unpublished: number; unfinished: number; scheduled: number;
  };
};

const brief = (row: ActionRow) => ({
  id: row.id, actionType: row.action_type, status: row.status, title: row.title ?? null,
  caption: row.caption ?? null, mediaPath: row.media_path ?? null, scheduledAt: row.scheduled_at ?? null,
  publishedAt: row.published_at ?? null, targetRef: row.target_ref ?? null, error: row.error ?? null,
  result: row.result ?? null, createdAt: row.created_at ?? null,
});

/** Pure status builder: one step gives the model everything it must remember. */
export function summarizeStatus(input: {
  account: Pick<AccountRow, "id" | "platform" | "username" | "status"> | null;
  actions: ActionRow[];
  suggestions: string[];
  nowIso?: string;
}): StatusSummary {
  const actions = input.actions ?? [];
  const publishedPosts = actions.filter(row => row.action_type === "post" && row.status === "published").map(brief);
  const publishedStories = actions.filter(row => row.action_type === "story" && row.status === "published").map(brief);
  const drafts = actions.filter(row => row.status === "draft").map(brief);
  const scheduled = actions.filter(row => ["scheduled", "queued"].includes(row.status) && row.scheduled_at).map(brief);
  const unfinished = actions.filter(row => ["publishing", "failed", "needs_review"].includes(row.status)).map(brief);
  const unpublished = actions.filter(row => row.status !== "published").map(brief);
  const latestSuggestions = (input.suggestions ?? []).filter(Boolean).slice(0, 8);
  return {
    generatedAt: input.nowIso ?? new Date().toISOString(),
    account: input.account ? { id: input.account.id, platform: input.account.platform, username: input.account.username ?? null, status: input.account.status } : null,
    publishedPosts, publishedStories, drafts, unpublished, unfinished, scheduled, latestSuggestions,
    counts: {
      publishedPosts: publishedPosts.length, publishedStories: publishedStories.length, drafts: drafts.length,
      unpublished: unpublished.length, unfinished: unfinished.length, scheduled: scheduled.length,
    },
  };
}

/** Reads durable history for this page and updates the per-page status summary row. */
export async function buildAccountStatus(svc: SupabaseClient, ownerId: string, account: AccountRow): Promise<StatusSummary> {
  const safeRows = async (query: PromiseLike<{ data?: unknown; error?: unknown }>): Promise<ActionRow[]> => {
    try {
      const result = await query;
      return result.error ? [] : ((result.data ?? []) as ActionRow[]);
    } catch { return []; }
  };
  const actions = await safeRows(
    svc.from("instagram_actions")
      .select("id,owner_id,account_id,platform,action_type,status,title,caption,media_path,media_type,target_ref,params,result,scheduled_at,timezone,attempt_count,started_at,published_at,error,created_at,updated_at")
      .eq("owner_id", ownerId).eq("account_id", account.id)
      .order("created_at", { ascending: false }).limit(200),
  );
  let suggestions: string[] = [];
  try {
    const result = await svc.from("instagram_assistant_messages")
      .select("content,created_at").eq("owner_id", ownerId).eq("account_id", account.id).eq("role", "assistant")
      .order("created_at", { ascending: false }).limit(8);
    if (!result.error) {
      suggestions = ((result.data ?? []) as Array<{ content?: unknown }>)
        .map(row => (typeof row.content === "string" ? row.content.trim() : ""))
        .filter(Boolean);
    }
  } catch { /* status still works without messages */ }
  const summary = summarizeStatus({ account, actions, suggestions });
  try {
    await svc.from("instagram_account_status").upsert({
      account_id: account.id, owner_id: ownerId, platform: account.platform, summary,
      generated_at: summary.generatedAt, updated_at: summary.generatedAt,
    }, { onConflict: "account_id" });
  } catch { /* summary cache is best effort; history is the source of truth */ }
  return summary;
}

/** Compact prompt block. The model sees what exists before deciding anything. */
export function statusForPrompt(summary: StatusSummary): string {
  return [
    "وضعیت فعلی پیج (از حافظهٔ ماندگار؛ همین را مبنا بگیر):",
    JSON.stringify({
      account: summary.account,
      counts: summary.counts,
      publishedPosts: summary.publishedPosts.map(row => ({ id: row.id, title: row.title, caption: row.caption, publishedAt: row.publishedAt, url: (row.result as { url?: unknown } | null)?.url ?? null })),
      publishedStories: summary.publishedStories.map(row => ({ id: row.id, caption: row.caption, publishedAt: row.publishedAt })),
      drafts: summary.drafts.map(row => ({ id: row.id, actionType: row.actionType, title: row.title, caption: row.caption, mediaPath: row.mediaPath })),
      scheduled: summary.scheduled.map(row => ({ id: row.id, actionType: row.actionType, title: row.title, caption: row.caption, scheduledAt: row.scheduledAt })),
      unfinished: summary.unfinished.map(row => ({ id: row.id, actionType: row.actionType, status: row.status, title: row.title, error: row.error })),
      latestSuggestions: summary.latestSuggestions,
    }),
  ].join("\n");
}
