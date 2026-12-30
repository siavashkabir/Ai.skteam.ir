import type { Hono } from "hono";
import type { AppEnv } from "../env";
import { isUuid, readBody, requireMember } from "../lib/api";
import { createServiceRoleClient } from "../supabase";
import { estimateMediaCredits, type MediaKind } from "../media/cost";
import { runMediaJob } from "../media/mediaRunner";
import { classifyRequest, IMAGE_FACE_FA, IMAGE_PROMPT_FAILED_FA, IMAGE_UNAVAILABLE_FA, mentionsFaceOrPerson, neutralMediaName, toolErrorFa, type ToolKind } from "./toolRouter";
import { IMAGE_PROMPT_SYSTEM, planImagePrompt, type ImagePlan } from "../media/imagePrompt";
import { decryptSecret } from "../providerSecrets";
import { runPromptForJob } from "../chat";
import { filePathFromText, runChatCodeEdit } from "../coding/chatCodeEdit";
import { panelRole } from "../lib/panelRole";
import { getTradeService } from "../trade/service";
import { TradeAssistantError, runTradeAssistant } from "../trade/assistant";

const TO_KIND: Record<"image" | "video" | "music", MediaKind> = {
  image: "image.generate",
  video: "video.generate",
  music: "music.generate",
};

export { IMAGE_PROMPT_SYSTEM };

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

    // Code changes are a panel capability for every role. Without a connected GitHub repo the
    // member gets one clear sentence below, never a silent no-op.
    if (decision.tool === "code") {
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
      }).select("id,created_at").maybeSingle() : { data: null };
      return c.json({ handled: true, tool: "code", conversationId: codeConversation, ok: result.ok, detailFa: result.ok ? null : result.detailFa, message: saved ? { id: saved.id, text: reply, createdAt: saved.created_at } : { id: `code-${Date.now()}`, text: reply, createdAt: new Date().toISOString() } });
    }

    // Market price questions: the trade assistant asks the trade service through a tool call.
    if (decision.tool === "trade") {
      let tradeConversation = typeof body?.conversationId === "string" && isUuid(body.conversationId) ? body.conversationId : null;
      if (tradeConversation) {
        const { data } = await session.client.from("conversations").select("id").eq("id", tradeConversation).maybeSingle();
        if (!data) tradeConversation = null;
      }
      if (!tradeConversation) {
        const { data } = await session.client.from("conversations").insert({ owner_id: session.user.id, title: text.slice(0, 60) || "ترید" }).select("id").single();
        tradeConversation = (data?.id as string | undefined) ?? null;
      }
      if (tradeConversation) await session.client.from("messages").insert({ conversation_id: tradeConversation, author_id: session.user.id, actor: "member", body: text });
      let reply = "";
      let ok = true;
      try {
        const result = await runTradeAssistant({ svc, question: text, service: getTradeService(), userId: session.user.id });
        reply = result.answer;
      } catch (error) {
        ok = false;
        reply = error instanceof TradeAssistantError ? error.message : "پاسخ ترید آماده نشد؛ دوباره تلاش کن.";
      }
      const { data: saved } = tradeConversation
        ? await svc.from("messages").insert({ conversation_id: tradeConversation, actor: "assistant", body: reply, metadata: { tool: "trade", ok } }).select("id,created_at").maybeSingle()
        : { data: null };
      if (tradeConversation) await session.client.from("conversations").update({ updated_at: new Date().toISOString() }).eq("id", tradeConversation);
      return c.json({
        handled: true,
        tool: "trade",
        conversationId: tradeConversation,
        ok,
        message: saved ? { id: saved.id, role: "assistant", text: reply, createdAt: saved.created_at } : { id: `trade-${Date.now()}`, role: "assistant", text: reply, createdAt: new Date().toISOString() },
      });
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

    // A picture of a real face ("me and you") cannot be built honestly: say so and make nothing
    // unrelated. The text-only owner model never gets to invent a picture or a provider name.
    if (decision.tool === "image" && mentionsFaceOrPerson(text)) {
      const refusal = IMAGE_FACE_FA;
      const { data: saved, error: saveError } = await svc.from("messages").insert({
        conversation_id: conversationId,
        actor: "assistant",
        body: refusal,
        metadata: { tool: "image", faceUnavailable: true },
      }).select("id,created_at").single();
      if (saveError || !saved) return c.json({ error: "MESSAGE_SAVE_FAILED" }, 502);
      await session.client.from("conversations").update({ updated_at: new Date().toISOString() }).eq("id", conversationId);
      return c.json({ handled: true, tool: "image", conversationId, message: { id: saved.id, role: "assistant", text: refusal, media: null, createdAt: saved.created_at }, ok: false });
    }

    // The text model writes the precise English prompt and calls the generate_image tool. The raw
    // Persian sentence never reaches the image model.
    let generationPrompt = decision.prompt;
    let imagePlan: ImagePlan | null = null;
    if (decision.tool === "image") {
      const planned = await planImagePrompt({ svc, text: decision.prompt });
      if (!planned.ok) {
        const failure = planned.code === "FACE_NOT_ALLOWED" ? IMAGE_FACE_FA : planned.code === "PROMPT_FAILED" ? IMAGE_PROMPT_FAILED_FA : IMAGE_UNAVAILABLE_FA;
        const { data: saved, error: saveError } = await svc.from("messages").insert({
          conversation_id: conversationId,
          actor: "assistant",
          body: failure,
          metadata: { tool: "image", unavailable: true, code: planned.code },
        }).select("id,created_at").single();
        if (saveError || !saved) return c.json({ error: "MESSAGE_SAVE_FAILED" }, 502);
        await session.client.from("conversations").update({ updated_at: new Date().toISOString() }).eq("id", conversationId);
        return c.json({ handled: true, tool: "image", conversationId, message: { id: saved.id, role: "assistant", text: failure, media: null, createdAt: saved.created_at }, ok: false });
      }
      imagePlan = planned.plan;
      generationPrompt = planned.prompt;
    }

    const kind = TO_KIND[decision.tool];
    const estimate = estimateMediaCredits(kind);
    const jobParams = imagePlan
      ? { spec: {}, originalPrompt: imagePlan.original, plannedPrompt: imagePlan.prompt, imagePlan: { tool: imagePlan.tool, subjectCount: imagePlan.subjectCount, subjects: imagePlan.subjects, product: imagePlan.product, scene: imagePlan.scene, style: imagePlan.style, aspectRatio: imagePlan.aspectRatio } }
      : { spec: {} };
    const { data: job, error: jobError } = await svc.from("media_jobs").insert({
      owner_id: session.user.id,
      kind,
      status: "queued",
      idempotency_key: `chat:${conversationId}:${crypto.randomUUID()}`,
      prompt: generationPrompt,
      params: jobParams,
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
      params: jobParams,
      reservation_id: reservation?.id ?? null,
    }, { allowAllProviders });

    let media: { url: string; name: string; mimeType: string; jobId: string } | null = null;
    let reply: string;
    if (outcome.status === "succeeded") {
      const { data: signed } = await svc.storage.from("sk-private-files").createSignedUrl(outcome.storagePath, 3600);
      const shortKind = decision.tool === "image" ? "image" : decision.tool === "video" ? "video" : "audio";
      media = {
        url: signed?.signedUrl ?? "",
        name: neutralMediaName(shortKind, outcome.mimeType),
        mimeType: outcome.mimeType,
        jobId: job.id,
      };
      // The chat answer names no provider, company or model, and only claims what really exists.
      reply = decision.tool === "image" ? "عکس ساخته شد." : decision.tool === "video" ? "ویدیو ساخته شد." : "آهنگ ساخته شد.";
    } else if (decision.tool === "image") {
      // The image tool is not available right now: send the owner to the image section instead.
      reply = IMAGE_UNAVAILABLE_FA;
    } else {
      reply = toolErrorFa(decision.tool as ToolKind, null);
    }

    const body_text = media?.url ? `${reply}\n\n[دانلود ${media.name}](${media.url})` : reply;
    const { data: saved, error: saveError } = await svc.from("messages").insert({
      conversation_id: conversationId,
      actor: "assistant",
      body: body_text,
      metadata: media ? { media, ...(imagePlan ? { imagePrompt: generationPrompt, imageTool: imagePlan.tool, subjectCount: imagePlan.subjectCount } : {}) } : { toolError: outcome.status === "failed" ? outcome.reason : null },
    }).select("id,created_at").single();
    if (saveError || !saved) return c.json({ error: "MESSAGE_SAVE_FAILED" }, 502);
    await session.client.from("conversations").update({ updated_at: new Date().toISOString() }).eq("id", conversationId);

    return c.json({
      handled: true,
      tool: decision.tool,
      conversationId,
      message: { id: saved.id, role: "assistant", text: body_text, media, createdAt: saved.created_at },
      ok: outcome.status === "succeeded",
      ...(imagePlan ? { plannedPrompt: generationPrompt, imageTool: imagePlan.tool, subjectCount: imagePlan.subjectCount, subjects: imagePlan.subjects } : {}),
    });
  });
}
