/**
 * Who the panel thinks one account is. The role always comes from the database column
 * `profiles.role`; the only exception is the owner email, which is repaired once on the next
 * message so the panel owner can never end up with a member prompt.
 */
export type ProfileKind = "admin" | "member";

export function isAdminRole(role: string | null | undefined): boolean {
  return role === "admin" || role === "super_admin";
}

/** The prompt profile for one database role. A member role never gets the admin prompt. */
export function profileKindFor(role: string | null | undefined): ProfileKind {
  return isAdminRole(role) ? "admin" : "member";
}

export function sameEmail(a: string | null | undefined, b: string | null | undefined): boolean {
  const left = (a ?? "").trim().toLowerCase();
  const right = (b ?? "").trim().toLowerCase();
  return Boolean(left) && left === right;
}

/**
 * True when the owner email signed in but the row still says member. The caller repairs the row
 * with the service role and uses the admin prompt for this request at once.
 */
export function shouldPromoteOwner(input: {
  role: string | null | undefined;
  email: string | null | undefined;
  ownerEmail: string | null | undefined;
}): boolean {
  return !isAdminRole(input.role) && sameEmail(input.email, input.ownerEmail);
}
