import { useCallback, useEffect, useState } from "react";
import { ArrowRight, Inbox, Loader2, RefreshCw, Send } from "lucide-react";
import { authenticatedFetch } from "@/lib/api";
import { useScrollMemory, useSessionState } from "@/lib/persistentState";
import type { Language } from "@/lib/i18n";

type Ticket = { id: string; subject?: string; body?: string; status?: string; created_at?: string; owner_id?: string; member_name?: string | null };
type Message = { id: string; title?: string; body?: string; sender_kind?: string; read_at?: string | null; created_at?: string };
type ThreadMessage = { id: string; author_kind: "member" | "admin"; body: string; created_at: string };

const LABELS: Record<Language, Record<string, string>> = {
  fa: {
    title: "صندوق پیام مدیر", lead: "تیکت‌های پشتیبانی و پیام‌های مستقیم اعضا. روی هر تیکت بزن تا گفت‌وگوی کامل را ببینی و جواب بدهی.",
    tickets: "تیکت‌های پشتیبانی", messages: "پیام‌های ارسالی", open: "باز", pending: "پاسخ داده شده", closed: "بسته",
    empty: "چیزی برای نمایش نیست.", loading: "در حال بارگذاری…", failed: "خواندن صندوق انجام نشد.",
    broadcast: "پیام همگانی", broadcastTitle: "موضوع", broadcastBody: "متن پیام", send: "ارسال به همهٔ اعضا",
    sent: "پیام همگانی ارسال شد.", sendFailed: "ارسال انجام نشد.", close: "بستن تیکت", reopen: "بازکردن دوباره",
    thread: "گفت‌وگوی تیکت", replyHint: "پاسخ مدیر…", reply: "ارسال پاسخ", replyFailed: "ارسال پاسخ انجام نشد.",
    back: "بازگشت به فهرست", status: "وضعیت", noMessages: "پیام دیگری در این تیکت نیست.", admin: "مدیر", member: "عضو",
    openTicket: "بازکردن تیکت", replied: "پاسخ ارسال شد.", statusSaved: "وضعیت ذخیره شد.", statusFailed: "ذخیرهٔ وضعیت انجام نشد.",
  },
  en: {
    title: "Admin inbox", lead: "Support tickets and direct member messages. Open a ticket to read the full thread and answer.",
    tickets: "Support tickets", messages: "Sent messages", open: "Open", pending: "Answered", closed: "Closed",
    empty: "Nothing to show.", loading: "Loading…", failed: "The inbox could not be loaded.",
    broadcast: "Broadcast", broadcastTitle: "Subject", broadcastBody: "Message", send: "Send to all members",
    sent: "The broadcast was sent.", sendFailed: "Sending failed.", close: "Close ticket", reopen: "Reopen",
    thread: "Ticket thread", replyHint: "Admin answer…", reply: "Send answer", replyFailed: "The answer was not sent.",
    back: "Back to the list", status: "Status", noMessages: "No other message in this ticket.", admin: "Admin", member: "Member",
    openTicket: "Open ticket", replied: "The answer was sent.", statusSaved: "Status saved.", statusFailed: "Status was not saved.",
  },
  tr: {
    title: "Yönetici gelen kutusu", lead: "Destek talepleri ve doğrudan üye mesajları. Bir talebi açıp tüm yazışmayı görün ve yanıtlayın.",
    tickets: "Destek talepleri", messages: "Gönderilen mesajlar", open: "Açık", pending: "Yanıtlandı", closed: "Kapalı",
    empty: "Gösterilecek bir şey yok.", loading: "Yükleniyor…", failed: "Gelen kutusu yüklenemedi.",
    broadcast: "Toplu mesaj", broadcastTitle: "Konu", broadcastBody: "Mesaj", send: "Tüm üyelere gönder",
    sent: "Toplu mesaj gönderildi.", sendFailed: "Gönderim başarısız.", close: "Talebi kapat", reopen: "Yeniden aç",
    thread: "Talep yazışması", replyHint: "Yönetici yanıtı…", reply: "Yanıtı gönder", replyFailed: "Yanıt gönderilemedi.",
    back: "Listeye dön", status: "Durum", noMessages: "Bu talepte başka mesaj yok.", admin: "Yönetici", member: "Üye",
    openTicket: "Talebi aç", replied: "Yanıt gönderildi.", statusSaved: "Durum kaydedildi.", statusFailed: "Durum kaydedilemedi.",
  },
};

export default function AdminInbox({ language }: { language: Language }) {
  const t = (key: string) => LABELS[language][key] ?? LABELS.fa[key] ?? key;
  const locale = language === "fa" ? "fa-IR" : language === "tr" ? "tr-TR" : "en-US";
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [counts, setCounts] = useState({ openTickets: 0, unreadMessages: 0 });
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [draft, setDraft] = useState({ title: "", body: "" });
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [openId, setOpenId] = useSessionState<string | null>("sk-admin-inbox-open", null);
  const [thread, setThread] = useState<{ ticket: Ticket; messages: ThreadMessage[] } | null>(null);
  const [threadState, setThreadState] = useState<"idle" | "loading" | "error">("idle");
  const [reply, setReply] = useSessionState<string>("sk-admin-inbox-reply", "");
  const listScrollRef = useScrollMemory<HTMLDivElement>("admin-inbox-list");
  const [replyBusy, setReplyBusy] = useState(false);

  const load = useCallback(async () => {
    setState("loading");
    const response = await authenticatedFetch("/api/admin/inbox");
    if (!response.ok) { setState("error"); return; }
    const payload = (await response.json()) as { tickets: Ticket[]; messages: Message[]; counts: { openTickets: number; unreadMessages: number } };
    setTickets(payload.tickets ?? []);
    setMessages(payload.messages ?? []);
    setCounts(payload.counts ?? { openTickets: 0, unreadMessages: 0 });
    setState("ready");
  }, []);

  useEffect(() => { void load(); }, [load]);

  const openTicket = useCallback(async (id: string) => {
    setOpenId(id);
    setThread(null);
    setThreadState("loading");
    const response = await authenticatedFetch(`/api/admin/inbox/${id}`);
    if (!response.ok) { setThreadState("error"); return; }
    setThread((await response.json()) as { ticket: Ticket; messages: ThreadMessage[] });
    setThreadState("idle");
  }, [setOpenId]);

  // Returning to the inbox reopens the ticket that was open, instead of dropping to the list.
  useEffect(() => { if (openId) void openTicket(openId); /* eslint-disable-line react-hooks/exhaustive-deps */ }, []);

  const setStatus = async (id: string, status: "open" | "answered" | "closed") => {
    const response = await authenticatedFetch(`/api/admin/inbox/${id}`, { method: "PATCH", body: JSON.stringify({ status }) });
    setNotice(response.ok ? t("statusSaved") : t("statusFailed"));
    if (response.ok) {
      setThread(current => (current ? { ...current, ticket: { ...current.ticket, status } } : current));
      await load();
    }
  };

  const sendReply = async () => {
    const id = openId;
    const body = reply.trim();
    if (!id || !body) return;
    setReplyBusy(true);
    const response = await authenticatedFetch(`/api/admin/inbox/${id}/reply`, { method: "POST", body: JSON.stringify({ body }) });
    if (response.ok) {
      setReply("");
      setNotice(t("replied"));
      await openTicket(id);
      await load();
    } else {
      setNotice(t("replyFailed"));
    }
    setReplyBusy(false);
  };

  const broadcast = async () => {
    if (!draft.title.trim() || !draft.body.trim()) return;
    setBusy(true);
    const response = await authenticatedFetch("/api/broadcast", { method: "POST", body: JSON.stringify(draft) });
    setNotice(response.ok ? t("sent") : t("sendFailed"));
    if (response.ok) setDraft({ title: "", body: "" });
    setBusy(false);
  };

  const statusLabel = (status?: string) => status === "closed" ? t("closed") : status === "answered" || status === "pending" ? t("pending") : t("open");

  if (openId) {
    return (
      <div className="admin-grid single-wide">
        <div className="admin-panel">
          <div className="card-title-row">
            <div>
              <span className="eyebrow">{t("thread")}</span>
              <h2 dir="auto">{thread?.ticket.subject ?? t("loading")}</h2>
            </div>
            <button className="sk-ghost" onClick={() => { setOpenId(null); setThread(null); setReply(""); }}>
              <ArrowRight size={15} />{t("back")}
            </button>
          </div>
          {threadState === "loading" && <div className="sk-empty"><Loader2 size={18} className="spin" /><span>{t("loading")}</span></div>}
          {threadState === "error" && <div className="sk-empty" role="alert"><span>{t("failed")}</span></div>}
          {thread && (
            <>
              <div className="ticket-meta">
                <span className={`status-pill ${thread.ticket.status === "closed" ? "status-disabled" : "status-ready"}`}>{statusLabel(thread.ticket.status)}</span>
                {thread.ticket.member_name && <span>{thread.ticket.member_name}</span>}
                {thread.ticket.created_at && <small>{new Date(thread.ticket.created_at).toLocaleString(locale)}</small>}
                <label className="ticket-status">
                  <span>{t("status")}</span>
                  <select value={thread.ticket.status === "pending" ? "answered" : (thread.ticket.status ?? "open")} onChange={event => void setStatus(thread.ticket.id, event.target.value as "open" | "answered" | "closed")}>
                    <option value="open">{t("open")}</option>
                    <option value="answered">{t("pending")}</option>
                    <option value="closed">{t("closed")}</option>
                  </select>
                </label>
              </div>
              <div className="ticket-thread">
                {thread.messages.map(message => (
                  <div className={`ticket-bubble ${message.author_kind}`} key={message.id}>
                    <div className="ticket-bubble-head">
                      <strong>{message.author_kind === "admin" ? t("admin") : t("member")}</strong>
                      <small>{new Date(message.created_at).toLocaleString(locale)}</small>
                    </div>
                    <p dir="auto">{message.body}</p>
                  </div>
                ))}
                {thread.messages.length === 0 && <div className="sk-empty">{t("noMessages")}</div>}
              </div>
              <div className="ticket-reply">
                <textarea rows={4} value={reply} onChange={event => setReply(event.target.value)} placeholder={t("replyHint")} dir="auto" />
                <div className="form-actions">
                  <button className="sk-primary" onClick={() => void sendReply()} disabled={replyBusy || !reply.trim()}>
                    {replyBusy ? <Loader2 size={15} className="spin" /> : <Send size={15} />}{t("reply")}
                  </button>
                </div>
              </div>
            </>
          )}
          {notice && <div className="empty-note"><span>{notice}</span></div>}
        </div>
      </div>
    );
  }

  return (
    <div className="admin-grid single-wide">
      <div className="admin-panel">
        <div className="card-title-row">
          <div><span className="eyebrow">SK Team</span><h2>{t("title")}</h2></div>
          <Inbox size={19} />
        </div>
        <p className="panel-lead">{t("lead")}</p>
        <div className="metrics-grid">
          <div className="metric-card metric-coral"><div className="metric-top"><span>{t("open")}</span></div><strong>{counts.openTickets}</strong><small>{t("tickets")}</small></div>
          <div className="metric-card metric-mint"><div className="metric-top"><span>{t("messages")}</span></div><strong>{counts.unreadMessages}</strong><small>{t("messages")}</small></div>
        </div>

        {state === "loading" && <div className="sk-empty"><Loader2 size={18} className="spin" /><span>{t("loading")}</span></div>}
        {state === "error" && (
          <div className="sk-empty" role="alert"><span>{t("failed")}</span><button className="sk-primary" onClick={() => void load()}><RefreshCw size={15} />{t("loading")}</button></div>
        )}
        {state === "ready" && tickets.length === 0 && messages.length === 0 && <div className="sk-empty">{t("empty")}</div>}

        {state === "ready" && tickets.length > 0 && (
          <div className="inbox-list" style={{ marginTop: 12 }} ref={listScrollRef}>
            {tickets.map(ticket => (
              <button className="inbox-item inbox-item-button" key={ticket.id} onClick={() => void openTicket(ticket.id)}>
                <div className="inbox-item-top">
                  <span className="message-type">{statusLabel(ticket.status)}</span>
                  <small>{ticket.created_at ? new Date(ticket.created_at).toLocaleString(locale) : ""}</small>
                </div>
                <strong dir="auto">{ticket.subject ?? "—"}</strong>
                <p dir="auto">{ticket.body ?? ""}</p>
                <span className="inbox-open-hint">{t("openTicket")} <ArrowRight size={13} /></span>
              </button>
            ))}
          </div>
        )}

        {state === "ready" && messages.length > 0 && (
          <div className="inbox-list" style={{ marginTop: 12 }}>
            {messages.slice(0, 20).map(message => (
              <div className="inbox-item" key={message.id}>
                <div className="inbox-item-top"><span className="message-type">{message.sender_kind ?? "admin"}</span>{!message.read_at && <span className="unread-dot" />}</div>
                <strong dir="auto">{message.title ?? "—"}</strong>
                <p dir="auto">{message.body ?? ""}</p>
              </div>
            ))}
          </div>
        )}

        <div className="settings-panel" style={{ marginTop: 16 }}>
          <div><h2>{t("broadcast")}</h2></div>
          <div className="auth-form">
            <input placeholder={t("broadcastTitle")} value={draft.title} onChange={event => setDraft({ ...draft, title: event.target.value })} />
            <textarea rows={3} placeholder={t("broadcastBody")} value={draft.body} onChange={event => setDraft({ ...draft, body: event.target.value })} />
            <button className="sk-primary" onClick={() => void broadcast()} disabled={busy || !draft.title.trim() || !draft.body.trim()}><Send size={15} />{t("send")}</button>
          </div>
        </div>
        {notice && <div className="empty-note"><span>{notice}</span></div>}
      </div>
    </div>
  );
}
