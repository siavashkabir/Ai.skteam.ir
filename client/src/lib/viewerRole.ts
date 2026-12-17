/**
 * Who the panel says you are. The role comes from the server on every route change; there is no
 * stored copy and no owner fallback. An unknown or missing role is a member.
 */
export type PanelRole = "owner" | "admin" | "member";

export function panelRole(role: string | null | undefined): PanelRole {
  if (role === "super_admin") return "owner";
  if (role === "admin") return "admin";
  return "member";
}

export function isAdminRole(role: string | null | undefined): boolean {
  return panelRole(role) !== "member";
}

/**
 * The role after one server check. A failed or offline check keeps the last known role,
 * so a tab return never drops the owner to the member menu or to the chat page.
 */
export function roleAfterRefresh(current: PanelRole, response: { ok: boolean; role?: string | null }): PanelRole {
  return response.ok ? panelRole(response.role) : current;
}

/** Pages that only a role may open: the admin panel and the local model manager. */
export function panelViewAllowed(role: PanelRole, view: string): boolean {
  if (view === "admin") return role !== "member";
  if (view === "localModels") return role === "owner";
  return true;
}

/** Owner-only menu words: the owner control room and model management. */
export function isOwnerMenuItem(key: string): boolean {
  return ["admin", "ownerPreview", "localModels", "modelsProviders", "providers", "models", "routing", "catalog", "modelTest", "assistant"].includes(key);
}

/** The owner control room is closed to an admin; the member menu is closed to everyone but a member. */
export function menuVisible(role: PanelRole, key: string): boolean {
  if (isOwnerMenuItem(key)) return role === "owner";
  return true;
}

/** A plain admin may open only these panel tabs; anything else falls back to members. */
export function safeAdminTab(role: PanelRole, tab: string): string {
  if (role === "owner") return tab;
  // A plain admin keeps orders, credit and the inbox; every other tab is the owner's.
  return ["orders", "members", "inbox"].includes(tab) ? tab : "members";
}
