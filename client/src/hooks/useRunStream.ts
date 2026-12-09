import { useCallback, useEffect, useRef, useState } from "react";
import { authenticatedFetch } from "@/lib/api";
import { consumeSseResponse } from "@/lib/sse";
import type { RunEvent, RunSnapshot } from "@/types/runEvents";

type ConnectionStatus = "idle" | "connecting" | "connected" | "reconnecting" | "closed" | "error";

type Options = {
  runId: string | null;
  enabled?: boolean;
};

export function useRunStream({ runId, enabled = true }: Options) {
  const [snapshot, setSnapshot] = useState<RunSnapshot | null>(null);
  const [events, setEvents] = useState<RunEvent[]>([]);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const lastEventIdRef = useRef<string | null>(null);
  const retryRef = useRef(1_000);
  const mountedRef = useRef(true);

  const applyEvent = useCallback((event: RunEvent) => {
    lastEventIdRef.current = event.id;
    setEvents((current) => {
      if (current.some((item) => item.id === event.id)) return current;
      return [...current, event].sort((a, b) => a.sequence - b.sequence);
    });

    setSnapshot((current) => {
      if (!current) return current;
      const next: RunSnapshot = {
        ...current,
        run: { ...current.run },
        tools: [...current.tools],
        events: current.events.some((item) => item.id === event.id)
          ? current.events
          : [...current.events, event],
      };

      if (event.type === "run.queued") next.run.status = "queued";
      if (event.type === "run.started") {
        next.run.status = "running";
        next.run.startedAt = event.createdAt;
      }
      if (event.type === "run.progress") {
        next.run.status = "running";
        next.run.progress = Math.max(0, Math.min(100, Number(event.payload.progress ?? 0)));
      }
      if (event.type === "run.waiting_approval") next.run.status = "waiting_approval";
      if (event.type === "run.completed") {
        next.run.status = "completed";
        next.run.progress = 100;
        next.run.completedAt = event.createdAt;
      }
      if (event.type === "run.failed") {
        next.run.status = "failed";
        next.run.error = event.payload.error ?? event.payload.message ?? "RUN_FAILED";
        next.run.completedAt = event.createdAt;
      }
      if (event.type === "run.cancelled") {
        next.run.status = "cancelled";
        next.run.completedAt = event.createdAt;
      }

      if (event.payload.toolCallId) {
        next.tools = next.tools.map((tool) => {
          if (tool.id !== event.payload.toolCallId) return tool;
          if (event.type === "tool.started") {
            return { ...tool, status: "running", startedAt: event.createdAt };
          }
          if (event.type === "tool.completed") {
            return {
              ...tool,
              status: "completed",
              outputPreview: event.payload.outputPreview ?? tool.outputPreview,
              completedAt: event.createdAt,
            };
          }
          if (event.type === "tool.failed") {
            return {
              ...tool,
              status: "failed",
              error: event.payload.error ?? "TOOL_FAILED",
              completedAt: event.createdAt,
            };
          }
          if (event.type === "approval.requested") {
            return { ...tool, status: "waiting_approval", approvalStatus: "pending" };
          }
          if (event.type === "approval.resolved") {
            const approved = event.payload.approvalStatus === "approved";
            return {
              ...tool,
              status: approved ? "running" : "cancelled",
              approvalStatus: event.payload.approvalStatus ?? "rejected",
            };
          }
          return tool;
        });
      }

      return next;
    });
  }, []);

  const loadSnapshot = useCallback(async () => {
    if (!runId) return;
    const response = await authenticatedFetch(`/api/runs/${runId}`);
    if (!response.ok) {
      throw new Error(`RUN_SNAPSHOT_${response.status}`);
    }
    const data = (await response.json()) as RunSnapshot;
    if (!mountedRef.current) return;
    setSnapshot(data);
    setEvents(data.events ?? []);
    const last = [...(data.events ?? [])].sort((a, b) => b.sequence - a.sequence)[0];
    lastEventIdRef.current = last?.id ?? null;
  }, [runId]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      controllerRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!enabled || !runId) {
      setConnectionStatus("idle");
      return;
    }

    let reconnectTimer: number | null = null;
    let attempt = 0;

    const connect = async () => {
      controllerRef.current?.abort();
      const controller = new AbortController();
      controllerRef.current = controller;

      try {
        setError(null);
        setConnectionStatus(attempt === 0 ? "connecting" : "reconnecting");
        if (attempt === 0) await loadSnapshot();

        const query = lastEventIdRef.current ? `?after=${encodeURIComponent(lastEventIdRef.current)}` : "";

        const response = await authenticatedFetch(`/api/runs/${runId}/events${query}`, {
          signal: controller.signal,
          headers: { Accept: "text/event-stream" },
        });

        if (!response.ok) {
          throw new Error(`RUN_STREAM_${response.status}`);
        }

        setConnectionStatus("connected");
        retryRef.current = 1_000;

        await consumeSseResponse(
          response,
          (message) => {
            if (message.retry) {
              retryRef.current = Math.min(15_000, Math.max(1_000, message.retry));
            }
            if (!message.data || message.event === "heartbeat") return;
            try {
              const event = JSON.parse(message.data) as RunEvent;
              applyEvent(event);
            } catch {
              setError("INVALID_RUN_EVENT");
            }
          },
          controller.signal,
        );

        if (!controller.signal.aborted) {
          setConnectionStatus("closed");
        }
      } catch (caught) {
        if (controller.signal.aborted || !mountedRef.current) return;
        setConnectionStatus("error");
        setError(caught instanceof Error ? caught.message : "RUN_STREAM_FAILED");
        attempt += 1;
        const delay = Math.min(15_000, retryRef.current * Math.max(1, attempt));
        reconnectTimer = window.setTimeout(() => {
          void connect();
        }, delay);
      }
    };

    void connect();

    return () => {
      controllerRef.current?.abort();
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
      }
    };
  }, [applyEvent, enabled, loadSnapshot, runId]);

  return {
    snapshot,
    events,
    connectionStatus,
    error,
    reconnect: loadSnapshot,
  };
}
