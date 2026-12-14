/**
 * The two admin-only fields of one assistant profile, and the temperature limit per role.
 * Pure, so a test can prove that a save keeps the admin text and clears it for a member.
 */
export type ProfileKind = "admin" | "member";

export const OPENNESS_VALUES = ["conservative", "clinical", "open"] as const;
export type Openness = (typeof OPENNESS_VALUES)[number];

export function profileFields(kind: ProfileKind, body: { audience?: unknown; openness?: unknown }): { audience: string; openness: Openness } {
  if (kind !== "admin") return { audience: "", openness: "conservative" };
  const audience = typeof body.audience === "string" ? body.audience.trim().slice(0, 300) : "";
  const openness = OPENNESS_VALUES.includes(body.openness as Openness) ? (body.openness as Openness) : "conservative";
  return { audience, openness };
}

/** The highest temperature a role may use. Only the admin reaches the top of the scale. */
export function temperatureLimit(kind: ProfileKind): number {
  return kind === "admin" ? 2 : 1.2;
}

/** Reads the fields back from a stored row, the way the chat runtime does. */
export function readProfileFields(row: { audience?: unknown; openness?: unknown } | null | undefined): { audience: string; openness: Openness } {
  const openness = OPENNESS_VALUES.includes(row?.openness as Openness) ? (row?.openness as Openness) : "conservative";
  return { audience: typeof row?.audience === "string" ? row.audience : "", openness };
}
