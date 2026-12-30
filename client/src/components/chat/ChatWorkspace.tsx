import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Archive, ArchiveRestore, Check, CheckCheck, Copy, FileText, Image as ImageIcon, Menu, MessageSquare, Mic,
  Paperclip, Pencil, Plus, RefreshCw, Search, Send, Share2, Smartphone, Square, Trash2, X,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { authenticatedFetch } from "@/lib/api";
import { getGuestId, GUEST_EXHAUSTED_MESSAGE, GUEST_IP_LIMIT_MESSAGE } from "@/lib/guest";
import { ChatApiError, streamChat } from "@/lib/chatStream";
import { finishStream, repairEmptyAnswers, type ChatRow } from "@/lib/chatTurn";
import { formatBytes, uploadFile, uploadMessage, UploadError } from "@/lib/upload";
import ChatMascot from "./ChatMascot";
import RobotAvatar from "./RobotAvatar";
import LocalModelPanel from "./LocalModelPanel";
import UnrestrictedModelsPanel from "./UnrestrictedModelsPanel";
import ShareDialog from "./ShareDialog";
import { mascotMood } from "@/lib/mascotMood";
import { shouldWarnModelChange } from "@/lib/modelWarning";
import { useTypewriter } from "@/lib/useTypewriter";
import { isNearBottom } from "@/lib/scroll";
import { chatRoleOf, readChatDraft, saveChatDraft } from "@/lib/scrollMemory";
import { onAppResume } from "@/lib/resume";
import { asciiBlock, looksLikeAsciiArt } from "@/lib/asciiArt";
import { readSideScroll, saveSideScroll } from "@/lib/sideScroll";
import { formatMessageTime, userTimeZone } from "@/lib/messageTime";

// Markdown, code highlighting and math are large; load them only when a message needs rendering.
const Streamdown = lazy(() => import("streamdown").then(module => ({ default: module.Streamdown })));

type Language = "fa" | "en" | "tr";
type Conversation = { id: string; title: string; updated_at: string; archived_at?: string | null; snippet?: string | null; lastModel?: string | null; lastProvider?: string | null };
type ChatMedia = { url: string; name: string; mimeType: string; jobId?: string };
type ChatMessage = ChatRow & { files?: string[]; modelTag?: string | null; media?: ChatMedia };
type PendingFile = { key: string; file: File; preview: string | null; percent: number; stage: string };

const strings: Record<Language, Record<string, string>> = {
  fa: {
    newChat: "گفت‌وگوی جدید", search: "جست‌وجو در گفت‌وگوها", empty: "هنوز گفت‌وگویی نیست.", archivedTab: "بایگانی", activeTab: "فعال", unrestrictedTab: "بدون محدودیت",
    heroTitle: "امروز چه کمکی می‌خواهید؟", heroText: "سؤال بپرسید، متن بنویسید یا کد بخواهید. هر پیام در حساب خصوصی شما ذخیره می‌شود.",
    placeholder: "پیام خود را بنویسید…", send: "ارسال", stop: "توقف", regenerate: "تولید دوباره", copy: "کپی", copied: "کپی شد",
    rename: "تغییر نام", archive: "بایگانی", unarchive: "خارج‌کردن از بایگانی", remove: "حذف", removeConfirm: "این گفت‌وگو برای همیشه حذف شود؟",
    credits: "اعتبار", thinking: "دستیار در حال نوشتن است…", partial: "پاسخ ناتمام (متوقف شد)", menu: "فهرست گفت‌وگوها", close: "بستن", loading: "در حال بارگذاری…",
    more: "گزینه‌های بیشتر", download: "دانلود", attach: "پیوست فایل", image: "عکس یا دوربین", mic: "میکروفون", read: "خوانده شد", sent: "ارسال شد",
    micUnavailable: "ارسال صدا هنوز فعال نیست؛ می‌توانید فایل صوتی را پیوست کنید.",
    micDenied: "دسترسی به میکروفون داده نشد. از تنظیمات مرورگر اجازه بده و دوباره امتحان کن.",
    micUnsupported: "این مرورگر ضبط صدا را پشتیبانی نمی‌کند. فایل صوتی را پیوست کن.",
    micFailed: "ضبط یا ارسال صدا انجام نشد. دوباره تلاش کن.",
    voiceNotConfigured: "رونویسی صدا در پنل فعال نشده است. صوت ارسال نشد؛ متن پیام را بنویس یا به مدیر بگو در دستهٔ «صدا» یک مدل رونویسی فعال کند.",
    voiceUnreadable: "صدا ضبط شد ولی رونویسی نشد. دوباره ضبط کن یا متن پیام را بنویس.",
    recording: "در حال ضبط…", stopRecording: "پایان ضبط", voiceMessage: "پیام صوتی",
    modelChanged: "مدل پیش‌فرض پنل عوض شده است. مدل جدید لحن و زبان جواب‌های قبلی را کپی می‌کند.",
    startNewChat: "گفت‌گوی تازه", retry: "تلاش دوباره",
    incomplete: "پاسخ کامل نشد و اتصال قطع شد. می‌توانی دوباره تلاش کنی.",
    emptyAnswer: "دستیار پاسخی نفرستاد. دوباره تلاش کن.",
    timeout: "پاسخ دیر شد و اتصال بسته شد. دوباره تلاش کن.",
    brokenAnswer: "پاسخ خراب و تکه‌تکه آمد و ذخیره نشد. دوباره تلاش کن.",
    uploadFailed: "بارگذاری فایل انجام نشد.", removeFile: "حذف فایل", uploading: "در حال بارگذاری",
    AI_NOT_CONFIGURED: "اتصال هوش مصنوعی هنوز آماده نیست. مدیر باید Provider را فعال کند و مدل پیش‌فرض آن را ثبت کند. پیام شما ذخیره شد.",
    INSUFFICIENT_CREDITS: "اعتبار شما کافی نیست. برای ادامه اعتبار تهیه کنید.",
    RATE_LIMITED: "درخواست‌ها زیاد است؛ کمی صبر کنید و دوباره امتحان کنید.",
    ACCOUNT_SUSPENDED: "حساب شما به‌صورت موقت محدود شده است.",
    UNAUTHORIZED: "نشست شما تمام شده؛ دوباره وارد شوید.",
    INVALID_MESSAGE: "پیام خالی است یا بیش از حد طولانی است.",
    GENERIC: "اجرای درخواست انجام نشد. دوباره تلاش کنید.",
  },
  en: {
    newChat: "New chat", search: "Search conversations", empty: "No conversations yet.", archivedTab: "Archived", activeTab: "Active", unrestrictedTab: "Unrestricted",
    heroTitle: "How can I help today?", heroText: "Ask a question, write text, or request code. Every message is saved in your private account.",
    placeholder: "Write your message…", send: "Send", stop: "Stop", regenerate: "Regenerate", copy: "Copy", copied: "Copied",
    rename: "Rename", archive: "Archive", unarchive: "Unarchive", remove: "Delete", removeConfirm: "Delete this conversation permanently?",
    credits: "Credits", thinking: "The assistant is writing…", partial: "Incomplete answer (stopped)", menu: "Conversations", close: "Close", loading: "Loading…",
    more: "More options", download: "Download", attach: "Attach a file", image: "Photo or camera", mic: "Microphone", read: "Read", sent: "Sent",
    micUnavailable: "Voice capture is not active yet; you can attach an audio file instead.",
    micDenied: "Microphone access was refused. Allow it in the browser settings and try again.",
    micUnsupported: "This browser cannot record audio. Attach an audio file instead.",
    micFailed: "Recording or sending the voice message failed. Try again.",
    voiceNotConfigured: "Voice transcription is not active in the panel. The audio was not sent; type the message, or ask the admin to turn on a transcription model in the Voice category.",
    voiceUnreadable: "The audio was recorded but not transcribed. Record again or type the message.",
    recording: "Recording…", stopRecording: "Stop recording", voiceMessage: "Voice message",
    modelChanged: "The panel default model has changed. The new model copies the tone and language of old answers.",
    startNewChat: "New chat", retry: "Try again",
    incomplete: "The answer did not finish and the connection closed. You can try again.",
    emptyAnswer: "The assistant sent no answer. Try again.",
    timeout: "The answer took too long and the connection closed. Try again.",
    brokenAnswer: "The answer came back broken and was not saved. Try again.",
    uploadFailed: "The file upload failed.", removeFile: "Remove file", uploading: "Uploading",
    AI_NOT_CONFIGURED: "The AI connection is not ready yet. An admin must enable a Provider and set its default model. Your message was saved.",
    INSUFFICIENT_CREDITS: "You do not have enough credits. Get more credits to continue.",
    RATE_LIMITED: "Too many requests. Wait a moment and try again.",
    ACCOUNT_SUSPENDED: "Your account is temporarily restricted.",
    UNAUTHORIZED: "Your session has ended. Please sign in again.",
    INVALID_MESSAGE: "The message is empty or too long.",
    GENERIC: "The request failed. Please try again.",
  },
  tr: {
    newChat: "Yeni sohbet", search: "Sohbetlerde ara", empty: "Henüz sohbet yok.", archivedTab: "Arşiv", activeTab: "Aktif", unrestrictedTab: "Kısıtsız",
    heroTitle: "Bugün nasıl yardımcı olabilirim?", heroText: "Soru sorun, metin yazdırın veya kod isteyin. Her mesaj özel hesabınızda saklanır.",
    placeholder: "Mesajınızı yazın…", send: "Gönder", stop: "Durdur", regenerate: "Yeniden üret", copy: "Kopyala", copied: "Kopyalandı",
    rename: "Yeniden adlandır", archive: "Arşivle", unarchive: "Arşivden çıkar", remove: "Sil", removeConfirm: "Bu sohbet kalıcı olarak silinsin mi?",
    credits: "Kredi", thinking: "Asistan yazıyor…", partial: "Yarım cevap (durduruldu)", menu: "Sohbetler", close: "Kapat", loading: "Yükleniyor…",
    more: "Daha fazla seçenek", attach: "Dosya ekle", image: "Fotoğraf veya kamera", mic: "Mikrofon", read: "Okundu", sent: "Gönderildi",
    micUnavailable: "Ses kaydı henüz etkin değil; bunun yerine bir ses dosyası ekleyebilirsiniz.",
    micDenied: "Mikrofon izni verilmedi. Tarayıcı ayarlarından izin verip tekrar deneyin.",
    micUnsupported: "Bu tarayıcı ses kaydını desteklemiyor. Bir ses dosyası ekleyin.",
    micFailed: "Ses kaydı veya gönderimi başarısız oldu. Tekrar deneyin.",
    voiceNotConfigured: "Ses metne çevirme panelde açık değil. Ses gönderilmedi; mesajı yazın veya yöneticiden Ses kategorisinde bir model açmasını isteyin.",
    voiceUnreadable: "Ses kaydedildi ama metne çevrilmedi. Tekrar kaydedin veya mesajı yazın.",
    recording: "Kaydediliyor…", stopRecording: "Kaydı bitir", voiceMessage: "Sesli mesaj",
    modelChanged: "Panelin varsayılan modeli değişti. Yeni model eski cevapların dilini ve üslubunu kopyalar.",
    startNewChat: "Yeni sohbet", retry: "Tekrar dene",
    incomplete: "Yanıt tamamlanmadı ve bağlantı kapandı. Tekrar deneyebilirsiniz.",
    emptyAnswer: "Asistan yanıt göndermedi. Tekrar deneyin.",
    timeout: "Yanıt çok gecikti ve bağlantı kapandı. Tekrar deneyin.",
    brokenAnswer: "Yanıt bozuk geldi ve kaydedilmedi. Tekrar deneyin.",
    uploadFailed: "Dosya yükleme başarısız oldu.", removeFile: "Dosyayı kaldır", uploading: "Yükleniyor",
    AI_NOT_CONFIGURED: "Yapay zekâ bağlantısı henüz hazır değil. Yönetici bir sağlayıcıyı etkinleştirip varsayılan modelini ayarlamalı. Mesajınız kaydedildi.",
    INSUFFICIENT_CREDITS: "Krediniz yetersiz. Devam etmek için kredi alın.",
    RATE_LIMITED: "Çok fazla istek. Biraz bekleyip tekrar deneyin.",
    ACCOUNT_SUSPENDED: "Hesabınız geçici olarak kısıtlandı.",
    UNAUTHORIZED: "Oturumunuz sona erdi. Lütfen tekrar giriş yapın.",
    INVALID_MESSAGE: "Mesaj boş veya çok uzun.",
    GENERIC: "İstek başarısız oldu. Tekrar deneyin.",
  },
};

/** The model-change bar of the Persian panel. Kept next to the error table for the same reason. */
const STRINGS_FA_MODEL_CHANGED = "مدل پیش‌فرض پنل عوض شده است. مدل جدید لحن و زبان جواب‌های قبلی را کپی می‌کند.";

/**
 * The notice under a failed answer is always Persian: the assistant answers in Persian, so its
 * failure notice must be Persian too, whatever language the buttons use. Every code has a clear
 * sentence; no English default and no raw code on the screen.
 */
const CHAT_ERROR_FA: Record<string, string> = {
  EMPTY_ANSWER: "دستیار پاسخی نفرستاد؛ چیزی ذخیره نشد. دوباره تلاش کن.",
  AI_EMPTY_RESPONSE: "دستیار پاسخی نفرستاد؛ چیزی ذخیره نشد. دوباره تلاش کن.",
  BROKEN_ANSWER: "پاسخ خراب و ناخوانا آمد؛ ذخیره نشد و اعتبار کم نشد. دوباره تلاش کن.",
  STREAM_INCOMPLETE: "پاسخ کامل نشد و ذخیره نشد. دوباره تلاش کن.",
  STREAM_TIMEOUT: "پاسخ دیر شد و اتصال بسته شد؛ چیزی ذخیره نشد. دوباره تلاش کن.",
  AI_TIMEOUT: "پاسخ مدل طول کشید و مهلت تمام شد؛ اگر ذخیره شده باشد همین‌جا نمایش داده می‌شود، وگرنه دوباره تلاش کن.",
  AI_STREAM_FAILED: "پاسخ مدل وسط کار قطع شد و کامل نشد؛ چیزی ذخیره نشد. دوباره تلاش کن.",
  AI_ALL_PROVIDERS_FAILED: "هیچ مدلی پاسخ کامل نداد؛ چیزی ذخیره نشد و اعتبار کم نشد. کمی بعد دوباره تلاش کن.",
  AI_NO_KEY_AVAILABLE: "هیچ مدلی الان در دسترس نیست. کمی بعد دوباره تلاش کن.",
  AI_UNAVAILABLE: "مدل پاسخ‌دهنده الان در دسترس نیست. کمی بعد دوباره تلاش کن.",
  AI_REQUEST_FAILED: "پاسخ کامل نشد؛ چیزی ذخیره نشد. دوباره تلاش کن.",
  AI_NOT_CONFIGURED: strings.fa.AI_NOT_CONFIGURED,
  INSUFFICIENT_CREDITS: strings.fa.INSUFFICIENT_CREDITS,
  RATE_LIMITED: strings.fa.RATE_LIMITED,
  DAILY_MESSAGE_LIMIT: "سقف امروزت پر شد؛ فردا دوباره امتحان کن.",
  MODEL_CANNOT_READ_IMAGE: "این مدل عکس را نمی‌خواند و مدل بینایی هم در پنل آماده نیست. به مدیر بگو یک مدل بینایی فعال کند، یا عکس را بردار و دوباره بفرست.",
  DAILY_TOKEN_LIMIT: "سقف مصرف امروزت پر شد؛ فردا دوباره امتحان کن.",
  SESSION_REVOKED: "این نشست از پنل بسته شده؛ یک بار دیگر وارد شو.",
  ACCOUNT_SUSPENDED: strings.fa.ACCOUNT_SUSPENDED,
  UNAUTHORIZED: strings.fa.UNAUTHORIZED,
  INVALID_MESSAGE: strings.fa.INVALID_MESSAGE,
  GUEST_CREDIT_EXHAUSTED: GUEST_EXHAUSTED_MESSAGE,
  GUEST_IP_LIMIT: GUEST_IP_LIMIT_MESSAGE,
  GENERIC: "پاسخ کامل نشد و ذخیره نشد. دوباره تلاش کن.",
};

export default function ChatWorkspace({ language, isAdmin = false, isOwner = false, isGuest = false, category = "chat" }: { language: Language; isAdmin?: boolean; isOwner?: boolean; isGuest?: boolean; category?: "chat" | "coding" }) {
  const t = useCallback((key: string) => strings[language][key] ?? strings.fa[key] ?? key, [language]);
  const [timeZone, setTimeZone] = useState(() => userTimeZone(isOwner));
  useEffect(() => {
    const sync = () => setTimeZone(userTimeZone(isOwner));
    window.addEventListener("sk-timezone-changed", sync);
    window.addEventListener("storage", sync);
    return () => { window.removeEventListener("sk-timezone-changed", sync); window.removeEventListener("storage", sync); };
  }, [isOwner]);
  const [guestRemaining, setGuestRemaining] = useState<number | null>(null);
  const [guestExhausted, setGuestExhausted] = useState(false);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | undefined>();
  const [shareOpen, setShareOpen] = useState(false);
  // The microphone is disabled until the server says a transcription model is ready.
  const [voiceReady, setVoiceReady] = useState(true);
  const [mountedAt] = useState(() => Date.now());
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  // The half-written message survives leaving the chat for another page or opening the mobile menu.
  // The half-written message is stored per role, so owner, admin and member each get their own.
  const chatRole = chatRoleOf(isAdmin, Boolean(isOwner));
  const draftRoleRef = useRef(chatRole);
  const [draft, setDraftState] = useState<string>(() => {
    let storage: Storage | null = null;
    try { storage = sessionStorage; } catch { storage = null; }
    return readChatDraft(storage, chatRole);
  });
  const setDraft = useCallback((value: string) => {
    setDraftState(value);
    let storage: Storage | null = null;
    try { storage = sessionStorage; } catch { storage = null; }
    saveChatDraft(storage, draftRoleRef.current, value);
  }, []);
  useEffect(() => {
    if (draftRoleRef.current === chatRole) return;
    draftRoleRef.current = chatRole;
    let storage: Storage | null = null;
    try { storage = sessionStorage; } catch { storage = null; }
    setDraftState(current => {
      if (current) { saveChatDraft(storage, chatRole, current); return current; }
      return readChatDraft(storage, chatRole);
    });
  }, [chatRole]);
  const [search, setSearch] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  // The owner gets a separate sidebar tab for the unrestricted-model list.
  const [ownerModels, setOwnerModels] = useState(false);
  const [sending, setSending] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [balance, setBalance] = useState<number | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [pending, setPending] = useState<PendingFile[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  // A neutral note when the member switches from the local model to the server model.
  const [localNotice, setLocalNotice] = useState<string | null>(null);
  // Set when the last upload failed: the same files stay in the list, so one tap tries again.
  const [retryAction, setRetryAction] = useState<null | (() => void)>(null);
  // The panel warns only when the admin default model changed between two answers of this chat.
  // The owner can turn the warning off in Settings; it is on by default.
  const [modelWarning, setModelWarning] = useState(false);
  const [bannerHidden, setBannerHidden] = useState(() => (typeof localStorage === "undefined" ? false : localStorage.getItem("sk-hide-model-banner") === "1"));
  useEffect(() => {
    const sync = () => setBannerHidden(localStorage.getItem("sk-hide-model-banner") === "1");
    window.addEventListener("sk-model-banner-change", sync);
    window.addEventListener("storage", sync);
    return () => { window.removeEventListener("sk-model-banner-change", sync); window.removeEventListener("storage", sync); };
  }, []);
  const [recording, setRecording] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  // The conversation list of each tab keeps its own scroll position when the drawer is closed
  // or the tab is changed and reopened.
  const listRef = useRef<HTMLDivElement | null>(null);
  const listScrollKey = showArchived ? "archived" : "active";
  const listRestoredRef = useRef("");
  // Follow new text only while the reader is at the end of the conversation.
  const stickRef = useRef(true);
  // The active conversation and its scroll are saved per tab, so returning to chat lands where it was.
  const restoreScrollRef = useRef<{ id: string; top: number } | null>(null);
  const activeIdRef = useRef<string | undefined>(undefined);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  activeIdRef.current = activeId;
  const messagesRef = useRef<ChatMessage[]>([]);
  messagesRef.current = messages;
  // One typing queue for the server chat and the local model: whole characters, never a dump.
  const reveal = useCallback((id: string, text: string) => {
    if (!text) return;
    setMessages(current => current.map(row => row.id === id ? { ...row, text: row.text + text } : row));
  }, []);
  const { push: pushTyping, flush: flushTyping, clear: clearTyping, wait: waitTyping } = useTypewriter(reveal);

  const errorText = useCallback((code: string) => CHAT_ERROR_FA[code] ?? CHAT_ERROR_FA.GENERIC, []);

  const loadConversations = useCallback(async () => {
    // A guest has no stored conversations: the chat lives in the page only.
    if (isGuest) return;
    const params = new URLSearchParams();
    if (search.trim()) params.set("search", search.trim());
    if (showArchived) params.set("archived", "true");
    const response = await authenticatedFetch(`/api/v1/conversations?${params.toString()}`);
    if (!response.ok) return;
    const payload = (await response.json()) as { conversations: Conversation[] };
    setConversations(payload.conversations);
  }, [search, showArchived, isGuest]);

  const loadBalance = useCallback(async () => {
    if (isGuest) {
      const response = await authenticatedFetch("/api/guest/status");
      if (!response.ok) return;
      const payload = (await response.json()) as { remaining?: number };
      if (typeof payload.remaining === "number") {
        setGuestRemaining(payload.remaining);
        setGuestExhausted(payload.remaining <= 0);
      }
      return;
    }
    const response = await authenticatedFetch("/api/usage");
    if (!response.ok) return;
    const payload = (await response.json()) as { balance?: number };
    if (typeof payload.balance === "number") setBalance(payload.balance);
  }, [isGuest]);

  const openConversation = useCallback(async (id: string) => {
    setActiveId(id);
    setSidebarOpen(false);
    setOwnerModels(false);
    try { sessionStorage.setItem("sk-chat-active", id); } catch { /* private mode */ }
    let savedTop = 0;
    try { savedTop = Number(sessionStorage.getItem(`sk-chat-scroll:${id}`)) || 0; } catch { savedTop = 0; }
    restoreScrollRef.current = savedTop > 0 ? { id, top: savedTop } : null;
    stickRef.current = savedTop <= 0;
    setLoadingMessages(true);
    try {
      const response = await authenticatedFetch(`/api/v1/conversations/${id}/messages?limit=200`);
      if (!response.ok) { restoreScrollRef.current = null; return; }
      const payload = (await response.json()) as { messages: Array<{ id: string; actor: string; body: string; created_at?: string; modelFingerprint?: string | null; modelTag?: string | null; metadata?: { partial?: boolean } | null }> };
      if (activeIdRef.current !== id) return;
      const rows = payload.messages.filter(m => m.actor === "member" || m.actor === "assistant");
      setModelWarning(false);
      // Read marks come from the stored order. An old empty answer becomes an error with a retry,
      // so the panel never waits forever on an answer that will not come.
      setMessages(repairEmptyAnswers(rows.map(m => ({
        id: m.id,
        role: m.actor === "member" ? "user" as const : "assistant" as const,
        text: m.body,
        createdAt: m.created_at,
        partial: m.metadata?.partial === true,
        // Only the server sends this, and only to an admin.
        modelTag: m.modelTag ?? null,
      }))));
    } finally {
      setLoadingMessages(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadConversations(); }, search ? 300 : 0);
    return () => window.clearTimeout(timer);
  }, [loadConversations, search]);

  useEffect(() => {
    if (activeId) { try { sessionStorage.setItem("sk-chat-active", activeId); } catch { /* private mode */ } }
  }, [activeId]);

  // A question handed over from the trade page ("بپرس از دستیار") is typed into the composer.
  const pendingAskRef = useRef(false);
  if (typeof window !== "undefined" && !pendingAskRef.current) {
    try { if (sessionStorage.getItem("sk-chat-ask")) pendingAskRef.current = true; } catch { /* private mode */ }
  }
  const askPrefillDone = useRef(false);
  useEffect(() => {
    if (askPrefillDone.current) return;
    askPrefillDone.current = true;
    let ask = "";
    try { ask = sessionStorage.getItem("sk-chat-ask") ?? ""; sessionStorage.removeItem("sk-chat-ask"); } catch { ask = ""; }
    if (!ask && typeof window !== "undefined") {
      try {
        const queryAsk = new URLSearchParams(window.location.search).get("ask") ?? "";
        const hashAsk = new URLSearchParams(window.location.hash.split("?")[1] ?? "").get("ask") ?? "";
        ask = queryAsk || hashAsk;
      } catch { ask = ""; }
    }
    ask = ask.trim().slice(0, 500);
    if (!ask) { pendingAskRef.current = false; return; }
    pendingAskRef.current = true;
    setDraft(ask);
    window.setTimeout(() => { textareaRef.current?.focus(); }, 60);
  }, [setDraft]);

  const didAutoOpen = useRef(false);
  useEffect(() => {
    if (didAutoOpen.current || pendingAskRef.current || conversations.length === 0 || activeId || search || showArchived) return;
    didAutoOpen.current = true;
    let saved = "";
    try { saved = sessionStorage.getItem("sk-chat-active") ?? ""; } catch { saved = ""; }
    const target = saved && conversations.some(row => row.id === saved) ? saved : conversations[0].id;
    void openConversation(target);
  }, [conversations, activeId, search, showArchived, openConversation]);

  // Restores the saved scroll of the visible conversation list once its rows are on screen.
  useEffect(() => {
    if (ownerModels) { listRestoredRef.current = ""; return; }
    const element = listRef.current;
    if (!element || conversations.length === 0 || listRestoredRef.current === listScrollKey) return;
    let storage: Storage | null = null;
    try { storage = sessionStorage; } catch { storage = null; }
    const saved = readSideScroll(storage, listScrollKey);
    if (saved > 0) element.scrollTop = saved;
    listRestoredRef.current = listScrollKey;
  }, [ownerModels, listScrollKey, conversations.length]);

  // Runs only when a new assistant answer arrived, and reads the marks from the stored messages.
  const checkModelChange = useCallback(async (id: string) => {
    if (localStorage.getItem("sk-hide-model-banner") === "1") { setModelWarning(false); return; }
    const response = await authenticatedFetch(`/api/v1/conversations/${id}/messages?limit=6`);
    if (!response.ok) return;
    const payload = (await response.json()) as { messages: Array<{ actor: string; panelFingerprint?: string | null }> };
    const marks = payload.messages
      .filter(row => row.actor === "member" || row.actor === "assistant")
      .map(row => ({ role: row.actor === "member" ? "user" : "assistant", panelFingerprint: row.panelFingerprint ?? null }));
    setModelWarning(shouldWarnModelChange(marks));
  }, []);

  useEffect(() => { void loadBalance(); }, [loadBalance]);

  useEffect(() => {
    // Guests have no account endpoints: do not call voice/status at all.
    if (isGuest) { setVoiceReady(false); return; }
    void authenticatedFetch("/api/v1/voice/status").then(async response => {
      if (!response.ok) return;
      const payload = (await response.json()) as { ready?: boolean };
      setVoiceReady(payload.ready === true);
    }).catch(() => undefined);
  }, [isGuest]);
  // Opening a conversation restores its saved place; new text follows only while the reader is at the end.
  useEffect(() => {
    const box = scrollRef.current;
    if (!box || loadingMessages) return;
    const pending = restoreScrollRef.current;
    if (pending && pending.id === activeId) {
      restoreScrollRef.current = null;
      box.scrollTop = pending.top;
      stickRef.current = isNearBottom(box);
      return;
    }
    if (!stickRef.current) return;
    box.scrollTop = box.scrollHeight;
  }, [messages, activeId, loadingMessages]);

  // Returning from a tab switch or the phone menu never jumps the chat back to the top.
  useEffect(() => {
    return onAppResume(() => {
      const box = scrollRef.current;
      const id = activeIdRef.current;
      if (!box || !id) return;
      if (stickRef.current) { box.scrollTop = box.scrollHeight; return; }
      let saved = 0;
      try { saved = Number(sessionStorage.getItem(`sk-chat-scroll:${id}`)) || 0; } catch { saved = 0; }
      if (saved > 0 && Math.abs(box.scrollTop - saved) > 2) box.scrollTop = saved;
    });
  }, []);

  // The composer grows with the text, up to a limit, then scrolls.
  useEffect(() => {
    const element = textareaRef.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, 220)}px`;
  }, [draft]);

  const [creatingChat, setCreatingChat] = useState(false);
  const newChat = useCallback(async () => {
    abortRef.current?.abort();
    clearTyping();
    setModelWarning(false);
    setSidebarOpen(false);
    setOwnerModels(false);
    setMenuOpen(false);
    setNotice(null);
    if (isGuest) {
      setActiveId(undefined);
      activeIdRef.current = undefined;
      restoreScrollRef.current = null;
      setMessages([]);
      setSidebarOpen(false);
      window.setTimeout(() => textareaRef.current?.focus(), 30);
      return;
    }
    if (creatingChat) return;
    setCreatingChat(true);
    try {
      // A real new conversation row on the server, so the sidebar shows it and a reload keeps it.
      const response = await authenticatedFetch("/api/v1/conversations", { method: "POST", body: JSON.stringify({}) });
      if (response.ok) {
        const payload = (await response.json()) as { conversation?: { id: string; title?: string; updated_at?: string } };
        if (payload.conversation?.id) {
          const created = payload.conversation;
          setConversations(current => [
            { id: created.id, title: created.title ?? t("newChat"), updated_at: created.updated_at ?? new Date().toISOString() },
            ...current.filter(row => row.id !== created.id),
          ]);
          setActiveId(created.id);
          activeIdRef.current = created.id;
          restoreScrollRef.current = null;
          stickRef.current = true;
          setMessages([]);
          window.setTimeout(() => textareaRef.current?.focus(), 30);
          return;
        }
      }
      setActiveId(undefined);
      activeIdRef.current = undefined;
      restoreScrollRef.current = null;
      try { sessionStorage.removeItem("sk-chat-active"); } catch { /* private mode */ }
      setMessages([]);
      setNotice("ساخت گفت‌وگوی تازه انجام نشد. دوباره تلاش کن.");
    } catch {
      setActiveId(undefined);
      activeIdRef.current = undefined;
      restoreScrollRef.current = null;
      try { sessionStorage.removeItem("sk-chat-active"); } catch { /* private mode */ }
      setMessages([]);
      setNotice(t("GENERIC"));
    } finally {
      setCreatingChat(false);
    }
  }, [clearTyping, creatingChat, t]);

  // A global search result can open one conversation, also when the chat page mounts afterwards.
  useEffect(() => {
    const open = (event: Event) => {
      const id = (event as CustomEvent<string | undefined>).detail;
      if (id) void openConversation(id);
    };
    window.addEventListener("sk-open-conversation", open);
    const pending = sessionStorage.getItem("sk-open-conversation");
    if (pending) {
      sessionStorage.removeItem("sk-open-conversation");
      void openConversation(pending);
    }
    return () => window.removeEventListener("sk-open-conversation", open);
  }, [openConversation]);

  // The shortcut bar sends these small events; the chat page performs the real action.
  useEffect(() => {
    const focusSearch = () => { setSidebarOpen(true); window.setTimeout(() => searchRef.current?.focus(), 30); };
    window.addEventListener("sk-focus-chat-search", focusSearch);
    window.addEventListener("sk-focus-search", focusSearch);
    window.addEventListener("sk-new-chat", newChat);
    return () => {
      window.removeEventListener("sk-focus-chat-search", focusSearch);
      window.removeEventListener("sk-focus-search", focusSearch);
      window.removeEventListener("sk-new-chat", newChat);
    };
  }, [newChat]);

  const run = useCallback(async (body: { message?: string; regenerate?: boolean; attachmentIds?: string[] }) => {
    const client = supabase;
    const { data } = client ? await client.auth.getSession() : { data: { session: null } };
    if (!isGuest && !data.session) { setMessages(current => [...current, { id: `e-${Date.now()}`, role: "error", text: t("UNAUTHORIZED") }]); return; }
    // What the guest wrote so far stays in the page and goes with each request.
    const guestHistory = isGuest
      ? messagesRef.current
        .filter(message => (message.role === "user" || message.role === "assistant") && message.text)
        .map(message => ({
          role: (message.role === "user" ? "user" : "assistant") as "user" | "assistant",
          content: message.text,
          ...(message.createdAt ? { createdAt: message.createdAt } : {}),
        }))
        .slice(-12)
      : undefined;
    // Media and tool requests run on the server first: the chat stays the one place to work.
    if (!isGuest && body.message && !body.regenerate) {
      setSending(true);
      try {
        const toolResponse = await authenticatedFetch("/api/v1/chat/tool", {
          method: "POST",
          body: JSON.stringify({ conversationId: activeIdRef.current, message: body.message, attachmentIds: body.attachmentIds }),
        });
        if (toolResponse.ok) {
          const payload = (await toolResponse.json()) as {
            handled?: boolean;
            conversationId?: string;
            message?: { id: string; text: string; media?: ChatMedia | null; createdAt?: string };
          };
          if (payload.handled && payload.message) {
            if (payload.conversationId) { setActiveId(payload.conversationId); activeIdRef.current = payload.conversationId; }
            const userText = body.message;
            const nowIso = new Date().toISOString();
            setMessages(current => [...current,
              { id: `u-${Date.now()}`, role: "user", text: userText, createdAt: nowIso },
              { id: payload.message!.id, role: "assistant", text: payload.message!.text, media: payload.message!.media ?? undefined, createdAt: payload.message!.createdAt ?? nowIso },
            ]);
            void loadConversations();
            setSending(false);
            return;
          }
        }
      } catch {
        // A failed tool call must not stop normal chat: fall through to the model.
      }
      setSending(false);
    }
    const controller = new AbortController();
    abortRef.current = controller;
    let answered = false;
    let finished = false;
    let finalMessageId: string | null = null;
    let finalCreatedAt: string | null = null;
    const streamingId = `a-${Date.now()}`;
    let streamErrorCode: string | null = null;
    const NON_RECOVERABLE = new Set(["GUEST_CREDIT_EXHAUSTED", "GUEST_IP_LIMIT", "INSUFFICIENT_CREDITS", "RATE_LIMITED", "DAILY_MESSAGE_LIMIT", "DAILY_TOKEN_LIMIT", "SESSION_REVOKED", "ACCOUNT_SUSPENDED", "UNAUTHORIZED", "INVALID_MESSAGE", "MODEL_CANNOT_READ_IMAGE"]);
    // A long answer may already be saved on the server even when the stream closed with an error.
    // Read the stored turn back before telling the user that nothing was saved.
    const recoverSaved = async (code: string): Promise<boolean> => {
      if (isGuest || NON_RECOVERABLE.has(code) || !activeIdRef.current || !navigator.onLine) return false;
      if (!["STREAM_INCOMPLETE", "AI_STREAM_FAILED", "AI_TIMEOUT", "STREAM_TIMEOUT"].includes(code)) return false;
      await new Promise(resolve => window.setTimeout(resolve, 2500));
      try {
        const response = await authenticatedFetch(`/api/v1/conversations/${activeIdRef.current}/messages?limit=10`);
        if (!response.ok) return false;
        const payload = (await response.json()) as { messages: Array<{ id: string; actor: string; body: string; created_at?: string; metadata?: { partial?: boolean } | null }> };
        const rows = payload.messages.filter(m => m.actor === "member" || m.actor === "assistant");
        const last = rows[rows.length - 1];
        if (!last || last.actor !== "assistant" || !last.body.trim()) return false;
        const savedAt = Date.parse(last.created_at ?? "");
        if (!Number.isFinite(savedAt) || Date.now() - savedAt > 15 * 60 * 1000) return false;
        clearTyping();
        setMessages(repairEmptyAnswers(rows.map(m => ({
          id: m.id,
          role: m.actor === "member" ? "user" as const : "assistant" as const,
          text: m.body,
          createdAt: m.created_at,
          partial: m.metadata?.partial === true,
        }))));
        return true;
      } catch {
        return false;
      }
    };
    clearTyping();
    setSending(true);
    setMessages(current => [...current, { id: streamingId, role: "assistant", text: "", createdAt: new Date().toISOString() }]);
    try {
      await streamChat({
        token: data.session?.access_token ?? null,
        guestId: isGuest ? getGuestId() : null,
        body: {
          timeZone,
          ...(isGuest ? {} : { conversationId: activeIdRef.current }),
          ...(guestHistory && guestHistory.length > 0 ? { history: guestHistory } : {}),
          ...(isGuest ? { category } : {}),
          ...body,
        },
        signal: controller.signal,
        onEvent: event => {
          if (event.type === "start") { setActiveId(event.conversationId); activeIdRef.current = event.conversationId; }
          else if (event.type === "delta") { pushTyping(streamingId, event.text); }
          else if (event.type === "done") {
            answered = true;
            finished = true;
            finalMessageId = event.messageId ?? null;
            finalCreatedAt = event.createdAt ?? null;
          } else if (event.type === "error") {
            clearTyping();
            if (event.error === "GUEST_CREDIT_EXHAUSTED" || event.error === "GUEST_IP_LIMIT") {
              setGuestExhausted(true);
              setGuestRemaining(0);
            }
            streamErrorCode = event.error;
          }
        },
      });
      // The stream ended, but the typing queue keeps running until the last character is shown.
      if (finished) {
        await waitTyping();
        setMessages(current => finishStream(current, streamingId, { messageId: finalMessageId, createdAt: finalCreatedAt }));
      } else if (!answered) {
        const recovered = streamErrorCode ? await recoverSaved(streamErrorCode) : false;
        if (recovered) {
          answered = true;
        } else if (streamErrorCode) {
          setMessages(current => finishStream(current, streamingId, { failed: true, errorText: errorText(streamErrorCode!) }));
        }
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        // The member stopped the answer: keep what arrived and show it as partial, with no error.
        flushTyping(streamingId);
        setMessages(current => current.map(m => m.id === streamingId ? { ...m, partial: true } : m).filter(m => m.text || m.id !== streamingId));
      } else {
        clearTyping();
        const code = error instanceof ChatApiError ? error.code : "GENERIC";
        if (code === "GUEST_CREDIT_EXHAUSTED" || code === "GUEST_IP_LIMIT") {
          setGuestExhausted(true);
          setGuestRemaining(0);
        }
        if (await recoverSaved(code)) {
          answered = true;
        } else {
          setMessages(current => finishStream(current, streamingId, { failed: true, errorText: errorText(code) }));
        }
      }
    } finally {
      abortRef.current = null;
      setSending(false);
      if (isGuest) {
        void loadBalance();
      } else {
        void loadConversations();
        void loadBalance();
        if (answered && activeIdRef.current) void checkModelChange(activeIdRef.current);
      }
    }
  }, [checkModelChange, clearTyping, errorText, flushTyping, loadBalance, loadConversations, pushTyping, t, waitTyping, isGuest, category, timeZone]);

  const send = async () => {
    const text = draft.trim();
    if ((!text && pending.length === 0) || sending) return;
    setSending(true);
    const names = pending.map(item => item.file.name);
    // Upload first: a file that fails to upload must not send a half message.
    let attachmentIds: string[] = [];
    try {
      for (const [index, item] of pending.entries()) {
        const uploaded = await uploadFile(item.file, {
          conversationId: activeIdRef.current,
          onStage: (_stage, percent) => setPending(current => current.map((row, position) => position === index ? { ...row, percent } : row)),
        });
        attachmentIds.push(uploaded.id);
      }
    } catch (error) {
      setNotice(error instanceof UploadError ? uploadMessage(language, error.code) : t("uploadFailed"));
      setRetryAction(() => () => { setNotice(null); void send(); });
      setSending(false);
      return;
    }
    setPending([]);
    setDraft("");
    setNotice(null);
    setRetryAction(null);
    setSending(false);
    setMessages(current => [...current, { id: `u-${Date.now()}`, role: "user", text, files: names, createdAt: new Date().toISOString() }]);
    await run({ message: text || (names.length ? `فایل پیوست: ${names.join(", ")}` : ""), attachmentIds });
  };

  /** One tap on "try again": drop the error row and ask once more. */
  const retryLastTurn = () => {
    if (sending) return;
    const lastUser = [...messagesRef.current].reverse().find(row => row.role === "user");
    setMessages(current => current.filter(row => !(row.role === "error" && row.retry)));
    if (activeIdRef.current) { void run({ regenerate: true }); return; }
    if (lastUser?.text) void run({ message: lastUser.text });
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

  const addFiles = (files: FileList | null) => {
    if (!files?.length) return;
    const next: PendingFile[] = [];
    for (const file of Array.from(files).slice(0, 5)) {
      next.push({
        key: `${file.name}-${file.size}-${Math.random().toString(36).slice(2, 7)}`,
        file,
        preview: file.type.startsWith("image/") ? URL.createObjectURL(file) : null,
        percent: 0,
        stage: "",
      });
    }
    setPending(current => [...current, ...next].slice(0, 5));
    setMenuOpen(false);
  };

  const sendVoice = async (file: File) => {
    setSending(true);
    setNotice(null);
    setRetryAction(null);
    let attachmentId: string | null = null;
    try {
      const uploaded = await uploadFile(file, { conversationId: activeIdRef.current });
      attachmentId = uploaded.id;
    } catch (error) {
      setNotice(error instanceof UploadError ? uploadMessage(language, error.code) : t("micFailed"));
      setRetryAction(() => () => { void sendVoice(file); });
      setSending(false);
      return;
    }
    // The audio must become text first. A chat model that cannot read audio must never get the raw file.
    let supported = false;
    let transcript = "";
    try {
      const response = await authenticatedFetch("/api/v1/voice/transcribe", { method: "POST", body: JSON.stringify({ fileId: attachmentId }) });
      const payload = (await response.json().catch(() => ({}))) as { supported?: boolean; text?: string | null };
      supported = response.ok && payload.supported === true;
      transcript = payload.text?.trim() ?? "";
    } catch { /* treated as not transcribed below */ }
    if (!supported) {
      setSending(false);
      setNotice(t("voiceNotConfigured"));
      return;
    }
    if (!transcript) {
      setSending(false);
      setNotice(t("voiceUnreadable"));
      return;
    }
    // The transcript is what the member sees and what the model reads.
    const text = transcript;
    setSending(false);
    setMessages(current => [...current, { id: `u-${Date.now()}`, role: "user", text, createdAt: new Date().toISOString() }]);
    await run({ message: text });
  };

  const startRecording = async () => {
    setMenuOpen(false);
    setNotice(null);
    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setNotice(t("micUnsupported"));
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg"]
        .find(type => typeof MediaRecorder.isTypeSupported === "function" && MediaRecorder.isTypeSupported(type)) ?? "";
      const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      chunksRef.current = [];
      recorder.ondataavailable = event => { if (event.data.size > 0) chunksRef.current.push(event.data); };
      recorder.onstop = () => {
        stream.getTracks().forEach(track => track.stop());
        const type = recorder.mimeType || "audio/webm";
        const blob = new Blob(chunksRef.current, { type });
        chunksRef.current = [];
        void sendVoice(new File([blob], `voice-${Date.now()}.${type.includes("ogg") ? "ogg" : "webm"}`, { type }));
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      setNotice(t("micDenied"));
    }
  };

  const stopRecording = () => {
    setRecording(false);
    recorderRef.current?.stop();
    recorderRef.current = null;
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
    if (activeIdRef.current === id) void newChat();
    await loadConversations();
  };

  const commitRename = async () => {
    const id = renamingId;
    const value = renameValue.trim();
    setRenamingId(null);
    if (id && value) await patchConversation(id, { title: value });
  };

  const mood = useMemo(() => {
    const last = messages[messages.length - 1];
    return mascotMood({
      sending,
      draft,
      hasError: last?.role === "error",
      creditsLow: balance !== null && balance <= 0,
      lastRole: last ? (last.role === "error" ? "error" : last.role) : null,
      lastText: last?.text ?? "",
    });
  }, [balance, draft, messages, sending]);
  const lastAssistantIndex = useMemo(() => { for (let i = messages.length - 1; i >= 0; i--) if (messages[i].role === "assistant") return i; return -1; }, [messages]);
  const canRegenerate = Boolean(!sending && activeId && lastAssistantIndex === messages.length - 1 && messages.length > 0);
  const lastUserIndex = useMemo(() => { for (let i = messages.length - 1; i >= 0; i--) if (messages[i].role === "user") return i; return -1; }, [messages]);

  return (
    <div className={`skc-shell${sidebarOpen ? " skc-open" : ""}`}>
      <input ref={fileInputRef} type="file" hidden multiple accept="image/*,video/*,audio/*,text/*,.pdf,.zip,.json" onChange={event => { addFiles(event.target.files); event.target.value = ""; }} />
      <input ref={imageInputRef} type="file" hidden multiple accept="image/png,image/jpeg,image/webp,image/gif" onChange={event => { addFiles(event.target.files); event.target.value = ""; }} />
      <input ref={cameraInputRef} type="file" hidden accept="image/*" capture="environment" onChange={event => { addFiles(event.target.files); event.target.value = ""; }} />
      {sidebarOpen && <button className="skc-backdrop" aria-label={t("close")} onClick={() => setSidebarOpen(false)} />}
      <aside className="skc-side" aria-label={t("menu")}>
        <div className="skc-side-top">
          <button className="skc-new" onClick={() => void newChat()} disabled={creatingChat}><Plus size={16} /> {t("newChat")}</button>
          <button className="skc-icon skc-only-mobile" aria-label={t("close")} onClick={() => setSidebarOpen(false)}><X size={16} /></button>
        </div>
        <label className="skc-search"><Search size={14} /><input ref={searchRef} value={search} onChange={event => setSearch(event.target.value)} placeholder={t("search")} /></label>
        <div className="skc-tabs">
          <button className={!showArchived && !ownerModels ? "is-active" : ""} onClick={() => { setShowArchived(false); setOwnerModels(false); }}>{t("activeTab")}</button>
          <button className={showArchived && !ownerModels ? "is-active" : ""} onClick={() => { setShowArchived(true); setOwnerModels(false); }}>{t("archivedTab")}</button>
          {/* The unrestricted-model tab exists for the owner only. */}
          {isOwner && <button className={ownerModels ? "is-active" : ""} onClick={() => { setOwnerModels(true); setShowArchived(false); }}>{t("unrestrictedTab")}</button>}
        </div>
        {isOwner && <UnrestrictedModelsPanel language={language} isOwner={isOwner} active={ownerModels} />}
        {!(isOwner && ownerModels) && <div className="skc-list" ref={listRef} onScroll={event => { let storage: Storage | null = null; try { storage = sessionStorage; } catch { storage = null; } saveSideScroll(storage, listScrollKey, event.currentTarget.scrollTop); }}>
          {conversations.length === 0 && <p className="skc-muted">{t("empty")}</p>}
          {conversations.map(item => (
            <div key={item.id} className={`skc-item${item.id === activeId ? " is-active" : ""}`}>
              {renamingId === item.id ? (
                <input className="skc-rename" autoFocus value={renameValue} onChange={event => setRenameValue(event.target.value)} onBlur={() => void commitRename()} onKeyDown={event => { if (event.key === "Enter") void commitRename(); if (event.key === "Escape") setRenamingId(null); }} />
              ) : (
                <button className="skc-item-main" onClick={() => void openConversation(item.id)} title={item.title}>
                  <MessageSquare size={14} /><span dir="auto">{item.title}</span>
                  {/* The model tag in the list is for an admin only. */}
                  {isOwner && item.lastModel && <small className="skc-item-model" dir="ltr">{item.lastModel}</small>}
                </button>
              )}
              <div className="skc-item-actions">
                <button className="skc-icon" aria-label={t("rename")} onClick={() => { setRenamingId(item.id); setRenameValue(item.title); }}><Pencil size={13} /></button>
                <button className="skc-icon" aria-label={showArchived ? t("unarchive") : t("archive")} onClick={() => void patchConversation(item.id, { archived: !showArchived })}>{showArchived ? <ArchiveRestore size={13} /> : <Archive size={13} />}</button>
                <button className="skc-icon" aria-label={t("remove")} onClick={() => void removeConversation(item.id)}><Trash2 size={13} /></button>
              </div>
            </div>
          ))}
        </div>}
        {isGuest
          ? <div className="skc-credits">اعتبار مهمان: <strong>{guestRemaining ?? "—"}</strong></div>
          : isAdmin
            ? <div className="skc-credits">حساب مدیر: بدون محدودیت اعتبار</div>
            : balance !== null && <div className="skc-credits">{t("credits")}: <strong>{balance.toLocaleString(language === "fa" ? "fa-IR" : language === "tr" ? "tr-TR" : "en-US")}</strong></div>}
      </aside>

      <section className="skc-main">
        <div className="skc-top">
          <button className="skc-icon skc-only-mobile" aria-label={t("menu")} onClick={() => setSidebarOpen(true)}><Menu size={18} /></button>
          <strong dir="auto">{conversations.find(c => c.id === activeId)?.title ?? t("newChat")}</strong>
          {activeId && (
            <button className="skc-icon" aria-label="اشتراک گذاشتن گفتگو" title="اشتراک گذاشتن" onClick={() => setShareOpen(true)}>
              <Share2 size={17} />
            </button>
          )}
          {sending && <span className="skc-typing" role="status" aria-live="polite"><i /><i /><i /><span>{t("thinking")}</span></span>}
          <ChatMascot mood={mood} language={language} greetKey={`${activeId ?? "new"}-${mountedAt}`} />
        </div>
        {isGuest && (
          <div className="guest-banner" role="status">
            <span>{guestExhausted ? GUEST_EXHAUSTED_MESSAGE : `حالت مهمان: ${guestRemaining ?? "چند"} پاسخ رایگان باقی مانده است.`}</span>
            <a href="/signup">ساخت حساب رایگان</a>
            <a href="/login">ورود</a>
          </div>
        )}
        <div
          className="skc-scroll"
          ref={scrollRef}
          onScroll={() => {
            const box = scrollRef.current;
            if (!box) return;
            stickRef.current = isNearBottom(box);
            const id = activeIdRef.current;
            if (id) { try { sessionStorage.setItem(`sk-chat-scroll:${id}`, String(box.scrollTop)); } catch { /* private mode */ } }
          }}
        >
          {messages.length === 0 && !loadingMessages && (
            <div className="skc-hero"><h2>{t("heroTitle")}</h2><p>{t("heroText")}</p></div>
          )}
          {loadingMessages && <p className="skc-muted skc-loading"><RobotAvatar size={26} />{t("loading")}</p>}
          <div className="skc-messages">
            {messages.map((message, index) => (
              <div key={message.id} className={`skc-msg skc-${message.role}`}>
                {message.role === "user" && (
                  <>
                    <div className="skc-bubble" dir="auto">{looksLikeAsciiArt(message.text) ? <pre className="skc-ascii" dir="ltr">{asciiBlock(message.text)}</pre> : message.text}</div>
                    {message.files && message.files.length > 0 && (
                      <div className="skc-msg-files">{message.files.map(name => <span key={name}><FileText size={12} />{name}</span>)}</div>
                    )}
                    {(message.createdAt || index === lastUserIndex) && (
                      <div className="skc-msg-meta">
                        {message.createdAt && <time className="skc-msg-time" dateTime={message.createdAt}>{formatMessageTime(message.createdAt, { timeZone, language })}</time>}
                        {index === lastUserIndex && (
                          <span className="skc-read" aria-label={message.read ? t("read") : t("sent")}>
                            {message.read ? <CheckCheck size={13} /> : <Check size={13} />}
                            <span>{message.read ? t("read") : t("sent")}</span>
                          </span>
                        )}
                      </div>
                    )}
                  </>
                )}
                {message.role === "error" && (
                  <div className="skc-error" role="alert">
                    <span dir="auto">{message.text}</span>
                    {message.retry && <button className="skc-retry" onClick={retryLastTurn} disabled={sending}>{t("retry")}</button>}
                  </div>
                )}
                {message.role === "assistant" && (
                  <div className="skc-answer" dir="auto">
                    {message.media && (
                      <div className="skc-media">
                        {message.media.mimeType.startsWith("image/") && message.media.url && <img src={message.media.url} alt={message.media.name} loading="lazy" />}
                        {message.media.mimeType.startsWith("video/") && message.media.url && <video src={message.media.url} controls playsInline preload="metadata" />}
                        {message.media.mimeType.startsWith("audio/") && message.media.url && <audio src={message.media.url} controls preload="metadata" />}
                        <div className="skc-media-meta">
                          <span dir="ltr">{message.media.name}</span>
                          {message.media.url && <a href={message.media.url} download target="_blank" rel="noreferrer">{t("download")}</a>}
                        </div>
                      </div>
                    )}
                    {message.text ? (looksLikeAsciiArt(message.text) ? <pre className="skc-ascii" dir="ltr">{asciiBlock(message.text)}</pre> : <Suspense fallback={<span className="skc-muted">{message.text}</span>}><Streamdown>{message.text}</Streamdown></Suspense>) : <span className="skc-muted">{t("thinking")}</span>}
                    {sending && index === messages.length - 1 && <span className="skc-caret" aria-hidden="true" />}
                    {message.partial && <small className="skc-muted">{t("partial")}</small>}
                    {(message.createdAt || (isOwner && message.modelTag)) && (
                      <div className="skc-msg-meta">
                        {message.createdAt && <time className="skc-msg-time" dateTime={message.createdAt}>{formatMessageTime(message.createdAt, { timeZone, language })}</time>}
                        {/* The model tag under an answer: admin and super_admin only. */}
                        {isOwner && message.modelTag && <small className="skc-model-tag" dir="ltr">{message.modelTag}</small>}
                      </div>
                    )}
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

        <div className="skc-composer-wrap">
          <LocalModelPanel language={language} isGuest={isGuest} onUseServer={message => { setLocalNotice(message); setNotice(null); setRetryAction(null); textareaRef.current?.focus(); }} />
          {localNotice && (
            <div className="skc-notice" role="status">
              <span dir="auto">{localNotice}</span>
              <button aria-label={t("close")} onClick={() => setLocalNotice(null)}><X size={13} /></button>
            </div>
          )}
          {notice && (
            <div className="skc-notice is-error" role="alert">
              <span dir="auto">{notice}</span>
              {retryAction && <button className="skc-retry" onClick={() => retryAction()}>{t("retry")}</button>}
              <button aria-label={t("close")} onClick={() => { setNotice(null); setRetryAction(null); }}><X size={13} /></button>
            </div>
          )}
          {recording && (
            <div className="skc-notice" role="status">
              <span className="skc-recording"><i />{t("recording")}</span>
              <button className="skc-retry" onClick={stopRecording}>{t("stopRecording")}</button>
            </div>
          )}
          {modelWarning && activeId && !bannerHidden && (
            <div className="skc-model-change" role="status">
              {/* The bar is always Persian: the panel is Persian-first and no English default may show. */}
              <span>{STRINGS_FA_MODEL_CHANGED}</span>
              <button onClick={() => { setModelWarning(false); void newChat(); }}>{t("startNewChat")}</button>
              <button aria-label={t("close")} onClick={() => setModelWarning(false)}><X size={13} /></button>
            </div>
          )}
          {pending.length > 0 && (
            <div className="skc-attachments">
              {pending.map(item => (
                <div className="skc-attachment" key={item.key}>
                  {item.preview ? <img src={item.preview} alt={item.file.name} /> : <span className="skc-attachment-icon">{item.file.type.startsWith("audio/") ? <Mic size={16} /> : item.file.type.startsWith("image/") ? <ImageIcon size={16} /> : <FileText size={16} />}</span>}
                  <div className="skc-attachment-meta">
                    <strong dir="auto">{item.file.name}</strong>
                    <small>{formatBytes(item.file.size)}{item.percent > 0 && item.percent < 100 ? ` · ${item.percent}%` : ""}</small>
                  </div>
                  <button aria-label={t("removeFile")} onClick={() => setPending(current => current.filter(row => row.key !== item.key))}><X size={13} /></button>
                </div>
              ))}
            </div>
          )}
          <div className="skc-composer">
            <div className="skc-plus">
              <button className="skc-icon skc-plus-button" aria-label={t("more")} aria-expanded={menuOpen} onClick={() => setMenuOpen(value => !value)}><Plus size={18} /></button>
              {menuOpen && (
                <div className="skc-menu" role="menu">
                  <button role="menuitem" onClick={() => fileInputRef.current?.click()}><Paperclip size={15} />{t("attach")}</button>
                  <button role="menuitem" onClick={() => imageInputRef.current?.click()}><ImageIcon size={15} />{t("image")}</button>
                  <button role="menuitem" onClick={() => cameraInputRef.current?.click()}><ImageIcon size={15} />دوربین</button>
                  <button role="menuitem" disabled={!voiceReady} title={voiceReady ? t("mic") : "رونویسی صدا هنوز وصل نشده"} onClick={() => void startRecording()}><Mic size={15} />{voiceReady ? t("mic") : "رونویسی صدا هنوز وصل نشده"}</button>
                  <button role="menuitem" onClick={() => void newChat()}><Smartphone size={15} />{t("newChat")}</button>
                </div>
              )}
            </div>
            <textarea
              ref={textareaRef}
              value={draft}
              rows={1}
              dir="auto"
              placeholder={t("placeholder")}
              aria-label={t("placeholder")}
              onChange={event => setDraft(event.target.value)}
              onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(); } }}
            />
            {sending
              ? <button className="skc-send is-stop" onClick={() => abortRef.current?.abort()} aria-label={t("stop")}><Square size={16} /></button>
              : <button className="skc-send" onClick={() => void send()} disabled={!draft.trim() && pending.length === 0} aria-label={t("send")} title={t("send")}><Send size={16} /></button>}
          </div>
        </div>
      </section>
      {shareOpen && activeId && <ShareDialog conversationId={activeId} onClose={() => setShareOpen(false)} />}
    </div>
  );
}
