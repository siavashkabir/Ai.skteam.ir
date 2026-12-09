type SupabaseLike = {
  from: (table: string) => {
    insert: (value: Record<string, unknown>) => PromiseLike<{ error?: unknown }>;
  };
};

const SECRET_KEYS = new Set([
  "authorization",
  "apikey",
  "api_key",
  "apiKey",
  "token",
  "access_token",
  "refresh_token",
  "password",
  "secret",
  "client_secret",
  "encrypted_secret",
]);

export function redactAuditMetadata(input: unknown, depth = 0): unknown {
  if (depth > 5) return "[MAX_DEPTH]";

  if (Array.isArray(input)) {
    return input.slice(0, 50).map((item) => redactAuditMetadata(item, depth + 1));
  }

  if (input && typeof input === "object") {
    const output: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input as Record<string, unknown>).slice(0, 100)) {
      output[key] = SECRET_KEYS.has(key) ? "[REDACTED]" : redactAuditMetadata(value, depth + 1);
    }
    return output;
  }

  if (typeof input === "string") {
    return input.slice(0, 2_000);
  }

  return input;
}

export async function writeAuditEvent(
  client: SupabaseLike,
  event: {
    actorId?: string | null;
    ownerId?: string | null;
    workspaceId?: string | null;
    eventType: string;
    resourceType: string;
    resourceId?: string | null;
    requestId?: string | null;
    ipHash?: string | null;
    userAgent?: string | null;
    outcome?: "success" | "denied" | "failure";
    metadata?: Record<string, unknown>;
  },
): Promise<void> {
  await client.from("audit_events").insert({
    actor_id: event.actorId ?? null,
    owner_id: event.ownerId ?? null,
    workspace_id: event.workspaceId ?? null,
    event_type: event.eventType.slice(0, 120),
    resource_type: event.resourceType.slice(0, 80),
    resource_id: event.resourceId?.slice(0, 200) ?? null,
    request_id: event.requestId?.slice(0, 200) ?? null,
    ip_hash: event.ipHash?.slice(0, 200) ?? null,
    user_agent: event.userAgent?.slice(0, 500) ?? null,
    outcome: event.outcome ?? "success",
    metadata: redactAuditMetadata(event.metadata ?? {}),
  });
}
