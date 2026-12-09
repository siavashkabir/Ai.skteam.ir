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

export type RunStatus =
  | "queued"
  | "running"
  | "waiting_approval"
  | "completed"
  | "failed"
  | "cancelled";

export type ToolStatus =
  | "pending"
  | "running"
  | "waiting_approval"
  | "completed"
  | "failed"
  | "cancelled";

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

export type AgentRun = {
  id: string;
  workspaceId: string | null;
  conversationId: string | null;
  status: RunStatus;
  title: string | null;
  progress: number;
  error: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
};

export type ToolCall = {
  id: string;
  runId: string;
  sequence: number;
  toolName: string;
  status: ToolStatus;
  requiresApproval: boolean;
  approvalStatus: "pending" | "approved" | "rejected" | null;
  inputPreview: string | null;
  outputPreview: string | null;
  error: string | null;
  startedAt: string | null;
  completedAt: string | null;
};

export type RunSnapshot = {
  run: AgentRun;
  tools: ToolCall[];
  events: RunEvent[];
};
