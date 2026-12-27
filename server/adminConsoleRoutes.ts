import type { Hono } from "hono";
import type { AppEnv } from "./env";
import { isUuid, readBody, requireAdmin, requireMember } from "./lib/api";
import { createServiceRoleClient } from "./supabase";
import { notifyMember } from "./push/notifyMember";
import { sendPushToOwner } from "./push/sendPush";

const PACKAGE_FIELDS = "code,title,credits,amount_minor,currency,active,sort_order,updated_at";
// The database check constraint allows open, answered and closed.
const TICKET_STATUSES = new Set(["open", "answered", "closed"]);
const normalizeTicketStatus = (value: string) => value === "pending" ? "answered" : value;

function text(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const result = value.trim();
  return result ? result.slice(0, max) : null;
}

function cardNumber(value: unknown): string | null {
  const raw = text(value, 40);
  if (!raw) return null;
  // Digits with optional single dashes/spaces between groups (e.g. 6037-9977-1234-5678).
  if (!/^[0-9][0-9\-\s]{5,38}[0-9]$/.test(raw)) return null;
  return raw.replace(/\s+/g, "-").replace(/-+/g, "-");
}

type PackageInput = {
  code?: unknown;
  title?: unknown;
  credits?: unknown;
  amountMinor?: unknown;
  currency?: unknown;
  active?: unknown;
  sortOrder?: unknown;
};

function parsePackages(raw: unknown): { ok: true; rows: Array<Record<string, unknown>> } | { ok: false; code: string } {
  const incoming = Array.isArray(raw) ? raw.slice(0, 50) : [];
  const rows: Array<Record<string, unknown>> = [];
  for (const item of incoming as PackageInput[]) {
    const code = typeof item?.code === "string" ? item.code.trim().toLowerCase() : "";
    const title = typeof item?.title === "string" ? item.title.trim().slice(0, 120) : "";
    const credits = Number(item?.credits);
    const amountMinor = Number(item?.amountMinor);
    if (!/^[a-z0-9_-]{2,40}$/.test(code) || !title) return { ok: false, code: "INVALID_PACKAGE" };
    if (!Number.isSafeInteger(credits) || credits <= 0) return { ok: false, code: "INVALID_PACKAGE_CREDITS" };
    if (!Number.isSafeInteger(amountMinor) || amountMinor < 0) return { ok: false, code: "INVALID_PACKAGE_AMOUNT" };
    rows.push({
      code,
      title,
      credits,
      amount_minor: amountMinor,
      currency: typeof item?.currency === "string" && item.currency.trim() ? item.currency.trim().toUpperCase().slice(0, 8) : "IRR",
      active: item?.active !== false,
      sort_order: Number.isSafeInteger(Number(item?.sortOrder)) ? Number(item.sortOrder) : 0,
      updated_at: new Date().toISOString(),
    });
  }
  return rows.length ? { ok: true, rows } : { ok: false, code: "NO_PACKAGES" };
}

/** Payment details, credit packages, broadcast messages and the admin inbox. */
export function registerAdminConsoleRoutes(app: Hono<AppEnv>): void {
  // ---- Payment details (card number the member must pay to) -------------------------------------
  app.get("/api/billing/payment-info", async c => {
    await requireMember(c);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const { data, error } = await svc
      .from("billing_settings")
      .select("card_number,card_holder,updated_at")
      .eq("id", true)
      .maybeSingle();
    if (error) return c.json({ error: "PAYMENT_INFO_READ_FAILED" }, 502);
    return c.json({
      payment: {
        cardNumber: data?.card_number ?? null,
        cardHolder: data?.card_holder ?? null,
        configured: Boolean(data?.card_number),
        updatedAt: data?.updated_at ?? null,
      },
    });
  });

  app.get("/api/admin/billing/payment-info", async c => {
    const auth = await requireAdmin(c);
    const { data, error } = await auth.client
      .from("billing_settings")
      .select("card_number,card_holder,updated_at")
      .eq("id", true)
      .maybeSingle();
    if (error) return c.json({ error: "PAYMENT_INFO_READ_FAILED" }, 502);
    return c.json({
      payment: {
        cardNumber: data?.card_number ?? null,
        cardHolder: data?.card_holder ?? null,
        configured: Boolean(data?.card_number),
        updatedAt: data?.updated_at ?? null,
      },
    });
  });

  app.put("/api/admin/billing/payment-info", async c => {
    const auth = await requireAdmin(c);
    const body = await readBody(c);
    const rawCard = typeof body.cardNumber === "string" ? body.cardNumber.trim() : "";
    const holder = typeof body.cardHolder === "string" ? body.cardHolder.trim().slice(0, 120) : "";
    if (rawCard && !cardNumber(rawCard)) return c.json({ error: "INVALID_CARD_NUMBER" }, 400);
    const { data, error } = await auth.client
      .from("billing_settings")
      .upsert(
        {
          id: true,
          card_number: rawCard ? cardNumber(rawCard) : null,
          card_holder: holder || null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "id" },
      )
      .select("card_number,card_holder,updated_at")
      .single();
    if (error || !data) return c.json({ error: "PAYMENT_INFO_SAVE_FAILED" }, 502);
    await auth.client.from("audit_logs").insert({
      actor_id: auth.user.id,
      action: "admin.billing.payment_info.update",
      metadata: { configured: Boolean(data.card_number) },
    });
    return c.json({
      payment: { cardNumber: data.card_number, cardHolder: data.card_holder, configured: Boolean(data.card_number), updatedAt: data.updated_at },
    });
  });

  // ---- Credit packages (the admin URL; `/api/admin/packages` stays for older clients) -----------
  app.get("/api/admin/billing/packages", async c => {
    const auth = await requireAdmin(c);
    const { data, error, count } = await auth.client
      .from("credit_packages")
      .select(PACKAGE_FIELDS, { count: "exact" })
      .order("sort_order", { ascending: true })
      .limit(100);
    if (error) return c.json({ error: "PACKAGES_READ_FAILED" }, 502);
    return c.json({ packages: data ?? [], total: count ?? (data?.length ?? 0) });
  });

  app.put("/api/admin/billing/packages", async c => {
    const auth = await requireAdmin(c);
    const body = await readBody(c);
    const parsed = parsePackages(body.packages);
    if (!parsed.ok) return c.json({ error: parsed.code }, 400);
    const { error } = await auth.client.from("credit_packages").upsert(parsed.rows, { onConflict: "code" });
    if (error) return c.json({ error: "PACKAGES_SAVE_FAILED" }, 502);
    await auth.client.from("audit_logs").insert({
      actor_id: auth.user.id,
      action: "admin.packages.update",
      metadata: { count: parsed.rows.length },
    });
    return c.json({ saved: parsed.rows.length });
  });

  // ---- Support tickets (members write, admins read) ---------------------------------------------
  app.post("/api/support/tickets", async c => {
    const session = await requireMember(c);
    const body = await readBody(c);
    const subject = text(body.subject, 160);
    const message = text(body.body, 8_000);
    if (!subject || !message) return c.json({ error: "INVALID_TICKET" }, 400);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const { data, error } = await svc
      .from("support_tickets")
      .insert({ owner_id: session.user.id, subject, body: message, status: "open" })
      .select("*")
      .single();
    if (error || !data) return c.json({ error: "TICKET_CREATE_FAILED", detail: error?.message }, 502);
    return c.json({ ticket: data }, 201);
  });

  app.get("/api/support/tickets", async c => {
    const session = await requireMember(c);
    const { data, error } = await session.client
      .from("support_tickets")
      .select("*")
      .eq("owner_id", session.user.id)
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) return c.json({ error: "TICKETS_READ_FAILED" }, 502);
    return c.json({ tickets: data ?? [] });
  });

  // ---- Admin inbox: support tickets + direct messages, with an open counter ---------------------
  app.get("/api/admin/inbox", async c => {
    const auth = await requireAdmin(c);
    const [tickets, messages] = await Promise.all([
      auth.client.from("support_tickets").select("*").order("created_at", { ascending: false }).limit(200),
      auth.client.from("inbox_messages").select("*").order("created_at", { ascending: false }).limit(200),
    ]);
    if (tickets.error) return c.json({ error: "TICKETS_READ_FAILED" }, 502);
    if (messages.error) return c.json({ error: "INBOX_READ_FAILED" }, 502);
    const ticketRows = tickets.data ?? [];
    const messageRows = messages.data ?? [];
    const openTickets = ticketRows.filter(row => (row.status ?? "open") === "open").length;
    const unreadMessages = messageRows.filter(row => !row.read_at).length;
    return c.json({ tickets: ticketRows, messages: messageRows, counts: { openTickets, unreadMessages } });
  });

  app.patch("/api/admin/inbox/:id", async c => {
    const auth = await requireAdmin(c);
    const id = c.req.param("id");
    if (!isUuid(id)) return c.json({ error: "INVALID_TICKET" }, 400);
    const body = await readBody(c);
    const status = normalizeTicketStatus(typeof body.status === "string" ? body.status : "");
    if (!TICKET_STATUSES.has(status)) return c.json({ error: "INVALID_TICKET_STATUS" }, 400);
    const { data, error } = await auth.client
      .from("support_tickets")
      .update({ status })
      .eq("id", id)
      .select("*")
      .maybeSingle();
    if (error) return c.json({ error: "TICKET_UPDATE_FAILED", detail: error.message }, 502);
    if (!data) return c.json({ error: "TICKET_NOT_FOUND" }, 404);
    return c.json({ ticket: data });
  });

  // ---- One ticket as a conversation: thread, admin answer, status ------------------------------
  app.get("/api/admin/inbox/:id", async c => {
    const auth = await requireAdmin(c);
    const id = c.req.param("id");
    if (!isUuid(id)) return c.json({ error: "INVALID_TICKET" }, 400);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const { data: ticket, error } = await svc.from("support_tickets").select("*").eq("id", id).maybeSingle();
    if (error) return c.json({ error: "TICKET_READ_FAILED" }, 502);
    if (!ticket) return c.json({ error: "TICKET_NOT_FOUND" }, 404);
    const [{ data: messages }, { data: member }] = await Promise.all([
      svc.from("support_ticket_messages").select("id,author_kind,author_id,body,created_at").eq("ticket_id", id).order("created_at", { ascending: true }).limit(500),
      svc.from("profiles").select("id,display_name").eq("id", ticket.owner_id).maybeSingle(),
    ]);
    // The first message is stored on the ticket row itself; older tickets have no member row in
    // support_ticket_messages. Without this the thread opens empty even when the ticket has text.
    const base = messages ?? [];
    const originalBody = typeof ticket.body === "string" ? ticket.body.trim() : "";
    const hasOriginal = originalBody.length > 0 && base.some(row => row.author_kind === "member" && String(row.body ?? "").trim() === originalBody);
    const thread = originalBody && !hasOriginal
      ? [{ id: `ticket:${ticket.id}`, author_kind: "member", author_id: ticket.owner_id, body: ticket.body, created_at: ticket.created_at }, ...base]
      : base;
    return c.json({
      ticket: { ...ticket, member_name: member?.display_name ?? null },
      messages: thread,
    });
  });

  app.post("/api/admin/inbox/:id/reply", async c => {
    const auth = await requireAdmin(c);
    const id = c.req.param("id");
    if (!isUuid(id)) return c.json({ error: "INVALID_TICKET" }, 400);
    const body = await readBody(c);
    const message = text(body.body, 8_000);
    if (!message) return c.json({ error: "EMPTY_REPLY" }, 400);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const { data: ticket } = await svc.from("support_tickets").select("id,status,owner_id,subject").eq("id", id).maybeSingle();
    if (!ticket) return c.json({ error: "TICKET_NOT_FOUND" }, 404);

    const { data: saved, error } = await svc
      .from("support_ticket_messages")
      .insert({ ticket_id: id, author_kind: "admin", author_id: auth.user.id, body: message })
      .select("id,author_kind,body,created_at")
      .single();
    if (error || !saved) return c.json({ error: "TICKET_REPLY_FAILED" }, 502);

    const requestedStatus = normalizeTicketStatus(typeof body.status === "string" ? body.status : "");
    const nextStatus = TICKET_STATUSES.has(requestedStatus) ? requestedStatus : "answered";
    await svc
      .from("support_tickets")
      .update({ status: nextStatus, reply: message, replied_at: new Date().toISOString() })
      .eq("id", id);
    // The member gets the same inbox row and push as a direct admin message.
    const notice = await notifyMember(svc, {
      recipientId: String(ticket.owner_id),
      senderId: auth.user.id,
      senderKind: "admin",
      title: `پاسخ تیکت: ${String(ticket.subject ?? "پشتیبانی").slice(0, 120)}`,
      body: message,
      url: "/inbox",
      tag: `ticket-${id}`,
    });
    await auth.client.from("audit_logs").insert({
      actor_id: auth.user.id,
      action: "admin.ticket.reply",
      metadata: { ticket_id: id, status: nextStatus, inbox_message_id: notice.inboxMessageId, push_sent: notice.pushSent },
    });
    return c.json({ message: saved, status: nextStatus, inboxMessageId: notice.inboxMessageId, pushSent: notice.pushSent }, 201);
  });

  // ---- Member side of the same thread ------------------------------------------------------------
  app.get("/api/support/tickets/:id", async c => {
    const session = await requireMember(c);
    const id = c.req.param("id");
    if (!isUuid(id)) return c.json({ error: "INVALID_TICKET" }, 400);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const { data: ticket } = await svc.from("support_tickets").select("id,subject,body,status,created_at").eq("id", id).eq("owner_id", session.user.id).maybeSingle();
    if (!ticket) return c.json({ error: "TICKET_NOT_FOUND" }, 404);
    const { data: messages } = await svc
      .from("support_ticket_messages")
      .select("id,author_kind,body,created_at")
      .eq("ticket_id", id)
      .order("created_at", { ascending: true })
      .limit(500);
    const base = messages ?? [];
    const originalBody = typeof ticket.body === "string" ? ticket.body.trim() : "";
    const hasOriginal = originalBody.length > 0 && base.some(row => row.author_kind === "member" && String(row.body ?? "").trim() === originalBody);
    const thread = originalBody && !hasOriginal
      ? [{ id: `ticket:${ticket.id}`, author_kind: "member", body: ticket.body, created_at: ticket.created_at }, ...base]
      : base;
    return c.json({ ticket, messages: thread });
  });

  app.post("/api/support/tickets/:id/messages", async c => {
    const session = await requireMember(c);
    const id = c.req.param("id");
    if (!isUuid(id)) return c.json({ error: "INVALID_TICKET" }, 400);
    const body = await readBody(c);
    const message = text(body.body, 8_000);
    if (!message) return c.json({ error: "EMPTY_REPLY" }, 400);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const { data: ticket } = await svc.from("support_tickets").select("id").eq("id", id).eq("owner_id", session.user.id).maybeSingle();
    if (!ticket) return c.json({ error: "TICKET_NOT_FOUND" }, 404);
    const { data: saved, error } = await svc
      .from("support_ticket_messages")
      .insert({ ticket_id: id, author_kind: "member", author_id: session.user.id, body: message })
      .select("id,author_kind,body,created_at")
      .single();
    if (error || !saved) return c.json({ error: "TICKET_REPLY_FAILED" }, 502);
    await svc.from("support_tickets").update({ status: "open" }).eq("id", id);
    return c.json({ message: saved }, 201);
  });

  // ---- Broadcast: one message to every member's inbox ------------------------------------------
  app.get("/api/broadcast", async c => {
    const auth = await requireAdmin(c);
    const { data, error } = await auth.client
      .from("inbox_messages")
      .select("id,title,body,sender_kind,created_at")
      .eq("sender_kind", "admin")
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) return c.json({ error: "BROADCAST_READ_FAILED" }, 502);
    return c.json({ broadcasts: data ?? [] });
  });

  app.post("/api/broadcast", async c => {
    const auth = await requireAdmin(c);
    const body = await readBody(c);
    const title = text(body.title, 160);
    const message = text(body.body, 8_000);
    if (!title || !message) return c.json({ error: "INVALID_BROADCAST" }, 400);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const { data: members, error: membersError } = await svc
      .from("profiles")
      .select("id")
      .is("suspended_at", null)
      .limit(1000);
    if (membersError) return c.json({ error: "MEMBERS_READ_FAILED" }, 502);
    const rows = (members ?? []).map(member => ({
      recipient_id: member.id,
      sender_id: auth.user.id,
      sender_kind: "admin",
      title,
      body: message,
    }));
    if (!rows.length) return c.json({ sent: 0, recipients: 0 }, 201);
    const { error } = await svc.from("inbox_messages").insert(rows);
    if (error) return c.json({ error: "BROADCAST_SEND_FAILED" }, 502);
    // Best effort push to every member that allowed notifications; the inbox rows already exist.
    const pushes = await Promise.all(rows.slice(0, 300).map((row) =>
      sendPushToOwner(svc, row.recipient_id, { title, body: message.slice(0, 300), url: "/inbox", tag: "broadcast" }).catch(() => 0),
    ));
    const pushSent = pushes.reduce((sum, count) => sum + count, 0);
    await auth.client.from("audit_logs").insert({
      actor_id: auth.user.id,
      action: "admin.broadcast.send",
      metadata: { recipients: rows.length, push_sent: pushSent },
    });
    return c.json({ sent: rows.length, recipients: rows.length, pushSent }, 201);
  });
}
