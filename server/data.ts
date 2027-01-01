import type { Hono } from "hono";
import type { AppEnv } from "./env";
import { isUuid, readBody, requireMember } from "./lib/api";
import { makeWorkspaceSlug } from "./lib/slug";
import { createServiceRoleClient } from "./supabase";
import { grantFreeCredits } from "./lib/freeGrant";
import { usageBreakdownForUser } from "./turso";
import { summarizeUsage } from "./lib/usageSummary";
import { usageBreakdownFromSupabase } from "./lib/usageFallback";
import { panelRole } from "./lib/panelRole";
import { shouldPromoteOwner } from "./lib/roles";
import { env } from "./env";

/** Profile pictures stay small so a phone picture still loads fast. */
const MAX_AVATAR_BYTES = 5 * 1024 * 1024;

export function registerDataRoutes(app: Hono<AppEnv>) {
  // What the assistant can do, without a model name: the panel and the public pages may both ask.
  // The counts come from the database, so "0 ready" always has a reason.
  app.get("/api/models", async c => {
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const { data: chips } = await svc.from("ai_model_categories").select("category,model_id,enabled").eq("enabled", true).limit(20_000);
    const { data: models } = await svc.from("ai_models").select("id,enabled,provider_connection_id").eq("enabled", true).limit(2000);
    const { data: providers } = await svc.from("provider_connections").select("id,enabled").eq("enabled", true).limit(100);
    const { data: keys } = await svc.from("ai_provider_keys").select("provider_connection_id,status").eq("status", "active").limit(2000);
    const connected = new Set((keys ?? []).map(row => String(row.provider_connection_id)));
    const readyModels = new Set((models ?? []).filter(row => connected.has(String(row.provider_connection_id))).map(row => String(row.id)));
    const readyByCategory: Record<string, number> = {};
    for (const category of ["chat", "coding", "image", "video", "music", "voice"]) readyByCategory[category] = 0;
    for (const chip of chips ?? []) {
      const category = String(chip.category);
      if (!(category in readyByCategory)) continue;
      if (!readyModels.has(String(chip.model_id))) continue;
      readyByCategory[category] += 1;
    }
    return c.json({
      assistant: "دستیار هوشمند SK",
      available: Object.fromEntries(Object.entries(readyByCategory).map(([category, count]) => [category, count > 0])),
      ready: readyByCategory,
      providersConnected: (providers ?? []).filter(row => connected.has(String(row.id))).length,
      note: "نام مدل‌ها نمایش داده نمی‌شود؛ فقط آمادگی هر گروه.",
    });
  });

  app.get("/api/profile", async c => {
    const session = await requireMember(c);
    const { data, error } = await session.client.from("profiles").select("id,display_name,preferred_language,role,email_verified_at,suspended_at,avatar_url").eq("id", session.user.id).maybeSingle();
    if (error) return c.json({ error: "PROFILE_READ_FAILED" }, 502);
    // Every client loads the profile right after sign-in, so this is the reliable place to make sure
    // a new member actually received the joining credits (the database trigger may not exist yet).
    const svc = createServiceRoleClient();
    const credits = svc ? await grantFreeCredits(svc, session.user.id).catch(() => null) : null;
    // The avatar is a private file: the client gets the file id and asks for a short-lived URL.
    const avatar = typeof data?.avatar_url === "string" && data.avatar_url.startsWith("file:")
      ? data.avatar_url.slice(5)
      : null;
    return c.json({ profile: { ...data, avatar_file_id: avatar }, credits });
  });

  // The role the panel may act on. Read from the token's own profile row on every call, never cached.
  app.get("/api/auth/role", async c => {
    const session = await requireMember(c);
    const { data, error } = await session.client.from("profiles").select("role").eq("id", session.user.id).maybeSingle();
    if (error) return c.json({ error: "ROLE_READ_FAILED" }, 502);
    let storedRole = (data as { role?: string | null } | null)?.role ?? null;
    // The owner email can never be locked out of the owner panel by a wrong row.
    if (shouldPromoteOwner({ role: storedRole, email: session.user.email, ownerEmail: env.OWNER_EMAIL })) {
      const svc = createServiceRoleClient();
      if (svc) {
        await svc.from("profiles").update({ role: "super_admin" }).eq("id", session.user.id);
        storedRole = "super_admin";
      }
    }
    const role = panelRole(storedRole);
    c.header("Cache-Control", "no-store");
    return c.json({ role: role === "owner" ? "super_admin" : role, panelRole: role });
  });

  app.patch("/api/profile", async c => {
    const reqBody = await readBody(c);
    const session = await requireMember(c);
    const update: Record<string, string> = {};
    if (typeof reqBody?.displayName === "string") update.display_name = reqBody.displayName.trim().slice(0, 120);
    if (["fa", "en", "tr"].includes(reqBody?.preferredLanguage)) update.preferred_language = reqBody.preferredLanguage;
    if (Object.keys(update).length === 0) return c.json({ error: "INVALID_PROFILE_UPDATE" }, 400);
    const { data, error } = await session.client.from("profiles").update(update).eq("id", session.user.id).select("id,display_name,preferred_language,role").single();
    if (error || !data) return c.json({ error: "PROFILE_UPDATE_FAILED" }, 502);
    return c.json({ profile: data });
  });

  // ---- Profile picture: a private file that belongs to the account (or set by an admin) --------
  app.post("/api/profile/avatar", async c => {
    const session = await requireMember(c);
    const body = await readBody(c);
    const fileId = typeof body.fileId === "string" ? body.fileId : "";
    if (!isUuid(fileId)) return c.json({ error: "INVALID_FILE" }, 400);

    // A member may change only their own picture; an admin may change any member's picture.
    const targetId = isUuid(body.userId) && body.userId !== session.user.id ? body.userId : session.user.id;
    if (targetId !== session.user.id) {
      const { data: actor } = await session.client.from("profiles").select("role").eq("id", session.user.id).maybeSingle();
      if (actor?.role !== "super_admin" && actor?.role !== "admin") return c.json({ error: "FORBIDDEN" }, 403);
      const { data: target } = await session.client.from("profiles").select("id").eq("id", targetId).maybeSingle();
      if (!target) return c.json({ error: "PROFILE_NOT_FOUND" }, 404);
    }

    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const { data: file } = await svc
      .from("files")
      .select("id,owner_id,mime_type,size_bytes")
      .eq("id", fileId)
      .maybeSingle();
    if (!file) return c.json({ error: "FILE_NOT_FOUND" }, 404);
    // Only the picture of the account owner is accepted, so nobody can point at another member's file.
    // The picture may be uploaded by the account owner or by the admin who sets it.
    if (file.owner_id !== targetId && file.owner_id !== session.user.id) return c.json({ error: "FILE_NOT_OWNED" }, 403);
    if (!String(file.mime_type ?? "").startsWith("image/")) return c.json({ error: "NOT_AN_IMAGE" }, 415);
    if (Number(file.size_bytes ?? 0) > MAX_AVATAR_BYTES) return c.json({ error: "IMAGE_TOO_LARGE" }, 413);

    const { error } = await svc.from("profiles").update({ avatar_url: `file:${fileId}` }).eq("id", targetId);
    if (error) return c.json({ error: "AVATAR_SAVE_FAILED" }, 502);
    return c.json({ avatarFileId: fileId });
  });

  // The browser may ask for the picture directly. No picture is a normal answer, not 404:
  // the client then shows the first letter of the name on a coloured background.
  app.get("/api/profile/avatar", async c => {
    const session = await requireMember(c);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const target = typeof c.req.query("userId") === "string" && isUuid(c.req.query("userId")) ? String(c.req.query("userId")) : session.user.id;
    if (target !== session.user.id) {
      const { data: actor } = await session.client.from("profiles").select("role").eq("id", session.user.id).maybeSingle();
      if (actor?.role !== "admin" && actor?.role !== "super_admin") return c.json({ error: "FORBIDDEN" }, 403);
    }
    const { data: profile } = await svc.from("profiles").select("avatar_url,display_name").eq("id", target).maybeSingle();
    const fileId = typeof profile?.avatar_url === "string" && profile.avatar_url.startsWith("file:") ? profile.avatar_url.slice(5) : null;
    if (!fileId) return c.json({ avatarFileId: null, url: null, initial: String(profile?.display_name ?? "").trim().slice(0, 1) || null });
    const { data: file } = await svc.from("files").select("object_key").eq("id", fileId).maybeSingle();
    const { data: signed } = file?.object_key ? await svc.storage.from("sk-private-files").createSignedUrl(String(file.object_key), 3600) : { data: null };
    return c.json({ avatarFileId: fileId, url: signed?.signedUrl ?? null, initial: String(profile?.display_name ?? "").trim().slice(0, 1) || null });
  });

  app.delete("/api/profile/avatar", async c => {
    const session = await requireMember(c);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const { error } = await svc.from("profiles").update({ avatar_url: null }).eq("id", session.user.id);
    if (error) return c.json({ error: "AVATAR_SAVE_FAILED" }, 502);
    return c.body(null, 204);
  });

  // ---- Usage numbers for the member: today and the last seven days, by category only -----------
  app.get("/api/usage/summary", async c => {
    const session = await requireMember(c);
    // Only this member's rows: the panel must never show another member's usage.
    const svc = createServiceRoleClient();
    let rows = await usageBreakdownForUser(session.user.id, 7);
    let source: "turso" | "supabase" | null = rows !== null ? "turso" : null;
    // Turso is not connected on this deployment: read real numbers from Supabase instead.
    if (rows === null && svc) {
      rows = await usageBreakdownFromSupabase(svc, session.user.id, 7);
      if (rows !== null) source = "supabase";
    }
    const { data: total } = svc ? await svc.rpc("credit_balance", { p_owner: session.user.id }) : { data: null };
    const today = new Date().toISOString().slice(0, 10);
    const view = summarizeUsage(rows ?? [], today);
    return c.json({
      configured: rows !== null,
      source,
      ...(rows === null ? { note: "Turso وصل نیست و خواندن دادهٔ جایگزین از Supabase هم ناموفق بود؛ این اعداد واقعی نیستند." } : {}),
      balance: total !== null && total !== undefined ? Number(total) : null,
      ...view,
    });
  });

  app.get("/api/workspaces", async c => {
    const session = await requireMember(c);
    const { data, error } = await session.client.from("workspaces").select("id,name,slug,description,policy,created_at,updated_at").order("updated_at", { ascending: false }).limit(100);
    if (error) return c.json({ error: "WORKSPACE_READ_FAILED" }, 502);
    return c.json({ workspaces: data ?? [] });
  });

  app.post("/api/workspaces", async c => {
    const reqBody = await readBody(c);
    const session = await requireMember(c);
    const name = typeof reqBody?.name === "string" ? reqBody.name.trim() : "";
    const requested = typeof reqBody?.slug === "string" && reqBody.slug.trim() ? reqBody.slug : name;
    const description = typeof reqBody?.description === "string" ? reqBody.description.trim() : null;
    if (!name) return c.json({ error: "INVALID_WORKSPACE" }, 400);
    // A Persian-only name has no ASCII letters, so the slug would be empty. The helper always returns one.
    let slug = makeWorkspaceSlug(requested);
    let created = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const { data, error } = await session.client.from("workspaces").insert({ owner_id: session.user.id, name, slug, description }).select("id,name,slug,description,policy,created_at,updated_at").single();
      if (!error && data) { created = data; break; }
      // 23505 = the owner already has this slug. Try again with a new tail.
      if (error?.code !== "23505") return c.json({ error: "WORKSPACE_CREATE_FAILED", detail: error?.code ?? null }, 409);
      slug = makeWorkspaceSlug(requested);
    }
    if (!created) return c.json({ error: "WORKSPACE_CREATE_FAILED" }, 409);
    return c.json({ workspace: created }, 201);
  });

  const unreadFor = async (client: { from: (table: string) => any }): Promise<number> => {
    const { count, error } = await client.from("inbox_messages").select("id", { count: "exact", head: true }).is("read_at", null);
    return error ? 0 : Number(count ?? 0);
  };

  app.get("/api/inbox", async c => {
    const session = await requireMember(c);
    const { data, error } = await session.client.from("inbox_messages").select("id,sender_id,sender_kind,title,body,read_at,created_at").order("created_at", { ascending: false }).limit(100);
    if (error) return c.json({ error: "INBOX_READ_FAILED" }, 502);
    const messages = data ?? [];
    const unread = await unreadFor(session.client);
    return c.json({ messages, unread });
  });

  // Lightweight counter for the bell and the sidebar badge, refreshed by the panel.
  app.get("/api/inbox/unread", async c => {
    const session = await requireMember(c);
    const unread = await unreadFor(session.client);
    c.header("Cache-Control", "no-store");
    return c.json({ unread });
  });

  app.post("/api/inbox/:id/read", async c => {
    const session = await requireMember(c);
    const { data, error } = await session.client.from("inbox_messages").update({ read_at: new Date().toISOString() }).eq("id", c.req.param("id")).select("id,read_at").maybeSingle();
    if (error || !data) return c.json({ error: "INBOX_MESSAGE_NOT_FOUND" }, 404);
    const unread = await unreadFor(session.client);
    return c.json({ message: data, unread });
  });

  app.get("/api/usage", async c => {
    const session = await requireMember(c);
    const { data, error } = await session.client.from("credits_ledger").select("id,kind,amount,note,created_at,job_id,order_id").order("created_at", { ascending: false }).limit(200);
    if (error) return c.json({ error: "LEDGER_READ_FAILED" }, 502);
    const entries = data ?? [];
    // The balance covers the whole ledger, not just the 200 most recent entries shown here.
    const svc = createServiceRoleClient();
    const { data: total } = svc ? await svc.rpc("credit_balance", { p_owner: session.user.id }) : { data: null };
    const balance = total !== null && total !== undefined ? Number(total) : entries.reduce((sum, entry) => sum + Number(entry.amount), 0);
    return c.json({ balance, entries });
  });

  app.get("/api/orders", async c => {
    const session = await requireMember(c);
    const { data, error } = await session.client.from("payment_orders").select("id,status,package_code,credits,amount_minor,currency,metadata,paid_at,created_at").order("created_at", { ascending: false }).limit(100);
    if (error) return c.json({ error: "ORDERS_READ_FAILED" }, 502);
    const orders = (data ?? []).map(order => {
      const metadata = order.metadata && typeof order.metadata === "object" ? order.metadata as Record<string, unknown> : {};
      return {
        ...order,
        receipt_object_key: typeof metadata.receipt_object_key === "string" ? metadata.receipt_object_key : null,
        approved_at: typeof metadata.approved_at === "string" ? metadata.approved_at : order.paid_at,
      };
    });
    return c.json({ orders });
  });

  app.get("/api/packages", async c => {
    const session = await requireMember(c);
    const { data, error } = await session.client.from("credit_packages").select("code,title,credits,amount_minor,currency,sort_order").eq("active", true).order("sort_order", { ascending: true }).limit(50);
    if (error) return c.json({ error: "PACKAGES_READ_FAILED" }, 502);
    return c.json({ packages: data ?? [] });
  });

  // Price and credits come from the package the owner configured, never from the browser.
  app.post("/api/orders", async c => {
    const reqBody = await readBody(c);
    const session = await requireMember(c);
    const packageCode = typeof reqBody?.packageCode === "string" ? reqBody.packageCode.trim() : "";
    const receiptObjectKey = typeof reqBody?.receiptObjectKey === "string" && reqBody.receiptObjectKey.trim() ? reqBody.receiptObjectKey.trim() : null;
    if (!packageCode) return c.json({ error: "INVALID_ORDER" }, 400);
    if (receiptObjectKey && (receiptObjectKey.length > 300 || !receiptObjectKey.startsWith(`${session.user.id}/`))) return c.json({ error: "INVALID_RECEIPT" }, 400);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const { data: pack } = await svc.from("credit_packages").select("code,credits,amount_minor,currency").eq("code", packageCode).eq("active", true).maybeSingle();
    if (!pack) return c.json({ error: "PACKAGE_NOT_FOUND" }, 404);
    const { count } = await session.client.from("payment_orders").select("id", { count: "exact", head: true }).eq("owner_id", session.user.id).in("status", ["pending", "redirected"]);
    if ((count ?? 0) >= 5) return c.json({ error: "TOO_MANY_PENDING_ORDERS" }, 409);
    const { data, error } = await session.client.from("payment_orders").insert({
      owner_id: session.user.id,
      status: "pending",
      package_code: pack.code,
      credits: pack.credits,
      amount_minor: pack.amount_minor,
      currency: pack.currency,
      gateway: "manual",
      callback_token: crypto.randomUUID(),
      idempotency_key: typeof reqBody?.idempotencyKey === "string" && reqBody.idempotencyKey.trim()
        ? reqBody.idempotencyKey.trim().slice(0, 200)
        : crypto.randomUUID(),
      metadata: receiptObjectKey ? { receipt_object_key: receiptObjectKey } : {},
    }).select("id,status,package_code,credits,amount_minor,currency,metadata,created_at").single();
    if (error || !data) return c.json({ error: "ORDER_CREATE_FAILED" }, 409);
    return c.json({ order: { ...data, receipt_object_key: receiptObjectKey } }, 201);
  });
}
