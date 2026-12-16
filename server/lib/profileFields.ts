/**
 * The two admin-only fields of one assistant profile, and the temperature limit per role.
 * Pure, so a test can prove that a save keeps the admin text and clears it for a member.
 */
export type ProfileKind = "owner" | "admin" | "member";

// "free" is the owner-only level: the panel adds no topic filter of its own.
export const OPENNESS_VALUES = ["conservative", "clinical", "open", "free"] as const;
export type Openness = (typeof OPENNESS_VALUES)[number];

export function profileFields(kind: ProfileKind, body: { audience?: unknown; openness?: unknown }): { audience: string; openness: Openness } {
  if (kind === "member") return { audience: "", openness: "conservative" };
  // The age/audience field is owner-only. An admin save clears it instead of keeping it.
  const audience = kind === "owner" && typeof body.audience === "string" ? body.audience.trim().slice(0, 300) : "";
  const stored = OPENNESS_VALUES.includes(body.openness as Openness) ? (body.openness as Openness) : "conservative";
  // "free" is the owner's level. An admin save never keeps it.
  const openness = kind === "admin" && stored === "free" ? "open" : stored;
  return { audience, openness };
}

/** The highest temperature a role may use. Only the admin reaches the top of the scale. */
export function temperatureLimit(kind: ProfileKind): number {
  return kind === "admin" ? 2 : 1.2;
}

/** Reads the fields back from a stored row, the way the chat runtime does. */
export function readProfileFields(row: { audience?: unknown; openness?: unknown } | null | undefined, kind: ProfileKind = "admin"): { audience: string; openness: Openness } {
  // A member row never carries the free level, even if a bad row in the database says so.
  const stored = row?.openness as Openness;
  const openness = kind === "member" || !OPENNESS_VALUES.includes(stored) ? "conservative" : stored;
  return { audience: kind === "member" ? "" : typeof row?.audience === "string" ? row.audience : "", openness };
}
