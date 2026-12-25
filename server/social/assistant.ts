import type { SupabaseClient } from "@supabase/supabase-js";
import { consumeSocialTokens, loadSocialEntitlement, TOKEN_LIMIT_REACHED_MESSAGE, SUBSCRIPTION_REQUIRED_MESSAGE } from "./entitlement";
import { callAssistantModel, resolveAssistantModel, type AssistantCallError, type ToolCall, type ToolDefinition, type WireMessage } from "./modelTools";
import {
  claimActionForPublish, createActionRecord, executeClaimedAction, generateActionImage, loadActionForOwner, publishActionNow,
  recordActionUsage, type AccountRow, type ActionImageGenerator,
} from "./service";
import { AUTO_PUBLISH_CONFIRM_MESSAGE, loadAutoPublish } from "./settings";
import { buildAccountStatus, statusForPrompt, summarizeStatus, type StatusSummary } from "./status";
import { parseTehranSchedule } from "./time";
import { SESSION_EXPIRED_MESSAGE, SocialGatewayError } from "./types";

export const INSTAGRAM_SYSTEM_PROMPT = [
  "تو دستیار مدیریت پیج اینستاگرام در پنل Ai.Skteam هستی. فارسی، کوتاه و عملی جواب بده.",
  "قواعد اجباری حافظهٔ پیوسته:",
  "۱) پیش از هر پیشنهاد یا ساخت محتوا، اول وضعیت پیج را بخوان (ابزار read_page_status). وضعیت در پیام سیستمی هم آمده است؛ همان را مبنا بگیر.",
  "۲) هیچ‌وقت از صفر شروع نکن. اگر پیش‌نویس، پست منتشرشده یا زمان‌بندی مشابهی وجود دارد، آن را دوباره نساز و همان را به کاربر نشان بده.",
  "۳) چه چیزی قبلاً منتشر شده، چه چیزی ساخته شده و منتشر نشده، چه کاری نیمه‌کاره مانده، چه زمان‌بندی فعالی هست و آخرین پیشنهادها چه بودند را در نظر بگیر.",
  "۴) پیشنهاد بعدی را کوتاه و مشخص بپرس؛ مثلاً «می‌خواهی الان پست بگذاری؟» یا «می‌خواهی همین پیش‌نویس را زمان‌بندی کنم؟».",
  "۵) برای ساخت پست از create_post و استوری از create_story استفاده کن؛ این ابزارها فقط پیش‌نویس می‌سازند.",
  "۶) انتشار واقعی (publish_action) یا کارهای حساس مثل کامنت، دایرکت، لایک، فالو و تغییر پروفایل را فقط وقتی انجام بده که کاربر صریحاً همان را خواسته باشد.",
  "۷) برای زمان‌بندی از schedule_action استفاده کن. زمان را به وقت تهران بپذیر و در پاسخ واضح بگو.",
  "۸) هرگز sessionid، کوکی یا رمز را در پاسخ تکرار نکن. اگر سشن تمام شد بگو: «" + SESSION_EXPIRED_MESSAGE + "».",
  "۹) اگر ابزار خطا داد، خطا را صادقانه بگو و کاری را که انجام نشده ادعا نکن.",
  "۱۰) اگر هنوز هیچ پیجی وصل نیست، اول وضعیت را بخوان و بعد صادقانه بگو برای ادامه باید اول پیج را وصل کند.",
].join("\n");

export const AUTO_PUBLISH_PROMPT = [
  "۱۱) انتشار خودکار توسط کاربر روشن است: وقتی کاربر ساخت و انتشار را خواست، خودت با create_post یا create_story و در صورت نیاز generate_post_image و publish_action یا schedule_action کار را تا انتشار انجام بده و دوباره تأیید نگیر.",
  "۱۲) در پاسخ بگو چه چیزی منتشر شد: نوع کار (پست یا استوری)، عنوان یا کپشن کوتاه و زمان انتشار.",
].join("\n");

export const MANUAL_PUBLISH_PROMPT = [
  "۱۱) انتشار خودکار خاموش است: فقط پیش‌نویس بساز و حق انتشار یا زمان‌بندی نداری. publish_action و schedule_action را صدا نزن.",
  "۱۲) بعد از ساخت پیش‌نویس بگو کارت پیش‌نمایش برای تأیید آماده است؛ انتشار فقط با دکمهٔ «تأیید و انتشار» انجام می‌شود.",
].join("\n");

export function buildAssistantSystemPrompt(autoPublish: boolean): string {
  return [INSTAGRAM_SYSTEM_PROMPT, autoPublish ? AUTO_PUBLISH_PROMPT : MANUAL_PUBLISH_PROMPT].join("\n");
}

export class AssistantError extends Error {
  constructor(public status: number, public code: string, message?: string) {
    super(message || code);
  }
}

const TOOLS: ToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "read_page_status",
      description: "خواندن یک‌جای وضعیت پیج: پست‌های منتشرشده، استوری‌ها، پیش‌نویس‌ها، کارهای نیمه‌کاره، زمان‌بندی‌های فعال و آخرین پیشنهادها.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: "create_post",
      description: "ساخت پیش‌نویس پست (منتشر نمی‌شود). اگر پیش‌نویس مشابه وجود دارد دوباره نساز.",
      parameters: {
        type: "object",
        properties: { title: { type: "string" }, caption: { type: "string" }, media_path: { type: "string" } },
        required: ["caption"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "create_story",
      description: "ساخت پیش‌نویس استوری (منتشر نمی‌شود).",
      parameters: {
        type: "object",
        properties: { caption: { type: "string" }, media_path: { type: "string" } },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "schedule_action",
      description: "زمان‌بندی یک پیش‌نویس برای انتشار خودکار در سرور به وقت تهران.",
      parameters: {
        type: "object",
        properties: { action_id: { type: "string" }, scheduled_at: { type: "string", description: "YYYY-MM-DDTHH:mm به وقت تهران یا ISO با Z" } },
        required: ["action_id", "scheduled_at"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "generate_post_image",
      description: "ساخت یک عکس با هوش مصنوعی برای پیش‌نویس پست یا استوری و ثبت تعداد عکس در گزارش هزینه. فقط وقتی کاربر خواسته باشد.",
      parameters: { type: "object", properties: { action_id: { type: "string" }, prompt: { type: "string" } }, required: ["action_id", "prompt"] },
    },
  },
  {
    type: "function",
    function: {
      name: "publish_action",
      description: "انتشار فوری یک کار مشخص. فقط وقتی کاربر صریحاً انتشار را خواسته است.",
      parameters: { type: "object", properties: { action_id: { type: "string" } }, required: ["action_id"] },
    },
  },
  {
    type: "function",
    function: {
      name: "update_profile",
      description: "به‌روزرسانی بیوگرافی یا نام نمایشی پیج. فقط با درخواست صریح کاربر.",
      parameters: { type: "object", properties: { biography: { type: "string" }, full_name: { type: "string" } } },
    },
  },
  {
    type: "function",
    function: {
      name: "send_comment",
      description: "ارسال کامنت روی یک پست مشخص. فقط با درخواست صریح کاربر.",
      parameters: { type: "object", properties: { media_id: { type: "string" }, text: { type: "string" } }, required: ["media_id", "text"] },
    },
  },
  {
    type: "function",
    function: {
      name: "send_dm",
      description: "ارسال دایرکت به یک کاربر مشخص. فقط با درخواست صریح کاربر.",
      parameters: { type: "object", properties: { user_id: { type: "string" }, text: { type: "string" } }, required: ["user_id", "text"] },
    },
  },
  {
    type: "function",
    function: {
      name: "like_target",
      description: "لایک یک پست مشخص. فقط با درخواست صریح کاربر.",
      parameters: { type: "object", properties: { media_id: { type: "string" } }, required: ["media_id"] },
    },
  },
  {
    type: "function",
    function: {
      name: "follow_target",
      description: "فالو کردن یک کاربر مشخص. فقط با درخواست صریح کاربر.",
      parameters: { type: "object", properties: { user_id: { type: "string" } }, required: ["user_id"] },
    },
  },
];

export const ASSISTANT_TOOLS = TOOLS;

function parseArgs(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw || "{}");
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch { return {}; }
}

const str = (value: unknown) => (typeof value === "string" ? value.trim() : "");

type TurnUsage = { promptTokens: number; completionTokens: number; totalTokens: number; model: string };
type ToolOutcome = { output: Record<string, unknown>; actionId?: string; createdAction?: boolean };

export type AssistantTurnResult = {
  reply: string;
  model: string | null;
  usage: { promptTokens: number; completionTokens: number; totalTokens: number; calls: number };
  toolCalls: Array<{ name: string; ok: boolean }>;
  status: StatusSummary;
  actionId: string | null;
  autoPublish: boolean;
};

/** Builds one assistant turn with durable history, first-model-only tool calling and cost logging. */
export async function runSocialAssistant(input: {
  svc: SupabaseClient; ownerId: string; account: AccountRow | null; message: string;
  now?: () => number; fetchImpl?: typeof fetch; gatewayFetch?: typeof fetch; maxIterations?: number;
  imageGenerator?: ActionImageGenerator;
}): Promise<AssistantTurnResult> {
  const { svc, ownerId, account } = input;
  const now = input.now ?? Date.now;
  const message = input.message.trim();
  if (!message) throw new AssistantError(400, "EMPTY_MESSAGE", "پیام خالی است.");
  if (message.length > 4000) throw new AssistantError(400, "MESSAGE_TOO_LONG", "پیام طولانی است.");

  const entitlement = await loadSocialEntitlement(svc, ownerId, now());
  if (!entitlement.allowed) {
    throw new AssistantError(403, entitlement.reason, entitlement.message ?? SUBSCRIPTION_REQUIRED_MESSAGE);
  }

  const model = await resolveAssistantModel(svc);
  if (!model.ok) throw new AssistantError(model.error.status, model.error.code, model.error.message);
  const autoPublish = await loadAutoPublish(svc, ownerId);

  const accountId = input.account?.id ?? null;
  const platform = input.account?.platform ?? "instagram";
  const loadStatus = async (): Promise<StatusSummary> => {
    if (input.account) return buildAccountStatus(svc, ownerId, input.account);
    let suggestions: string[] = [];
    try {
      const result = await svc.from("instagram_assistant_messages")
        .select("content").eq("owner_id", ownerId).is("account_id", null).eq("role", "assistant")
        .order("created_at", { ascending: false }).limit(8);
      if (!result.error) suggestions = ((result.data ?? []) as Array<{ content?: unknown }>).map(row => (typeof row.content === "string" ? row.content.trim() : "")).filter(Boolean);
    } catch { /* no page means an empty status */ }
    return summarizeStatus({ account: null, actions: [], suggestions, nowIso: new Date(now()).toISOString() });
  };
  // 1) Durable status first: every model or reconnect starts from the same truth.
  let status = await loadStatus();
  // 2) Durable conversation history (survives model changes).
  let history: Array<{ role?: unknown; content?: unknown }> = [];
  try {
    let historyQuery = svc.from("instagram_assistant_messages")
      .select("role,content,created_at").eq("owner_id", ownerId);
    historyQuery = accountId ? historyQuery.eq("account_id", accountId) : historyQuery.is("account_id", null);
    const { data } = await historyQuery.in("role", ["user", "assistant"]).order("created_at", { ascending: false }).limit(24);
    history = ((data ?? []) as Array<{ role?: unknown; content?: unknown }>).reverse();
  } catch { history = []; }

  await svc.from("instagram_assistant_messages").insert({
    owner_id: ownerId, account_id: accountId, platform, role: "user", content: message,
  });

  const wire: WireMessage[] = [
    { role: "system", content: buildAssistantSystemPrompt(autoPublish) },
    { role: "system", content: statusForPrompt(status) },
    ...history
      .filter(row => (row.role === "user" || row.role === "assistant") && typeof row.content === "string" && row.content.trim())
      .map(row => ({ role: row.role as "user" | "assistant", content: String(row.content) })),
    { role: "user", content: message },
  ];

  const usages: TurnUsage[] = [];
  const toolCallsOut: Array<{ name: string; ok: boolean }> = [];
  const createdActionIds: string[] = [];
  let reply = "";
  const maxIterations = Math.min(Math.max(input.maxIterations ?? 6, 1), 10);

  const executeTool = async (call: ToolCall): Promise<ToolOutcome> => {
    const name = call.function.name;
    const args = parseArgs(call.function.arguments);
    if (name === "read_page_status") {
      status = await loadStatus();
      return { output: status as unknown as Record<string, unknown> };
    }
    if (!input.account) return { output: { error: "اول پیج را وصل کن" } };
    if ((name === "publish_action" || name === "schedule_action") && !autoPublish) {
      return { output: { error: AUTO_PUBLISH_CONFIRM_MESSAGE, code: "USER_CONFIRMATION_REQUIRED" } };
    }
    if (name === "create_post" || name === "create_story") {
      const caption = str(args.caption);
      const mediaPath = str(args.media_path) || null;
      if (!caption && !mediaPath) return { output: { error: "برای پیش‌نویس، متن یا مسیر تصویر لازم است." } };
      // Never create the same draft twice: return the existing similar draft.
      const duplicate = status.drafts.find(row => row.actionType === (name === "create_post" ? "post" : "story") && ((caption && row.caption === caption) || (!caption && mediaPath && row.mediaPath === mediaPath)));
      if (duplicate) {
        return { output: { ok: true, reused: true, action_id: duplicate.id, status: duplicate.status, message: "این پیش‌نویس قبلاً ساخته شده و دوباره ساخته نشد." }, actionId: String(duplicate.id) };
      }
      const created = await createActionRecord(svc, {
        ownerId, account: input.account, actionType: name === "create_post" ? "post" : "story",
        title: name === "create_post" ? (str(args.title) || null) : null,
        caption: caption || null, mediaPath, now: now(),
      });
      if (!created.ok) return { output: { error: created.message ?? created.code } };
      createdActionIds.push(created.action.id);
      status = await loadStatus();
      return { output: { ok: true, reused: false, action_id: created.action.id, status: created.action.status, message: "پیش‌نویس ساخته شد؛ هنوز منتشر نشده است." }, actionId: created.action.id, createdAction: true };
    }
    if (name === "schedule_action") {
      const actionId = str(args.action_id);
      const when = parseTehranSchedule(args.scheduled_at);
      if (!actionId) return { output: { error: "شناسهٔ کار لازم است." } };
      if (!when) return { output: { error: "زمان معتبر نیست؛ مثال: 2026-12-25T20:30 به وقت تهران." } };
      const action = await loadActionForOwner(svc, ownerId, actionId);
      if (!action || action.account_id !== accountId) return { output: { error: "کار پیدا نشد." } };
      if (action.status === "published") return { output: { error: "این کار قبلاً منتشر شده است." } };
      const patch = { status: "scheduled", scheduled_at: when.toISOString(), error: null, updated_at: new Date(now()).toISOString() };
      const { error } = await svc.from("instagram_actions").update(patch).eq("id", actionId).eq("owner_id", ownerId);
      if (error) return { output: { error: "زمان‌بندی ذخیره نشد." } };
      status = await loadStatus();
      return { output: { ok: true, action_id: actionId, status: "scheduled", scheduled_at: when.toISOString(), timezone: "Asia/Tehran" }, actionId };
    }
    if (name === "generate_post_image") {
      const actionId = str(args.action_id);
      const prompt = str(args.prompt);
      if (!actionId || !prompt) return { output: { error: "شناسهٔ کار و توضیح تصویر لازم است." } };
      const action = await loadActionForOwner(svc, ownerId, actionId);
      if (!action || action.account_id !== accountId) return { output: { error: "کار پیدا نشد." } };
      const generated = await generateActionImage(svc, { ownerId, actionId, prompt, imageGenerator: input.imageGenerator });
      status = await loadStatus();
      if (!generated.ok) return { output: { error: generated.message, code: generated.code }, actionId };
      return { output: { ok: true, action_id: actionId, media_path: generated.mediaPath, mime_type: generated.mimeType, images: 1 }, actionId };
    }
    if (name === "publish_action") {
      const actionId = str(args.action_id);
      if (!actionId) return { output: { error: "شناسهٔ کار لازم است." } };
      const action = await loadActionForOwner(svc, ownerId, actionId);
      if (!action || action.account_id !== accountId) return { output: { error: "کار پیدا نشد." } };
      const result = await publishActionNow(svc, ownerId, actionId, { gatewayFetch: input.gatewayFetch ?? input.fetchImpl, now });
      status = await loadStatus();
      if (!result.ok) return { output: { error: result.message ?? result.code } };
      return { output: { ok: result.outcome.status === "published", ...result.outcome }, actionId };
    }
    // Targeted / profile actions are created as queued and executed once through the same gateway.
    const immediate = async (actionType: "profile_update" | "comment" | "dm" | "like" | "follow", fields: { targetRef?: string | null; caption?: string | null; params?: Record<string, unknown> }): Promise<ToolOutcome> => {
      const created = await createActionRecord(svc, {
        ownerId, account: input.account!, actionType, targetRef: fields.targetRef ?? null, caption: fields.caption ?? null,
        params: fields.params ?? {}, status: "queued", now: now(),
      });
      if (!created.ok) return { output: { error: created.message ?? created.code } };
      const claimed = await claimActionForPublish(svc, created.action);
      if (!claimed) return { output: { error: "اجرای کار ممکن نشد." }, actionId: created.action.id };
      const outcome = await executeClaimedAction(svc, claimed, { gatewayFetch: input.gatewayFetch ?? input.fetchImpl, now });
      status = await loadStatus();
      if (outcome.status !== "published") return { output: { ok: false, action_id: created.action.id, status: outcome.status, message: outcome.message ?? null }, actionId: created.action.id };
      return { output: { ok: true, action_id: created.action.id, status: outcome.status, result: outcome.result ?? null }, actionId: created.action.id };
    };
    if (name === "update_profile") return immediate("profile_update", { params: { biography: str(args.biography), full_name: str(args.full_name) } });
    if (name === "send_comment") {
      const media = str(args.media_id); const text = str(args.text);
      if (!media || !text) return { output: { error: "شناسهٔ پست و متن کامنت لازم است." } };
      return immediate("comment", { targetRef: media, caption: text });
    }
    if (name === "send_dm") {
      const user = str(args.user_id); const text = str(args.text);
      if (!user || !text) return { output: { error: "شناسهٔ کاربر و متن دایرکت لازم است." } };
      return immediate("dm", { targetRef: user, caption: text });
    }
    if (name === "like_target") {
      const media = str(args.media_id);
      if (!media) return { output: { error: "شناسهٔ پست لازم است." } };
      return immediate("like", { targetRef: media });
    }
    if (name === "follow_target") {
      const user = str(args.user_id);
      if (!user) return { output: { error: "شناسهٔ کاربر لازم است." } };
      return immediate("follow", { targetRef: user });
    }
    return { output: { error: "ابزار ناشناخته است." } };
  };

  for (let step = 0; step < maxIterations; step += 1) {
    const answer = await callAssistantModel({
      svc, target: model.value.target, messages: wire, tools: TOOLS,
      fetchImpl: input.fetchImpl,
    });
    if (!answer.ok) throw new AssistantError(answer.error.status, answer.error.code, answer.error.message);
    usages.push({ promptTokens: answer.usage.promptTokens, completionTokens: answer.usage.completionTokens, totalTokens: answer.usage.totalTokens, model: model.value.model });

    if (answer.toolCalls.length === 0) {
      reply = answer.content || "انجام شد.";
      await svc.from("instagram_assistant_messages").insert({
        owner_id: ownerId, account_id: accountId, platform, role: "assistant", content: reply,
        model: model.value.model, prompt_tokens: answer.usage.promptTokens, completion_tokens: answer.usage.completionTokens, total_tokens: answer.usage.totalTokens,
      });
      wire.push({ role: "assistant", content: reply });
      break;
    }

    // Some OpenAI-compatible gateways (Cloudflare Workers AI) require string content even when
    // tool_calls are present; empty string is valid for every compatible provider.
    wire.push({ role: "assistant", content: answer.content || "", tool_calls: answer.toolCalls });
    await svc.from("instagram_assistant_messages").insert({
      owner_id: ownerId, account_id: accountId, platform, role: "assistant",
      content: answer.content || "", tool_payload: { tool_calls: answer.toolCalls }, model: model.value.model,
      prompt_tokens: answer.usage.promptTokens, completion_tokens: answer.usage.completionTokens, total_tokens: answer.usage.totalTokens,
    });

    for (const call of answer.toolCalls) {
      let outcome: ToolOutcome;
      try {
        outcome = await executeTool(call);
      } catch (error) {
        const messageText = error instanceof SocialGatewayError ? error.message : "اجرای ابزار انجام نشد.";
        outcome = { output: { error: messageText }, actionId: undefined };
      }
      toolCallsOut.push({ name: call.function.name, ok: outcome.output.ok !== false && !outcome.output.error });
      await svc.from("instagram_assistant_messages").insert({
        owner_id: ownerId, account_id: accountId, platform, role: "tool",
        content: JSON.stringify(outcome.output).slice(0, 20_000), tool_name: call.function.name,
        tool_payload: outcome.output, action_id: outcome.actionId ?? null,
      });
      wire.push({ role: "tool", tool_call_id: call.id, name: call.function.name, content: JSON.stringify(outcome.output).slice(0, 20_000) });
    }
  }

  if (!reply) reply = "مرحله‌های لازم انجام شد؛ اگر بخواهی ادامه می‌دهم.";
  const totalPrompt = usages.reduce((sum, row) => sum + row.promptTokens, 0);
  const totalCompletion = usages.reduce((sum, row) => sum + row.completionTokens, 0);
  const totalTokens = usages.reduce((sum, row) => sum + row.totalTokens, 0);

  // Attach real text usage of this turn to the action it created (first created action only).
  const primaryAction = createdActionIds[0] ?? null;
  for (const usage of usages) {
    await recordActionUsage(svc, {
      actionId: primaryAction, ownerId, platform, kind: "text",
      provider: model.value.target.provider, model: usage.model,
      promptTokens: usage.promptTokens, completionTokens: usage.completionTokens, totalTokens: usage.totalTokens,
    });
  }

  const settled = await consumeSocialTokens(svc, ownerId, totalTokens);
  if (!settled.allowed && settled.reason === "TOKEN_LIMIT_REACHED") {
    throw new AssistantError(402, "TOKEN_LIMIT_REACHED", TOKEN_LIMIT_REACHED_MESSAGE);
  }
  if (!settled.allowed && settled.reason !== "TOKEN_SETTLEMENT_FAILED") {
    throw new AssistantError(403, settled.reason ?? "SUBSCRIPTION_REQUIRED", SUBSCRIPTION_REQUIRED_MESSAGE);
  }

  return {
    reply, model: model.value.model,
    usage: { promptTokens: totalPrompt, completionTokens: totalCompletion, totalTokens, calls: usages.length },
    toolCalls: toolCallsOut, status, actionId: primaryAction, autoPublish,
  };
}

export type { AssistantCallError };
