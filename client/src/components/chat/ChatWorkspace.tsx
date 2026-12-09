import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Archive, ArchiveRestore, Check, Copy, MessageSquare, Menu, Pencil, Plus, RefreshCw, Search, Send, Square, Trash2, X } from "lucide-react";
import { Streamdown } from "streamdown";
import { supabase } from "@/lib/supabase";
import { authenticatedFetch } from "@/lib/api";
import { ChatApiError, streamChat } from "@/lib/chatStream";

type Language = "fa" | "en" | "tr";
type Conversation = { id: string; title: string; updated_at: string; archived_at?: string | null; snippet?: string | null };
type ChatMessage = { id: string; role: "user" | "assistant" | "error"; text: string; partial?: boolean };

const strings: Record<Language, Record<string, string>> = {
  fa: {
    newChat: "گفت‌وگوی جدید", search: "جست‌وجو در گفت‌وگوها", empty: "هنوز گفت‌وگویی نیست.", archivedTab: "بایگانی", activeTab: "فعال",
    heroTitle: "امروز چه کمکی می‌خواهید؟", heroText: "سؤال بپرسید، متن بنویسید یا کد بخواهید. هر پیام در حساب خصوصی شما ذخیره می‌شود.",
    placeholder: "پیام خود را بنویسید…", send: "ارسال", stop: "توقف", regenerate: "تولید دوباره", copy: "کپی", copied: "کپی شد",
    rename: "تغییر نام", archive: "بایگانی", unarchive: "خارج‌کردن از بایگانی", remove: "حذف", removeConfirm: "این گفت‌وگو برای همیشه حذف شود؟",
    credits: "اعتبار", thinking: "در حال نوشتن…", partial: "پاسخ ناتمام (متوقف شد)", menu: "فهرست گفت‌وگوها", close: "بستن", loading: "در حال بارگذاری…",
    AI_NOT_CONFIGURED: "اتصال هوش مصنوعی هنوز آماده نیست. مدیر باید Provider را فعال کند و مدل پیش‌فرض آن را ثبت کند. پیام شما ذخیره شد.",
    INSUFFICIENT_CREDITS: "اعتبار شما کافی نیست. برای ادامه اعتبار تهیه کنید.",
    RATE_LIMITED: "درخواست‌ها زیاد است؛ کمی صبر کنید و دوباره امتحان کنید.",
    ACCOUNT_SUSPENDED: "حساب شما به‌صورت موقت محدود شده است.",
    UNAUTHORIZED: "نشست شما تمام شده؛ دوباره وارد شوید.",
    INVALID_MESSAGE: "پیام خالی است یا بیش از حد طولانی است.",
    GENERIC: "اجرای درخواست انجام نشد. دوباره تلاش کنید.",
  },
  en: {
    newChat: "New chat", search: "Search conversations", empty: "No conversations yet.", archivedTab: "Archived", activeTab: "Active",
    heroTitle: "How can I help today?", heroText: "Ask a question, write text, or request code. Every message is saved in your private account.",
    placeholder: "Write your message…", send: "Send", stop: "Stop", regenerate: "Regenerate", copy: "Copy", copied: "Copied",
    rename: "Rename", archive: "Archive", unarchive: "Unarchive", remove: "Delete", removeConfirm: "Delete this conversation permanently?",
    credits: "Credits", thinking: "Writing…", partial: "Incomplete answer (stopped)", menu: "Conversations", close: "Close", loading: "Loading…",
    AI_NOT_CONFIGURED: "The AI connection is not ready yet. An admin must enable a Provider and set its default model. Your message was saved.",
    INSUFFICIENT_CREDITS: "You do not have enough credits. Get more credits to continue.",
    RATE_LIMITED: "Too many requests. Wait a moment and try again.",
    ACCOUNT_SUSPENDED: "Your account is temporarily restricted.",
    UNAUTHORIZED: "Your session has ended. Please sign in again.",
    INVALID_MESSAGE: "The message is empty or too long.",
    GENERIC: "The request failed. Please try again.",
  },
  tr: {
    newChat: "Yeni sohbet", search: "Sohbetlerde ara", empty: "Henüz sohbet yok.", archivedTab: "Arşiv", activeTab: "Aktif",
    heroTitle: "Bugün nasıl yardımcı olabilirim?", heroText: "Soru sorun, metin yazdırın veya kod isteyin. Her mesaj özel hesabınızda saklanır.",
    placeholder: "Mesajınızı yazın…", send: "Gönder", stop: "Durdur", regenerate: "Yeniden üret", copy: "Kopyala", copied: "Kopyalandı",
    rename: "Yeniden adlandır", archive: "Arşivle", unarchive: "Arşivden çıkar", remove: "Sil", removeConfirm: "Bu sohbet kalıcı olarak silinsin mi?",
    credits: "Kredi", thinking: "Yazıyor…", partial: "Yarım cevap (durduruldu)", menu: "Sohbetler", close: "Kapat", loading: "Yükleniyor…",
    AI_NOT_CONFIGURED: "Yapay zekâ bağlantısı henüz hazır değil. Yönetici bir sağlayıcıyı etkinleştirip varsayılan modelini ayarlamalı. Mesajınız kaydedildi.",
    INSUFFICIENT_CREDITS: "Krediniz yetersiz. Devam etmek için kredi alın.",
    RATE_LIMITED: "Çok fazla istek. Biraz bekleyip tekrar deneyin.",
    ACCOUNT_SUSPENDED: "Hesabınız geçici olarak kısıtlandı.",
    UNAUTHORIZED: "Oturumunuz sona erdi. Lütfen tekrar giriş yapın.",
    INVALID_MESSAGE: "Mesaj boş veya çok uzun.",
    GENERIC: "İstek başarısız oldu. Tekrar deneyin.",
  },
};

export default function ChatWorkspace({ language }: { language: Language }) {
  const t = useCallback((key: string) => strings[language][key] ?? strings.fa[key] ?? key, [language]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | undefined>();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [search, setSearch] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [sending, setSending] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [balance, setBalance] = useState<number | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const activeIdRef = useRef<string | undefined>(undefined);
  activeIdRef.current = activeId;

  const errorText = useCallback((code: string) => t(code) !== code ? t(code) : t("GENERIC"), [t]);

  const loadConversations = useCallback(async () => {
    const params = new URLSearchParams();
    if (search.trim()) params.set("search", search.trim());
    if (showArchived) params.set("archived", "true");
    const response = await authenticatedFetch(`/api/v1/conversations?${params.toString()}`);
    if (!response.ok) return;
    const payload = (await response.json()) as { conversations: Conversation[] };
    setConversations(payload.conversations);
  }, [search, showArchived]);

  const loadBalance = useCallback(async () => {
    const response = await authenticatedFetch("/api/usage");
    if (!response.ok) return;
    const payload = (await response.json()) as { balance?: number };
    if (typeof payload.balance === "number") setBalance(payload.balance);
  }, []);

  const openConversation = useCallback(async (id: string) => {
    setActiveId(id);
    setSidebarOpen(false);
    setLoadingMessages(true);
    try {
      const response = await authenticatedFetch(`/api/v1/conversations/${id}/messages?limit=200`);
      if (!response.ok) return;
      const payload = (await response.json()) as { messages: Array<{ id: string; actor: string; body: string; metadata?: { partial?: boolean } | null }> };
      if (activeIdRef.current !== id) return;
      setMessages(payload.messages.filter(m => m.actor === "member" || m.actor === "assistant").map(m => ({ id: m.id, role: m.actor === "member" ? "user" : "assistant", text: m.body, partial: m.metadata?.partial === true })));
    } finally {
      setLoadingMessages(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadConversations(); }, search ? 300 : 0);
    return () => window.clearTimeout(timer);
  }, [loadConversations, search]);

  const didAutoOpen = useRef(false);
  useEffect(() => {
    if (didAutoOpen.current || conversations.length === 0 || activeId || search || showArchived) return;
    didAutoOpen.current = true;
    void openConversation(conversations[0].id);
  }, [conversations, activeId, search, showArchived, openConversation]);

  useEffect(() => { void loadBalance(); }, [loadBalance]);
  useEffect(() => { bottomRef.current?.scrollIntoView({ block: "end" }); }, [messages]);

  const newChat = () => {
    abortRef.current?.abort();
    setActiveId(undefined);
    setMessages([]);
    setSidebarOpen(false);
  };

  const run = useCallback(async (body: { message?: string; regenerate?: boolean }) => {
    const client = supabase;
    const { data } = client ? await client.auth.getSession() : { data: { session: null } };
    if (!data.session) { setMessages(current => [...current, { id: `e-${Date.now()}`, role: "error", text: t("UNAUTHORIZED") }]); return; }
    const controller = new AbortController();
    abortRef.current = controller;
    const streamingId = `a-${Date.now()}`;
    setSending(true);
    setMessages(current => [...current, { id: streamingId, role: "assistant", text: "" }]);
    try {
      await streamChat({
        token: data.session.access_token,
        body: { conversationId: activeIdRef.current, ...body },
        signal: controller.signal,
        onEvent: event => {
          if (event.type === "start") { setActiveId(event.conversationId); activeIdRef.current = event.conversationId; }
          else if (event.type === "delta") setMessages(current => current.map(m => m.id === streamingId ? { ...m, text: m.text + event.text } : m));
          else if (event.type === "done" && event.messageId) setMessages(current => current.map(m => m.id === streamingId ? { ...m, id: event.messageId! } : m));
          else if (event.type === "error") setMessages(current => [...current.filter(m => !(m.id === streamingId && !m.text)), { id: `e-${Date.now()}`, role: "error", text: errorText(event.error) }]);
        },
      });
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        const code = error instanceof ChatApiError ? error.code : "GENERIC";
        setMessages(current => [...current.filter(m => !(m.id === streamingId && !m.text)), { id: `e-${Date.now()}`, role: "error", text: errorText(code) }]);
      } else {
        setMessages(current => current.map(m => m.id === streamingId ? { ...m, partial: true } : m).filter(m => m.text || m.id !== streamingId));
      }
    } finally {
      abortRef.current = null;
      setSending(false);
      void loadConversations();
      void loadBalance();
    }
  }, [errorText, loadBalance, loadConversations, t]);

  const send = () => {
    const text = draft.trim();
    if (!text || sending) return;
    setDraft("");
    setMessages(current => [...current, { id: `u-${Date.now()}`, role: "user", text }]);
    void run({ message: text });
  };

  const regenerate = () => {
    if (sending || !activeIdRef.current) return;
    setMessages(current => {
      const copy = [...current];
      while (copy.length && copy[copy.length - 1].role !== "user") copy.pop();
      return copy;
    });
    void run({ regenerate: true });
  };

  const copyText = async (id: string, text: string) => {
    try { await navigator.clipboard.writeText(text); setCopiedId(id); window.setTimeout(() => setCopiedId(null), 1500); } catch { /* clipboard unavailable */ }
  };

  const patchConversation = async (id: string, body: Record<string, unknown>) => {
    const response = await authenticatedFetch(`/api/v1/conversations/${id}`, { method: "PATCH", body: JSON.stringify(body) });
    if (response.ok) await loadConversations();
  };

  const removeConversation = async (id: string) => {
    if (!window.confirm(t("removeConfirm"))) return;
    const response = await authenticatedFetch(`/api/v1/conversations/${id}`, { method: "DELETE" });
    if (!response.ok) return;
    if (activeIdRef.current === id) newChat();
    await loadConversations();
  };

  const commitRename = async () => {
    const id = renamingId;
    const value = renameValue.trim();
    setRenamingId(null);
    if (id && value) await patchConversation(id, { title: value });
  };

  const lastAssistantIndex = useMemo(() => { for (let i = messages.length - 1; i >= 0; i--) if (messages[i].role === "assistant") return i; return -1; }, [messages]);
  const canRegenerate = Boolean(!sending && activeId && lastAssistantIndex === messages.length - 1 && messages.length > 0);

  return (
    <div className={`skc-shell${sidebarOpen ? " skc-open" : ""}`}>
      {sidebarOpen && <button className="skc-backdrop" aria-label={t("close")} onClick={() => setSidebarOpen(false)} />}
      <aside className="skc-side" aria-label={t("menu")}>
        <div className="skc-side-top">
          <button className="skc-new" onClick={newChat}><Plus size={16} /> {t("newChat")}</button>
          <button className="skc-icon skc-only-mobile" aria-label={t("close")} onClick={() => setSidebarOpen(false)}><X size={16} /></button>
        </div>
        <label className="skc-search"><Search size={14} /><input value={search} onChange={event => setSearch(event.target.value)} placeholder={t("search")} /></label>
        <div className="skc-tabs">
          <button className={!showArchived ? "is-active" : ""} onClick={() => setShowArchived(false)}>{t("activeTab")}</button>
          <button className={showArchived ? "is-active" : ""} onClick={() => setShowArchived(true)}>{t("archivedTab")}</button>
        </div>
        <div className="skc-list">
          {conversations.length === 0 && <p className="skc-muted">{t("empty")}</p>}
          {conversations.map(item => (
            <div key={item.id} className={`skc-item${item.id === activeId ? " is-active" : ""}`}>
              {renamingId === item.id ? (
                <input className="skc-rename" autoFocus value={renameValue} onChange={event => setRenameValue(event.target.value)} onBlur={() => void commitRename()} onKeyDown={event => { if (event.key === "Enter") void commitRename(); if (event.key === "Escape") setRenamingId(null); }} />
              ) : (
                <button className="skc-item-main" onClick={() => void openConversation(item.id)} title={item.title}>
                  <MessageSquare size={14} /><span dir="auto">{item.title}</span>
                </button>
              )}
              <div className="skc-item-actions">
                <button className="skc-icon" aria-label={t("rename")} onClick={() => { setRenamingId(item.id); setRenameValue(item.title); }}><Pencil size={13} /></button>
                <button className="skc-icon" aria-label={showArchived ? t("unarchive") : t("archive")} onClick={() => void patchConversation(item.id, { archived: !showArchived })}>{showArchived ? <ArchiveRestore size={13} /> : <Archive size={13} />}</button>
                <button className="skc-icon" aria-label={t("remove")} onClick={() => void removeConversation(item.id)}><Trash2 size={13} /></button>
              </div>
            </div>
          ))}
        </div>
        {balance !== null && <div className="skc-credits">{t("credits")}: <strong>{balance.toLocaleString(language === "fa" ? "fa-IR" : language === "tr" ? "tr-TR" : "en-US")}</strong></div>}
      </aside>

      <section className="skc-main">
        <div className="skc-top">
          <button className="skc-icon skc-only-mobile" aria-label={t("menu")} onClick={() => setSidebarOpen(true)}><Menu size={18} /></button>
          <strong dir="auto">{conversations.find(c => c.id === activeId)?.title ?? t("newChat")}</strong>
        </div>
        <div className="skc-scroll">
          {messages.length === 0 && !loadingMessages && (
            <div className="skc-hero"><h2>{t("heroTitle")}</h2><p>{t("heroText")}</p></div>
          )}
          {loadingMessages && <p className="skc-muted">{t("loading")}</p>}
          <div className="skc-messages">
            {messages.map((message, index) => (
              <div key={message.id} className={`skc-msg skc-${message.role}`}>
                {message.role === "user" && <div className="skc-bubble" dir="auto">{message.text}</div>}
                {message.role === "error" && <div className="skc-error" role="alert">{message.text}</div>}
                {message.role === "assistant" && (
                  <div className="skc-answer" dir="auto">
                    {message.text ? <Streamdown>{message.text}</Streamdown> : <span className="skc-muted">{t("thinking")}</span>}
                    {message.partial && <small className="skc-muted">{t("partial")}</small>}
                    {message.text && !(sending && index === messages.length - 1) && (
                      <div className="skc-actions">
                        <button onClick={() => void copyText(message.id, message.text)}>{copiedId === message.id ? <Check size={13} /> : <Copy size={13} />} {copiedId === message.id ? t("copied") : t("copy")}</button>
                        {canRegenerate && index === lastAssistantIndex && <button onClick={regenerate}><RefreshCw size={13} /> {t("regenerate")}</button>}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
            <div ref={bottomRef} />
          </div>
        </div>
        <div className="skc-composer">
          <textarea value={draft} rows={2} dir="auto" placeholder={t("placeholder")} onChange={event => setDraft(event.target.value)}
            onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); send(); } }} />
          {sending
            ? <button className="skc-send is-stop" onClick={() => abortRef.current?.abort()} aria-label={t("stop")}><Square size={16} /> {t("stop")}</button>
            : <button className="skc-send" onClick={send} disabled={!draft.trim()} aria-label={t("send")}><Send size={16} /> {t("send")}</button>}
        </div>
      </section>
    </div>
  );
}
