import type { Hono } from "hono";
import type { AppEnv } from "../env";
import { isUuid, readBody, requireMember } from "../lib/api";
import { createServiceRoleClient } from "../supabase";
import { estimateMediaCredits, type MediaKind } from "../media/cost";
import { runMediaJob } from "../media/mediaRunner";
import { classifyRequest, toolErrorFa, type ToolKind } from "./toolRouter";
import { decryptSecret } from "../providerSecrets";
import { runPromptForJob } from "../chat";
import { filePathFromText, runChatCodeEdit } from "../coding/chatCodeEdit";
import { panelRole } from "../lib/panelRole";

const TO_KIND: Record<"image" | "video" | "music", MediaKind> = {
  image: "image.generate",
  video: "video.generate",
  music: "music.generate",
};

/**
 * The chat asks this route before it calls the model. Media requests run the real media runner
 * and come back as a saved assistant message with a download link and a playable file.
 * Code requests go back to the normal chat turn, which can use the coding section.
 */
export function registerChatToolRoutes(app: Hono<AppEnv>): void {
  app.post("/api/v1/chat/tool", async c => {
    const session = await requireMember(c);
    const body = await readBody(c);
    const text = typeof body?.message === "string" ? body.message.trim().slice(0, 8_000) : "";
    const attachments = Array.isArray(body?.attachmentIds) ? body.attachmentIds.filter((id: unknown) => typeof id === "string") : [];
    const decision = classifyRequest(text, attachments);
    if (decision.tool === "chat") return c.json({ handled: false, tool: decision.tool, reason: decision.reason });

    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const { data: actor } = await svc.from("profiles").select("role").eq("id", session.user.id).maybeSingle();
    const role = panelRole((actor as { role?: string | null } | null)?.role);
    const allowAllProviders = role !== "member";

    // A code change is the owner's tool only. A member gets a clear 403, never a silent no-op.
    if (decision.tool === "code") {
      if (role !== "owner") return c.json({ error: "OWNER_ONLY", detailFa: "اجرای کد روی مخزن فقط برای مالک پنل باز است." }, 403);
      // The code turn belongs to a conversation, like every other chat turn.
      let codeConversation = typeof body?.conversationId === "string" && isUuid(body.conversationId) ? body.conversationId : null;
      if (codeConversation) {
        const { data } = await session.client.from("conversations").select("id").eq("id", codeConversation).maybeSingle();
        if (!data) codeConversation = null;
      }
      if (!codeConversation) {
        const { data } = await session.client.from("conversations").insert({ owner_id: session.user.id, title: text.slice(0, 60) || "تغییر کد" }).select("id").single();
        codeConversation = (data?.id as string | undefined) ?? null;
      }
      if (codeConversation) await session.client.from("messages").insert({ conversation_id: codeConversation, author_id: session.user.id, actor: "member", body: text });
      const path = filePathFromText(text);
      if (!path) {
        return c.json({ handled: true, tool: "code", ok: false, detailFa: "مسیر فایل را در پیام بنویس؛ مثلاً server/chat.ts." });
      }
      const { data: integration } = await svc
        .from("workspace_integrations")
        .select("id,config,encrypted_secret,workspace_id,owner_id,provider")
        .eq("owner_id", session.user.id).eq("provider", "github").eq("label", "github")
        .order("created_at", { ascending: false }).limit(1).maybeSingle();
      const token = integration?.encrypted_secret
        ? await decryptSecret(String(integration.encrypted_secret), `sk|workspace_integrations|${integration.id}|${integration.owner_id}|${integration.workspace_id}|github`)
        : null;
      const repo = typeof (integration?.config as { repo?: string } | null)?.repo === "string" ? String((integration?.config as { repo?: string }).repo) : "";
      if (!token || !repo) {
        return c.json({ handled: true, tool: "code", ok: false, detailFa: "اتصال GitHub پیدا نشد. در بخش کدنویسی مخزن را وصل کن." });
      }
      const result = await runChatCodeEdit({
        fetcher: fetch,
        token,
        repo,
        path,
        request: text,
        branchName: `sk/chat-${Date.now().toString(36)}`,
        edit: async ({ path: file, content, request }) => {
          const answer = await runPromptForJob({
            ownerId: session.user.id,
            category: "coding",
            prompt: `فایل ${file} این است:\n\n${content.slice(0, 60_000)}\n\nدرخواست: ${request.slice(0, 1_000)}\n\nفقط محتوای کامل فایل جدید را در یک بلوک کد بده. توضیح اضافه ننویس.`,
          });
          return answer.text;
        },
      });
      const lines = result.ok
        ? [
            `فایل تغییر کرد: ${result.path}`,
            `شاخه: ${result.branch}`,
            `کامیت: ${result.commitUrl}`,
            result.pullUrl ? `Pull Request: ${result.pullUrl}` : "Pull Request ساخته نشد؛ لینک کامیت را ببین.",
            result.summary,
          ]
        : [`تغییر اعمال نشد. ${result.detailFa}`];
      const reply = lines.join("\n");
      const { data: saved } = codeConversation ? await svc.from("messages").insert({
        conversation_id: codeConversation,
        actor: "assistant",
        body: reply,
        metadata: { tool: "code", ok: result.ok },
      }).select("id").maybeSingle() : { data: null };
      return c.json({ handled: true, tool: "code", conversationId: codeConversation, ok: result.ok, detailFa: result.ok ? null : result.detailFa, message: saved ? { id: saved.id, text: reply } : { id: `code-${Date.now()}`, text: reply } });
    }

    // The conversation belongs to the member; a new one is made for the first tool turn.
    let conversationId = typeof body?.conversationId === "string" && isUuid(body.conversationId) ? body.conversationId : null;
    if (conversationId) {
      const { data } = await session.client.from("conversations").select("id").eq("id", conversationId).maybeSingle();
      if (!data) conversationId = null;
    }
    if (!conversationId) {
      const { data, error } = await session.client.from("conversations").insert({ owner_id: session.user.id, title: text.slice(0, 60) || "رسانه" }).select("id").single();
      if (error || !data) return c.json({ error: "CONVERSATION_CREATE_FAILED" }, 502);
      conversationId = data.id as string;
    }
    await session.client.from("messages").insert({ conversation_id: conversationId, author_id: session.user.id, actor: "member", body: text });

    const kind = TO_KIND[decision.tool];
    const estimate = estimateMediaCredits(kind);
    const { data: job, error: jobError } = await svc.from("media_jobs").insert({
      owner_id: session.user.id,
      kind,
      status: "queued",
      idempotency_key: `chat:${conversationId}:${crypto.randomUUID()}`,
      prompt: decision.prompt,
      params: { spec: {} },
      estimated_credits: estimate,
    }).select("id,owner_id,kind,status,prompt,params").single();
    if (jobError || !job) return c.json({ error: "MEDIA_JOB_CREATE_FAILED" }, 502);

    const { data: reservation } = await svc.rpc("reserve_credits", {
      p_owner_id: session.user.id,
      p_run_id: null,
      p_idempotency_key: `media:${job.id}`,
      p_amount: estimate,
      p_reason: `media:${kind}`,
      p_ttl_seconds: 1800,
      p_metadata: { jobId: job.id, kind, from: "chat" },
    }).then(result => ({ data: Array.isArray(result.data) ? result.data[0] : result.data }), () => ({ data: null }));

    const outcome = await runMediaJob(svc, {
      id: job.id,
      owner_id: session.user.id,
      kind: job.kind,
      status: "reserved",
      prompt: job.prompt,
      params: { spec: {} },
      reservation_id: reservation?.id ?? null,
    }, { allowAllProviders });

    let media: { url: string; name: string; mimeType: string; jobId: string } | null = null;
    let reply: string;
    if (outcome.status === "succeeded") {
      const { data: signed } = await svc.storage.from("sk-private-files").createSignedUrl(outcome.storagePath, 3600);
      media = {
        url: signed?.signedUrl ?? "",
        name: `media-${outcome.provider.replace(/\s+/g, "-").toLowerCase()}-${job.id.slice(0, 8)}.${outcome.mimeType.split("/")[1] ?? "bin"}`,
        mimeType: outcome.mimeType,
        jobId: job.id,
      };
      reply = `فایل ساخته شد با ${outcome.provider}.`;
    } else {
      reply = toolErrorFa(decision.tool as ToolKind, outcome.detail);
    }

    const body_text = media?.url ? `${reply}\n\n[دانلود ${media.name}](${media.url})` : reply;
    const { data: saved, error: saveError } = await svc.from("messages").insert({
      conversation_id: conversationId,
      actor: "assistant",
      body: body_text,
      metadata: media ? { media } : { toolError: outcome.status === "failed" ? outcome.reason : null },
    }).select("id,created_at").single();
    if (saveError || !saved) return c.json({ error: "MESSAGE_SAVE_FAILED" }, 502);
    await session.client.from("conversations").update({ updated_at: new Date().toISOString() }).eq("id", conversationId);

    return c.json({
      handled: true,
      tool: decision.tool,
      conversationId,
      message: { id: saved.id, role: "assistant", text: body_text, media },
      ok: outcome.status === "succeeded",
    });
  });
}
