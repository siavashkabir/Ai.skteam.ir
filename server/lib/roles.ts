/**
 * Who the panel thinks one account is. The role always comes from the database column
 * `profiles.role`; the only exception is the owner email, which is repaired once on the next
 * message so the panel owner can never end up with a member prompt.
 *
 * Three prompts exist: member, admin and owner. An admin gets the admin prompt, never the owner's.
 */
export type ProfileKind = "member" | "admin" | "owner";

export function isAdminRole(role: string | null | undefined): boolean {
  return role === "admin" || role === "super_admin";
}

/** True for the panel owner only. Model settings, keys and prompts belong to this role. */
export function isOwnerRole(role: string | null | undefined): boolean {
  return role === "super_admin";
}

/** The prompt profile for one database role. An admin never gets the owner prompt. */
export function profileKindFor(role: string | null | undefined): ProfileKind {
  if (isOwnerRole(role)) return "owner";
  return isAdminRole(role) ? "admin" : "member";
}

export function sameEmail(a: string | null | undefined, b: string | null | undefined): boolean {
  const left = (a ?? "").trim().toLowerCase();
  const right = (b ?? "").trim().toLowerCase();
  return Boolean(left) && left === right;
}

/**
 * True when the owner email signed in but the row still says member. The caller repairs the row
 * with the service role and uses the owner prompt for this request at once.
 */
export function shouldPromoteOwner(input: {
  role: string | null | undefined;
  email: string | null | undefined;
  ownerEmail: string | null | undefined;
}): boolean {
  return !isAdminRole(input.role) && sameEmail(input.email, input.ownerEmail);
}

/**
 * The admin API is split in two. An admin keeps orders, credit and the inbox; every other admin
 * path (models, providers, keys, routing, prompts, tests, backup) is for the owner alone.
 */
const ADMIN_ALLOWED = [
  "/api/admin/orders",
  "/api/admin/order",
  // Order approval lives under billing; packages and payment settings stay with the owner.
  "/api/admin/billing/orders",
  // Video/music invoices: the owner (or an admin) confirms the payment and releases the work.
  "/api/admin/media-orders",
  "/api/admin/inbox",
  "/api/admin/tickets",
  "/api/admin/ticket",
  "/api/admin/members",
  "/api/admin/member",
  "/api/admin/credit",
  "/api/admin/credits",
  // Every admin must be able to enroll and verify a second factor.
  "/api/admin/mfa/enroll",
  "/api/admin/mfa/factors",
  "/api/admin/mfa/verify",
];

/** True when a plain admin may call this path. Pure, so a test can check every route. */
export function adminAllowedPath(path: string): boolean {
  const clean = path.split("?")[0].replace(/\/+$/, "") || "/";
  if (!clean.startsWith("/api/admin/")) return false;
  return ADMIN_ALLOWED.some(prefix => clean === prefix || clean.startsWith(`${prefix}/`));
}

/** The guard decision for one role and path: owner always, admin only on the small allowlist. */
export function canUseAdminPath(role: string | null | undefined, path: string): boolean {
  if (isOwnerRole(role)) return true;
  if (role !== "admin") return false;
  return adminAllowedPath(path);
}
