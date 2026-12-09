import type { Hono } from "hono";
import type { AppEnv } from "../env";
import { isUuid, readBody, requireUser } from "../lib/api";

function text(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const t = value.trim();
  return t ? t.slice(0, max) : null;
}

export function registerVoiceRoutes(app: Hono<AppEnv>): void {
  app.post("/api/voice/sessions", async (c) => {
    const auth = await requireUser(c);
    const body = await readBody(c);
    const mode = body.mode === "transcribe" || body.mode === "tts" ? body.mode : "conversation";
    const workspaceId = text(body.workspaceId, 64);

    if (workspaceId && !isUuid(workspaceId)) {
      return c.json({ error: "INVALID_WORKSPACE" }, 400);
    }

    const { data, error } = await auth.client
      .from("voice_sessions")
      .insert({
        owner_id: auth.user.id,
        workspace_id: workspaceId,
        mode,
        status: "created",
        stt_model: text(body.sttModel, 120),
        tts_model: text(body.ttsModel, 120),
        metadata: {},
      })
      .select("*")
      .single();

    if (error || !data) return c.json({ error: "VOICE_SESSION_CREATE_FAILED" }, 502);

    // No live token is issued until an audio provider is connected.
    return c.json(
      {
        session: data,
        realtime: { configured: false, token: null, message: "VOICE_PROVIDER_NOT_CONNECTED" },
      },
      201,
    );
  });

  app.get("/api/voice/sessions", async (c) => {
    const auth = await requireUser(c);
    const { data, error } = await auth.client
      .from("voice_sessions")
      .select("*")
      .eq("owner_id", auth.user.id)
      .order("created_at", { ascending: false })
      .limit(50);

    if (error) return c.json({ error: "VOICE_SESSIONS_READ_FAILED" }, 502);
    return c.json({ sessions: data ?? [] });
  });

  app.post("/api/voice/sessions/:id/end", async (c) => {
    const auth = await requireUser(c);
    const id = c.req.param("id");
    if (!isUuid(id)) return c.json({ error: "INVALID_SESSION" }, 400);

    const { data, error } = await auth.client
      .from("voice_sessions")
      .update({ status: "ended", ended_at: new Date().toISOString() })
      .eq("id", id)
      .eq("owner_id", auth.user.id)
      .in("status", ["created", "active"])
      .select("*")
      .maybeSingle();

    if (error) return c.json({ error: "VOICE_SESSION_END_FAILED" }, 502);
    if (!data) return c.json({ error: "SESSION_NOT_ACTIVE" }, 409);

    return c.json({ session: data });
  });
}
