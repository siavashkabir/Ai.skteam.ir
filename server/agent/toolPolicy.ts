export type AgentToolName =
  | "workspace_read"
  | "workspace_search"
  | "git_status"
  | "git_diff"
  | "database_schema"
  | "database_query"
  | "workspace_write"
  | "git_branch"
  | "git_commit"
  | "git_push"
  | "pull_request"
  | "database_migration"
  | "terminal";

export type ToolPolicy = {
  readOnly: boolean;
  requiresApproval: boolean;
  enabledByDefault: boolean;
};

export const TOOL_POLICIES: Record<AgentToolName, ToolPolicy> = {
  workspace_read: { readOnly: true, requiresApproval: false, enabledByDefault: true },
  workspace_search: { readOnly: true, requiresApproval: false, enabledByDefault: true },
  git_status: { readOnly: true, requiresApproval: false, enabledByDefault: true },
  git_diff: { readOnly: true, requiresApproval: false, enabledByDefault: true },
  database_schema: { readOnly: true, requiresApproval: false, enabledByDefault: true },
  database_query: { readOnly: true, requiresApproval: false, enabledByDefault: false },
  workspace_write: { readOnly: false, requiresApproval: true, enabledByDefault: true },
  git_branch: { readOnly: false, requiresApproval: true, enabledByDefault: true },
  git_commit: { readOnly: false, requiresApproval: true, enabledByDefault: true },
  git_push: { readOnly: false, requiresApproval: true, enabledByDefault: false },
  pull_request: { readOnly: false, requiresApproval: true, enabledByDefault: false },
  database_migration: { readOnly: false, requiresApproval: true, enabledByDefault: false },
  terminal: { readOnly: false, requiresApproval: true, enabledByDefault: false },
};

export function isAgentToolName(value: string): value is AgentToolName {
  return Object.prototype.hasOwnProperty.call(TOOL_POLICIES, value);
}

export function requiresToolApproval(name: AgentToolName): boolean {
  return TOOL_POLICIES[name].requiresApproval;
}
