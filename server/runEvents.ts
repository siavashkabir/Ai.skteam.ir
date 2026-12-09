export const RUN_EVENT_TYPES = [
  "run.created",
  "run.queued",
  "run.started",
  "run.progress",
  "run.waiting_approval",
  "run.completed",
  "run.failed",
  "run.cancelled",
  "assistant.delta",
  "assistant.completed",
  "tool.started",
  "tool.progress",
  "tool.completed",
  "tool.failed",
  "approval.requested",
  "approval.resolved",
  "artifact.created",
  "usage.updated",
  "heartbeat",
] as const;

export type RunEventType = (typeof RUN_EVENT_TYPES)[number];

export type RunEventPayload = {
  message?: string;
  delta?: string;
  progress?: number;
  title?: string;
  toolName?: string;
  toolCallId?: string;
  approvalId?: string;
  approvalStatus?: "pending" | "approved" | "rejected";
  requiresApproval?: boolean;
  inputPreview?: string;
  outputPreview?: string;
  error?: string;
  artifactId?: string;
  artifactName?: string;
  tokens?: number;
  credits?: number;
  metadata?: Record<string, unknown>;
};

export type RunEvent = {
  id: string;
  runId: string;
  sequence: number;
  type: RunEventType;
  createdAt: string;
  payload: RunEventPayload;
};

export function isRunEventType(value: string): value is RunEventType {
  return (RUN_EVENT_TYPES as readonly string[]).includes(value);
}

export function encodeSseEvent(event: RunEvent): string {
  return [`id: ${event.id}`, `event: ${event.type}`, `data: ${JSON.stringify(event)}`, "", ""].join("\n");
}

export function encodeSseHeartbeat(): string {
  return ["event: heartbeat", `data: ${JSON.stringify({ at: new Date().toISOString() })}`, "", ""].join("\n");
}
