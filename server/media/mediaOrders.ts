import type { SupabaseClient } from "@supabase/supabase-js";
import { runMediaJob, type MediaJobRow, type MediaRunOutcome } from "./mediaRunner";

/**
 * Separate paid orders for video and music.
 *
 * A video or a song is not paid from the chat credit balance. Pressing the create button makes an
 * invoice (status pending_owner_approval). The owner sees the card-to-card payment, approves the
 * invoice for that member, and only then the media job is created and run once. Rejecting an
 * invoice never runs anything.
 *
 * Orders live in media_orders. Without that migration, the same orders are kept in audit_logs
 * (action media.order), so the flow still works.
 */

export const MEDIA_ORDER_TABLE = "media_orders";
export const MEDIA_ORDER_AUDIT_ACTION = "media.order";
export const MEDIA_ORDER_STATUSES = ["pending_owner_approval", "approved", "rejected", "completed", "failed"] as const;
export type MediaOrderStatus = (typeof MEDIA_ORDER_STATUSES)[number];
export type MediaOrderKind = "video.generate" | "music.generate";

/** Fixed price of one video or one song, in Rial. Separate from tokens/credits. */
export const MEDIA_ORDER_PRICES_RIAL: Record<MediaOrderKind, number> = {
  "video.generate": 5_000_000,
  "music.generate": 3_000_000,
};

export type MediaOrder = {
  id: string;
  ownerId: string;
  kind: MediaOrderKind;
  status: MediaOrderStatus;
  prompt: string;
  params: Record<string, unknown>;
  priceMinor: number;
  currency: string;
  jobId: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
  error: string | null;
  createdAt: string;
  updatedAt: string;
};

export type PublicMediaOrder = {
  id: string;
  kind: MediaOrderKind;
  status: MediaOrderStatus;
  prompt: string;
  priceMinor: number;
  currency: string;
  jobId: string | null;
  error: string | null;
  createdAt: string;
  approvedAt: string | null;
};

export type MediaOrderStore = "table" | "audit";

export function isPaidMediaKind(kind: unknown): kind is MediaOrderKind {
  return kind === "video.generate" || kind === "music.generate";
}

export function mediaOrderQuote(kind: MediaOrderKind): { kind: MediaOrderKind; priceMinor: number; currency: string; labelFa: string } {
  return {
    kind,
    priceMinor: MEDIA_ORDER_PRICES_RIAL[kind],
    currency: "IRR",
    labelFa: kind === "video.generate" ? "ساخت فیلم" : "ساخت آهنگ",
  };
}

export function toPublicMediaOrder(order: MediaOrder): PublicMediaOrder {
  return {
    id: order.id,
    kind: order.kind,
    status: order.status,
    prompt: order.prompt,
    priceMinor: order.priceMinor,
    currency: order.currency,
    jobId: order.jobId,
    error: order.error,
    createdAt: order.createdAt,
    approvedAt: order.approvedAt,
  };
}

type OrderDbRow = {
  id: string;
  owner_id: string;
  kind: string;
  status: string;
  prompt: string | null;
  params: unknown;
  price_minor: number | string | null;
  currency: string | null;
  job_id: string | null;
  approved_by: string | null;
  approved_at: string | null;
  error: string | null;
  created_at: string | null;
  updated_at: string | null;
};

function orderFromDb(row: Partial<OrderDbRow> | null | undefined): MediaOrder | null {
  if (!row || !isPaidMediaKind(row.kind)) return null;
  const status = MEDIA_ORDER_STATUSES.includes(row.status as MediaOrderStatus) ? (row.status as MediaOrderStatus) : null;
  if (!status) return null;
  const created = typeof row.created_at === "string" ? row.created_at : new Date().toISOString();
  return {
    id: String(row.id ?? ""),
    ownerId: String(row.owner_id ?? ""),
    kind: row.kind,
    status,
    prompt: typeof row.prompt === "string" ? row.prompt : "",
    params: row.params && typeof row.params === "object" ? (row.params as Record<string, unknown>) : {},
    priceMinor: Number(row.price_minor ?? 0),
    currency: typeof row.currency === "string" ? row.currency : "IRR",
    jobId: typeof row.job_id === "string" ? row.job_id : null,
    approvedBy: typeof row.approved_by === "string" ? row.approved_by : null,
    approvedAt: typeof row.approved_at === "string" ? row.approved_at : null,
    error: typeof row.error === "string" ? row.error : null,
    createdAt: created,
    updatedAt: typeof row.updated_at === "string" ? row.updated_at : created,
  };
}

function orderToDb(order: MediaOrder) {
  return {
    owner_id: order.ownerId,
    kind: order.kind,
    status: order.status,
    prompt: order.prompt,
    params: order.params,
    price_minor: order.priceMinor,
    currency: order.currency,
    job_id: order.jobId,
    approved_by: order.approvedBy,
    approved_at: order.approvedAt,
    error: order.error,
    created_at: order.createdAt,
    updated_at: order.updatedAt,
  };
}

async function writeAuditOrder(svc: SupabaseClient, order: MediaOrder): Promise<void> {
  try {
    await svc.from("audit_logs").insert({
      actor_id: order.approvedBy ?? null,
      action: MEDIA_ORDER_AUDIT_ACTION,
      metadata: { ...orderToDb(order), order_id: order.id },
    });
  } catch { /* audit fallback is best effort */ }
}

/** Reads one order from the table, or folds the newest audit_logs event when the table is missing. */
async function readOrder(svc: SupabaseClient, id: string): Promise<{ order: MediaOrder; store: MediaOrderStore } | null> {
  try {
    const { data, error } = await svc.from(MEDIA_ORDER_TABLE).select("*").eq("id", id).maybeSingle();
    if (!error && data) {
      const order = orderFromDb(data as unknown as Partial<OrderDbRow>);
      if (order) return { order, store: "table" };
    }
  } catch { /* table not migrated yet */ }
  try {
    const { data, error } = await svc
      .from("audit_logs")
      .select("metadata,created_at")
      .eq("action", MEDIA_ORDER_AUDIT_ACTION)
      .order("created_at", { ascending: false })
      .limit(500);
    if (!error) {
      const rows = (data ?? []) as Array<{ metadata?: Record<string, unknown> | null; created_at?: string }>;
      const hit = rows.find(row => row.metadata?.order_id === id || row.metadata?.id === id);
      const order = hit ? orderFromDb({ ...(hit.metadata ?? {}), id } as Partial<OrderDbRow>) : null;
      if (order) return { order, store: "audit" };
    }
  } catch { /* audit fallback */ }
  return null;
}

async function saveOrder(svc: SupabaseClient, store: MediaOrderStore, order: MediaOrder): Promise<void> {
  const row = orderToDb(order);
  if (store === "table") {
    try {
      const { error } = await svc.from(MEDIA_ORDER_TABLE).update(row).eq("id", order.id);
      if (!error) return;
    } catch { /* fall back to an audit event */ }
  }
  await writeAuditOrder(svc, order);
}

export async function createMediaOrder(
  svc: SupabaseClient,
  input: { ownerId: string; kind: MediaOrderKind; prompt: string; params?: Record<string, unknown>; now?: number },
): Promise<{ order: MediaOrder; store: MediaOrderStore } | { error: string }> {
  const quote = mediaOrderQuote(input.kind);
  const stamp = new Date(input.now ?? Date.now()).toISOString();
  const base: MediaOrder = {
    id: "",
    ownerId: input.ownerId,
    kind: input.kind,
    status: "pending_owner_approval",
    prompt: input.prompt.slice(0, 8_000),
    params: input.params ?? {},
    priceMinor: quote.priceMinor,
    currency: quote.currency,
    jobId: null,
    approvedBy: null,
    approvedAt: null,
    error: null,
    createdAt: stamp,
    updatedAt: stamp,
  };
  const row = orderToDb(base);
  try {
    const { data, error } = await svc.from(MEDIA_ORDER_TABLE).insert(row).select("id").single();
    const id = (data as { id?: unknown } | null)?.id;
    if (!error && typeof id === "string" && id) return { order: { ...base, id }, store: "table" };
  } catch { /* table not migrated yet: keep the order in audit_logs */ }
  try {
    const { data, error } = await svc.from("audit_logs").insert({
      actor_id: input.ownerId,
      action: MEDIA_ORDER_AUDIT_ACTION,
      metadata: { ...row, order_id: "" },
    }).select("id").single();
    const id = (data as { id?: unknown } | null)?.id;
    if (!error && typeof id === "string" && id) {
      const order = { ...base, id };
      // Store the order id inside the event too, so later updates find the same order.
      await writeAuditOrder(svc, order);
      return { order, store: "audit" };
    }
  } catch { /* handled by the caller */ }
  return { error: "ORDER_CREATE_FAILED" };
}

export async function listMemberMediaOrders(svc: SupabaseClient, ownerId: string): Promise<PublicMediaOrder[]> {
  const merged = new Map<string, MediaOrder>();
  try {
    const { data, error } = await svc.from(MEDIA_ORDER_TABLE).select("*").eq("owner_id", ownerId).order("created_at", { ascending: false }).limit(50);
    if (!error) {
      for (const raw of data ?? []) {
        const order = orderFromDb(raw as unknown as Partial<OrderDbRow>);
        if (order) merged.set(order.id, order);
      }
    }
  } catch { /* table not migrated */ }
  if (merged.size === 0) {
    try {
      const { data, error } = await svc.from("audit_logs").select("metadata,created_at").eq("action", MEDIA_ORDER_AUDIT_ACTION).order("created_at", { ascending: false }).limit(500);
      if (!error) {
        for (const raw of (data ?? []) as Array<{ metadata?: Record<string, unknown> | null }>) {
          const meta = raw.metadata ?? {};
          if (meta.owner_id !== ownerId) continue;
          const id = String(meta.order_id ?? meta.id ?? "");
          if (!id || merged.has(id)) continue;
          const order = orderFromDb({ ...meta, id } as Partial<OrderDbRow>);
          if (order) merged.set(order.id, order);
        }
      }
    } catch { /* ignore */ }
  }
  return [...merged.values()].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, 50).map(toPublicMediaOrder);
}

export async function listAllMediaOrders(svc: SupabaseClient): Promise<MediaOrder[]> {
  const merged = new Map<string, MediaOrder>();
  try {
    const { data, error } = await svc.from(MEDIA_ORDER_TABLE).select("*").order("created_at", { ascending: false }).limit(200);
    if (!error) {
      for (const raw of data ?? []) {
        const order = orderFromDb(raw as unknown as Partial<OrderDbRow>);
        if (order) merged.set(order.id, order);
      }
    }
  } catch { /* table not migrated */ }
  if (merged.size === 0) {
    try {
      const { data, error } = await svc.from("audit_logs").select("metadata,created_at").eq("action", MEDIA_ORDER_AUDIT_ACTION).order("created_at", { ascending: false }).limit(500);
      if (!error) {
        for (const raw of (data ?? []) as Array<{ metadata?: Record<string, unknown> | null }>) {
          const meta = raw.metadata ?? {};
          const id = String(meta.order_id ?? meta.id ?? "");
          if (!id || merged.has(id)) continue;
          const order = orderFromDb({ ...meta, id } as Partial<OrderDbRow>);
          if (order) merged.set(order.id, order);
        }
      }
    } catch { /* ignore */ }
  }
  return [...merged.values()].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

export async function rejectMediaOrder(svc: SupabaseClient, id: string, adminId: string, now = Date.now()): Promise<{ order: MediaOrder } | { error: string }> {
  const found = await readOrder(svc, id);
  if (!found) return { error: "ORDER_NOT_FOUND" };
  if (found.order.status !== "pending_owner_approval") return { error: "ORDER_NOT_PENDING" };
  const stamp = new Date(now).toISOString();
  const order: MediaOrder = { ...found.order, status: "rejected", approvedBy: adminId, approvedAt: stamp, updatedAt: stamp };
  await saveOrder(svc, found.store, order);
  return { order };
}

export type RunOrderJob = (svc: SupabaseClient, job: MediaJobRow, opts: { allowAllProviders?: boolean }) => Promise<MediaRunOutcome>;

async function defaultRunJob(svc: SupabaseClient, job: MediaJobRow, opts: { allowAllProviders?: boolean }): Promise<MediaRunOutcome> {
  return runMediaJob(svc, job, opts);
}

/**
 * Approves one pending invoice for its own member and only then creates and runs the media job.
 * A non-pending invoice is never run a second time. No credit reservation is made: the price was
 * paid separately from the credit balance.
 */
export async function approveMediaOrder(
  svc: SupabaseClient,
  input: { id: string; adminId: string; now?: number; runJob?: RunOrderJob },
): Promise<{ order: MediaOrder } | { error: string }> {
  const found = await readOrder(svc, input.id);
  if (!found) return { error: "ORDER_NOT_FOUND" };
  if (found.order.status !== "pending_owner_approval") return { error: "ORDER_NOT_PENDING" };
  const now = input.now ?? Date.now();
  const stamp = new Date(now).toISOString();
  let order: MediaOrder = { ...found.order, status: "approved", approvedBy: input.adminId, approvedAt: stamp, updatedAt: stamp, error: null };
  await saveOrder(svc, found.store, order);

  // Create the real job for this member (owner_id is always the invoice owner).
  const params = { ...(order.params ?? {}) };
  const insertPayload = {
    owner_id: order.ownerId,
    kind: order.kind,
    status: "queued",
    idempotency_key: `media-order:${order.id}`,
    prompt: order.prompt,
    params,
    estimated_credits: 0,
    actual_credits: 0,
  };
  let jobId: string | null = null;
  try {
    const { data, error } = await svc.from("media_jobs").insert(insertPayload).select("id").single();
    const id = (data as { id?: unknown } | null)?.id;
    if (error || typeof id !== "string" || !id) {
      const failed: MediaOrder = { ...order, status: "failed", error: "JOB_CREATE_FAILED", updatedAt: new Date(now).toISOString() };
      await saveOrder(svc, found.store, failed);
      return { order: failed };
    }
    jobId = id;
  } catch {
    const failed: MediaOrder = { ...order, status: "failed", error: "JOB_CREATE_FAILED", updatedAt: new Date(now).toISOString() };
    await saveOrder(svc, found.store, failed);
    return { order: failed };
  }

  order = { ...order, jobId, updatedAt: new Date(now).toISOString() };
  await saveOrder(svc, found.store, order);

  // Run for the invoice owner only. Members use the providers the owner marked for members.
  const runJob = input.runJob ?? defaultRunJob;
  let outcome: MediaRunOutcome;
  try {
    outcome = await runJob(svc, {
      id: jobId,
      owner_id: order.ownerId,
      kind: order.kind,
      status: "queued",
      prompt: order.prompt,
      params,
      reservation_id: null,
    }, { allowAllProviders: false });
  } catch (error) {
    outcome = { status: "failed", reason: "MEDIA_RUN_FAILED", detail: error instanceof Error ? error.message.slice(0, 200) : "", attempts: [] };
  }
  const finalStamp = new Date(input.now ?? Date.now()).toISOString();
  const finalOrder: MediaOrder = outcome.status === "succeeded"
    ? { ...order, status: "completed", error: null, updatedAt: finalStamp }
    : { ...order, status: "failed", error: outcome.reason || outcome.detail || "MEDIA_RUN_FAILED", updatedAt: finalStamp };
  await saveOrder(svc, found.store, finalOrder);
  return { order: finalOrder };
}
