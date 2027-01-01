import type { Hono } from "hono";
import type { AppEnv } from "./env";
import { ApiError, isUuid, readBody, requireUser } from "./lib/api";
import { encodeSseEvent, encodeSseHeartbeat, type RunEvent } from "./runEvents";

function text(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, max);
}

function mapRun(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    workspaceId: row.workspace_id ? String(row.workspace_id) : null,
    conversationId: row.conversation_id ? String(row.conversation_id) : null,
    status: String(row.status),
    title: row.title ? String(row.title) : null,
    progress: Number(row.progress ?? 0),
    error: row.error ? String(row.error) : null,
    createdAt: String(row.created_at),
    startedAt: row.started_at ? String(row.started_at) : null,
    completedAt: row.completed_at ? String(row.completed_at) : null,
  };
}

function mapTool(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    runId: String(row.run_id),
    sequence: Number(row.sequence),
    toolName: String(row.tool_name),
    status: String(row.status),
    requiresApproval: Boolean(row.requires_approval),
    approvalStatus: row.approval_status ? String(row.approval_status) : null,
    inputPreview: row.input_preview ? String(row.input_preview) : null,
    outputPreview: row.output_preview ? String(row.output_preview) : null,
    error: row.error ? String(row.error) : null,
    startedAt: row.started_at ? String(row.started_at) : null,
    completedAt: row.completed_at ? String(row.completed_at) : null,
  };
}

function mapEvent(row: Record<string, unknown>): RunEvent {
  return {
    id: String(row.id),
    runId: String(row.run_id),
    sequence: Number(row.sequence),
    type: String(row.event_type) as RunEvent["type"],
    createdAt: String(row.created_at),
    payload:
      row.payload && typeof row.payload === "object" ? (row.payload as RunEvent["payload"]) : {},
  };
}

async function ownedRun(
  client: Awaited<ReturnType<typeof requireUser>>["client"],
  ownerId: string,
  runId: string,
) {
  const { data, error } = await client
    .from("agent_runs")
    .select("*")
    .eq("id", runId)
    .eq("owner_id", ownerId)
    .maybeSingle();

  if (error) throw new ApiError(502, "RUN_READ_FAILED");
  if (!data) throw new ApiError(404, "RUN_NOT_FOUND");
  return data as Record<string, unknown>;
}

async function appendEvent(
  client: Awaited<ReturnType<typeof requireUser>>["client"],
  input: { runId: string; ownerId: string; type: string; payload?: Record<string, unknown> },
) {
  const { data, error } = await client.rpc("append_run_event", {
    p_run_id: input.runId,
    p_event_type: input.type,
    p_payload: input.payload ?? {},
  });

  if (error || !data) throw new ApiError(502, "RUN_EVENT_CREATE_FAILED");
  return mapEvent(data as Record<string, unknown>);
}

export function registerRunRoutes(app: Hono<AppEnv>): void {
  app.get("/api/runs", async (c) => {
    const auth = await requireUser(c);
    const rawLimit = Number(c.req.query("limit") ?? 50);
    const limit = Number.isInteger(rawLimit) ? Math.min(Math.max(rawLimit, 1), 100) : 50;
    const offset = Math.max(Number(c.req.query("offset") ?? 0) || 0, 0);
    const workspaceId = c.req.query("workspaceId");
    if (workspaceId && !isUuid(workspaceId)) return c.json({ error: "INVALID_WORKSPACE" }, 400);
    let query = auth.client.from("agent_runs").select("*").eq("owner_id", auth.user.id)
      .order("created_at", { ascending: false }).range(offset, offset + limit - 1);
    if (workspaceId) query = query.eq("workspace_id", workspaceId);
    const { data, error } = await query;
    if (error) return c.json({ error: "RUNS_READ_FAILED" }, 502);
    return c.json({ runs: (data ?? []).map(row => mapRun(row as Record<string, unknown>)), limit, offset });
  });

  app.post("/api/runs", async (c) => {
    const auth = await requireUser(c);
    const body = await readBody(c);
    const instruction = text(body.instruction, 20_000);
    if (!instruction) {
      return c.json({ error: "INSTRUCTION_REQUIRED" }, 400);
    }

    const workspaceId = text(body.workspaceId, 64);
    if (workspaceId && !isUuid(workspaceId)) {
      return c.json({ error: "INVALID_WORKSPACE" }, 400);
    }

    if (workspaceId) {
      const { data: workspace } = await auth.client
        .from("workspaces")
        .select("id")
        .eq("id", workspaceId)
        .eq("owner_id", auth.user.id)
        .maybeSingle();
      if (!workspace) {
        return c.json({ error: "WORKSPACE_NOT_FOUND" }, 404);
      }
    }

    const mode = body.mode === "research" || body.mode === "automation" ? body.mode : "coding";

    const { data: run, error } = await auth.client
      .from("agent_runs")
      .insert({
        owner_id: auth.user.id,
        workspace_id: workspaceId,
        conversation_id: null,
        mode,
        title: text(body.title, 120),
        instruction,
        status: "queued",
        progress: 0,
        metadata: {},
      })
      .select("*")
      .single();

    if (error || !run) {
      return c.json({ error: "RUN_CREATE_FAILED" }, 502);
    }

    await appendEvent(auth.client, {
      runId: run.id,
      ownerId: auth.user.id,
      type: "run.created",
      payload: { title: run.title },
    });

    await appendEvent(auth.client, {
      runId: run.id,
      ownerId: auth.user.id,
      type: "run.queued",
      payload: { message: "RUNNER_NOT_CONNECTED", progress: 0 },
    });

    return c.json({ run: mapRun(run) }, 201);
  });

  app.get("/api/runs/:id", async (c) => {
    const auth = await requireUser(c);
    const runId = c.req.param("id");
    if (!isUuid(runId)) {
      return c.json({ error: "INVALID_RUN" }, 400);
    }

    const run = await ownedRun(auth.client, auth.user.id, runId);

    const [{ data: tools }, { data: events }] = await Promise.all([
      auth.client
        .from("tool_calls")
        .select("*")
        .eq("run_id", runId)
        .eq("owner_id", auth.user.id)
        .order("sequence", { ascending: true }),
      auth.client
        .from("run_events")
        .select("*")
        .eq("run_id", runId)
        .eq("owner_id", auth.user.id)
        .order("sequence", { ascending: true })
        .limit(500),
    ]);

    return c.json({
      run: mapRun(run),
      tools: (tools ?? []).map((row) => mapTool(row as Record<string, unknown>)),
      events: (events ?? []).map((row) => mapEvent(row as Record<string, unknown>)),
    });
  });

  app.get("/api/runs/:id/events", async (c) => {
    const auth = await requireUser(c);
    const runId = c.req.param("id");
    if (!isUuid(runId)) {
      return c.json({ error: "INVALID_RUN" }, 400);
    }

    await ownedRun(auth.client, auth.user.id, runId);

    const afterId = c.req.query("after");
    let afterSequence = 0;
    if (afterId && isUuid(afterId)) {
      const { data: previous } = await auth.client
        .from("run_events")
        .select("sequence")
        .eq("id", afterId)
        .eq("run_id", runId)
        .eq("owner_id", auth.user.id)
        .maybeSingle();
      afterSequence = Number(previous?.sequence ?? 0);
    }

    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        let closed = false;
        let cursor = afterSequence;
        let pollTimer: ReturnType<typeof setTimeout> | null = null;
        let heartbeatTimer: ReturnType<typeof setInterval> | null = null;

        const close = () => {
          if (closed) return;
          closed = true;
          if (pollTimer) clearTimeout(pollTimer);
          if (heartbeatTimer) clearInterval(heartbeatTimer);
          try {
            controller.close();
          } catch {
            // stream already closed
          }
        };

        const write = (value: string) => {
          if (closed) return;
          try {
            controller.enqueue(encoder.encode(value));
          } catch {
            close();
          }
        };

        const poll = async () => {
          if (closed) return;
          try {
            const { data, error } = await auth.client
              .from("run_events")
              .select("*")
              .eq("run_id", runId)
              .eq("owner_id", auth.user.id)
              .gt("sequence", cursor)
              .order("sequence", { ascending: true })
              .limit(100);

            if (error) {
              write(`event: error\ndata: ${JSON.stringify({ error: "RUN_EVENT_READ_FAILED" })}\n\n`);
              close();
              return;
            }

            for (const row of data ?? []) {
              const event = mapEvent(row as Record<string, unknown>);
              cursor = Math.max(cursor, event.sequence);
              write(encodeSseEvent(event));
            }
          } catch {
            close();
            return;
          }

          if (!closed) {
            pollTimer = setTimeout(poll, 1_000);
          }
        };

        write("retry: 2000\n\n");
        write(encodeSseHeartbeat());
        heartbeatTimer = setInterval(() => {
          write(encodeSseHeartbeat());
        }, 15_000);

        await poll();

        c.req.raw.signal.addEventListener("abort", close, { once: true });
      },
      cancel() {
        // timers are released by request abortion
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      },
    });
  });

  app.post("/api/runs/:runId/tools/:toolId/approval", async (c) => {
    const auth = await requireUser(c);
    const runId = c.req.param("runId");
    const toolId = c.req.param("toolId");
    if (!isUuid(runId) || !isUuid(toolId)) {
      return c.json({ error: "INVALID_APPROVAL_TARGET" }, 400);
    }

    await ownedRun(auth.client, auth.user.id, runId);

    const body = await readBody(c);
    const decision =
      body.decision === "approve" ? "approved" : body.decision === "reject" ? "rejected" : null;
    if (!decision) {
      return c.json({ error: "INVALID_DECISION" }, 400);
    }

    const { data: tool, error } = await auth.client
      .from("tool_calls")
      .update({
        approval_status: decision,
        approval_actor_id: auth.user.id,
        approval_resolved_at: new Date().toISOString(),
        status: decision === "approved" ? "pending" : "cancelled",
      })
      .eq("id", toolId)
      .eq("run_id", runId)
      .eq("owner_id", auth.user.id)
      .eq("approval_status", "pending")
      .select("*")
      .maybeSingle();

    if (error) {
      return c.json({ error: "APPROVAL_SAVE_FAILED" }, 502);
    }
    if (!tool) {
      return c.json({ error: "APPROVAL_NOT_PENDING" }, 409);
    }

    await appendEvent(auth.client, {
      runId,
      ownerId: auth.user.id,
      type: "approval.resolved",
      payload: { toolCallId: toolId, approvalStatus: decision },
    });

    if (decision === "rejected") {
      await auth.client
        .from("agent_runs")
        .update({ status: "cancelled", completed_at: new Date().toISOString() })
        .eq("id", runId)
        .eq("owner_id", auth.user.id);
      await appendEvent(auth.client, {
        runId,
        ownerId: auth.user.id,
        type: "run.cancelled",
        payload: { message: "APPROVAL_REJECTED" },
      });
    } else {
      await auth.client
        .from("agent_runs")
        .update({ status: "queued" })
        .eq("id", runId)
        .eq("owner_id", auth.user.id);
      await appendEvent(auth.client, {
        runId,
        ownerId: auth.user.id,
        type: "run.queued",
        payload: { message: "APPROVAL_GRANTED" },
      });
    }

    return c.json({ ok: true, decision });
  });
}
