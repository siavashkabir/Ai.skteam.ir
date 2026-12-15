export type PanelRole = "owner" | "admin" | "member";

/** The one place a database role becomes a panel role. Anything unknown is a member, never an owner. */
export function panelRole(role: string | null | undefined): PanelRole {
  if (role === "super_admin") return "owner";
  if (role === "admin") return "admin";
  return "member";
}

/** Owner-only menu keys: model settings, providers and the owner control room. */
export const OWNER_MENU_KEYS = ["admin", "modelsProviders", "ownerPreview", "providers", "models", "routing", "catalog", "modelTest"] as const;

/** True when this menu key belongs to the owner alone. */
export function isOwnerMenuKey(key: string): boolean {
  return (OWNER_MENU_KEYS as readonly string[]).includes(key);
}

/** The menu a role may see: admin keeps members and inbox, owner sees all, member sees none. */
export function canSeeMenu(role: PanelRole, key: string): boolean {
  if (!isOwnerMenuKey(key)) return true;
  return role === "owner";
}
