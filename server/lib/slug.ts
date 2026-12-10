const MAX_SLUG = 48;

/** URL-safe ASCII form of a name. Persian and Arabic letters have no ASCII form, so they disappear. */
export function slugFrom(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_SLUG)
    .replace(/-+$/g, "");
}

/**
 * A workspace slug that is always usable, even when the name is written only in Persian.
 * The fallback keeps the name's ASCII part when it exists and adds a short random tail.
 */
export function makeWorkspaceSlug(name: string, fallbackId: string = crypto.randomUUID()): string {
  const base = slugFrom(name).slice(0, MAX_SLUG - 7).replace(/-+$/g, "");
  const tail = fallbackId.replace(/[^a-z0-9]/gi, "").toLowerCase().slice(0, 6) || "x";
  if (!base) return `ws-${tail}`;
  return `${base}-${tail}`;
}
