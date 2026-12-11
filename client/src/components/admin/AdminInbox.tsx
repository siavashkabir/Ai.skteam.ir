import { useCallback, useEffect, useState } from "react";
import { Inbox, Loader2, RefreshCw, Send } from "lucide-react";
import { authenticatedFetch } from "@/lib/api";
import type { Language } from "@/lib/i18n";

type Ticket = { id: string; subject?: string; body?: string; status?: string; created_at?: string; owner_id?: string };
type Message = { id: string; title?: string; body?: string; sender_kind?: string; read_at?: string | null; created_at?: string };

const LABELS: Record<Language, Record<string, string>> = {
  fa: {
    title: "صندوق پیام مدیر", lead: "تیکت‌های پشتیبانی و پیام‌های مستقیم اعضا. شمارندهٔ تیکت باز در منو نمایش داده می‌شود.",
    tickets: "تیکت‌های پشتیبانی", messages: "پیام‌های ارسالی", open: "باز", pending: "در انتظار", closed: "بسته",
    empty: "چیزی برای نمایش نیست.", loading: "در حال بارگذاری…", failed: "خواندن صندوق انجام نشد.",
    broadcast: "پیام همگانی", broadcastTitle: "موضوع", broadcastBody: "متن پیام", send: "ارسال به همهٔ اعضا",
    sent: "پیام همگانی ارسال شد.", sendFailed: "ارسال انجام نشد.", close: "بستن تیکت", reopen: "بازکردن دوباره",
  },
  en: {
    title: "Admin inbox", lead: "Support tickets and direct member messages. The open-ticket counter shows in the menu.",
    tickets: "Support tickets", messages: "Sent messages", open: "Open", pending: "Pending", closed: "Closed",
    empty: "Nothing to show.", loading: "Loading…", failed: "The inbox could not be loaded.",
    broadcast: "Broadcast", broadcastTitle: "Subject", broadcastBody: "Message", send: "Send to all members",
    sent: "The broadcast was sent.", sendFailed: "Sending failed.", close: "Close ticket", reopen: "Reopen",
  },
  tr: {
    title: "Yönetici gelen kutusu", lead: "Destek talepleri ve doğrudan üye mesajları. Açık talep sayacı menüde görünür.",
    tickets: "Destek talepleri", messages: "Gönderilen mesajlar", open: "Açık", pending: "Bekliyor", closed: "Kapalı",
    empty: "Gösterilecek bir şey yok.", loading: "Yükleniyor…", failed: "Gelen kutusu yüklenemedi.",
    broadcast: "Toplu mesaj", broadcastTitle: "Konu", broadcastBody: "Mesaj", send: "Tüm üyelere gönder",
    sent: "Toplu mesaj gönderildi.", sendFailed: "Gönderim başarısız.", close: "Talebi kapat", reopen: "Yeniden aç",
  },
};

export default function AdminInbox({ language }: { language: Language }) {
  const t = (key: string) => LABELS[language][key] ?? LABELS.fa[key] ?? key;
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [counts, setCounts] = useState({ openTickets: 0, unreadMessages: 0 });
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [draft, setDraft] = useState({ title: "", body: "" });
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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

  const setStatus = async (ticket: Ticket, status: "open" | "closed") => {
    const response = await authenticatedFetch(`/api/admin/inbox/${ticket.id}`, { method: "PATCH", body: JSON.stringify({ status }) });
    if (response.ok) await load();
  };

  const broadcast = async () => {
    if (!draft.title.trim() || !draft.body.trim()) return;
    setBusy(true);
    const response = await authenticatedFetch("/api/broadcast", { method: "POST", body: JSON.stringify(draft) });
    setNotice(response.ok ? t("sent") : t("sendFailed"));
    if (response.ok) setDraft({ title: "", body: "" });
    setBusy(false);
  };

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
          <div className="inbox-list" style={{ marginTop: 12 }}>
            {tickets.map(ticket => (
              <div className="inbox-item" key={ticket.id}>
                <div className="inbox-item-top">
                  <span className="message-type">{ticket.status === "closed" ? t("closed") : ticket.status === "pending" ? t("pending") : t("open")}</span>
                  <small>{ticket.created_at ? new Date(ticket.created_at).toLocaleString(language === "fa" ? "fa-IR" : language === "tr" ? "tr-TR" : "en-US") : ""}</small>
                </div>
                <strong dir="auto">{ticket.subject ?? "—"}</strong>
                <p dir="auto">{ticket.body ?? ""}</p>
                <button className="sk-ghost" onClick={() => void setStatus(ticket, ticket.status === "closed" ? "open" : "closed")}>
                  {ticket.status === "closed" ? t("reopen") : t("close")}
                </button>
              </div>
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
