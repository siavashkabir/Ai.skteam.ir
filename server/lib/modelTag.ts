/**
 * The model tag under an answer. Only an admin may see it, so the rule lives in one small function
 * and every read path uses it. A member always gets null: no model name and no provider name.
 */
export type ModelTag = { modelLabel: string; providerLabel: string | null; latencyMs: number | null };

export type MessageMeta = {
  model?: unknown;
  provider?: unknown;
  latencyMs?: unknown;
  partial?: unknown;
  attempts?: unknown;
};

/** One answer row, as the panel needs it. */
export type TaggedMessage = {
  modelFingerprint: string | null;
  providerLabel: string | null;
  latencyMs: number | null;
};

export function tagForRole(
  actor: string,
  metadata: MessageMeta | null | undefined,
  isAdmin: boolean,
  fingerprint: (model: string) => string,
): TaggedMessage {
  if (!isAdmin || actor !== "assistant") return { modelFingerprint: null, providerLabel: null, latencyMs: null };
  const model = typeof metadata?.model === "string" ? metadata.model : "";
  const provider = typeof metadata?.provider === "string" ? metadata.provider : "";
  const latency = Number(metadata?.latencyMs);
  return {
    modelFingerprint: model ? fingerprint(model) : null,
    // The provider label is the only place a provider name may appear, and only for an admin.
    providerLabel: provider || null,
    latencyMs: Number.isFinite(latency) && latency > 0 ? Math.round(latency) : null,
  };
}

/** Short, human label for the tag under an answer. */
export function modelTagText(tag: { modelFingerprint: string | null; providerLabel: string | null; latencyMs: number | null }): string {
  const parts: string[] = [];
  if (tag.modelFingerprint) parts.push(tag.modelFingerprint);
  if (tag.providerLabel) parts.push(tag.providerLabel);
  if (tag.latencyMs !== null) parts.push(`${(tag.latencyMs / 1000).toFixed(1)}s`);
  return parts.join(" · ");
}
