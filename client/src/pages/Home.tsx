import { useViewerRole } from "@/hooks/useViewerRole";
import { menuVisible, panelViewAllowed, safeAdminTab, type PanelRole } from "@/lib/viewerRole";
import { onAppResume } from "@/lib/resume";
import { useScrollMemory, useSessionState } from "@/lib/persistentState";
import { pageScrollKey, readScrollTop, saveScrollTop } from "@/lib/scrollMemory";
import { Button } from "@/components/ui/button";
import { closeQuota, openQuota } from "@/components/admin/quotaPanel";
import ProfileAvatar, { Avatar, useAccountProfile } from "@/components/account/ProfileAvatar";
import { formatCount, localeOf } from "@/lib/money";
import { TIMEZONE_CHOICES, USER_TIMEZONE_KEY, storedTimeZone, userTimeZone } from "@/lib/messageTime";
import { countUnread } from "@/lib/inbox";
import { startSessionHeartbeat } from "@/lib/session";
import {
  Activity,
  AlertTriangle,
  Archive,
  ArrowUpRight,
  Bot,
  Check,
  CheckCircle2,
  Gift,
  ChevronDown,
  CircleDot,
  Clock3,
  Code2,
  Copy,
  CreditCard,
  Database,
  Download,
  FileArchive,
  FileText,
  Files,
  FolderKanban,
  GitBranch,
  Image as ImageIcon,
  Inbox,
  Instagram as InstagramIcon,
  KeyRound,
  Languages,
  LayoutDashboard,
  LockKeyhole,
  LogOut,
  Menu,
  MessageSquare,
  Mic,
  Music2,
  Wand2,
  Volume2,
  MoreHorizontal,
  Paperclip,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  Save,
  Send,
  ServerCog,
  Settings2,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  TerminalSquare,
  Trash2,
  TrendingUp,
  UploadCloud,
  UserRound,
  Users,
  Video,
  WalletCards,
  X,
  Zap,
  Moon,
  Sun,
} from "lucide-react";
import { createContext, Fragment, lazy, Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useBackButton } from "../hooks/useBackButton";
import { isNativeApp } from "../lib/platform";
import { initPushRegistration } from "../lib/native/push";
import { authenticatedFetch } from "@/lib/api";
// Each panel section is its own chunk: chat, coding, media, studio, Instagram, admin and settings
// load only after the member opens that section.
const ChatWorkspace = lazy(() => import("@/components/chat/ChatWorkspace"));
const TradeAssistant = lazy(() => import("@/components/trade/TradeAssistant"));
const UnifiedStudio = lazy(() => import("@/components/studio/UnifiedStudio"));
const CodingPage = lazy(() => import("@/components/coding/CodingPage"));
const MemberImageStudio = lazy(() => import("@/components/media/MemberImageStudio"));
const InstagramPanel = lazy(() => import("@/components/instagram/InstagramPanel"));
const AdminInstagram = lazy(() => import("@/components/instagram/AdminInstagram"));
const LocalModelsManager = lazy(() => import("@/components/chat/LocalModelsManager"));
const FileVault = lazy(() => import("@/components/files/FileVault"));
const InviteView = lazy(() => import("@/components/account/InviteView"));
const DownloadView = lazy(() => import("@/components/system/DownloadView"));
const InstallAppBar = lazy(() => import("@/components/system/InstallAppBar"));
const AdminOrders = lazy(() => import("@/components/admin/AdminOrders"));
const AdminCredit = lazy(() => import("@/components/admin/AdminCredit"));
const ProviderWizard = lazy(() => import("@/components/admin/ProviderWizard"));
const ModelCatalogPanel = lazy(() => import("@/components/admin/ModelCatalogPanel"));
const AdminHealth = lazy(() => import("@/components/admin/AdminHealth"));
const ProviderList = lazy(() => import("@/components/admin/ProviderList"));
const MemberQuotaPanel = lazy(() => import("@/components/admin/MemberQuotaPanel"));
const ModelTestPanel = lazy(() => import("@/components/admin/ModelTestPanel"));
const AuditEventsCard = lazy(() => import("@/components/admin/AuditEventsCard"));
const EventsView = lazy(() => import("@/components/admin/EventsView"));
const AdminBilling = lazy(() => import("@/components/admin/AdminBilling"));
const BackupButton = lazy(() => import("@/components/admin/BackupButton"));
const AssistantProfiles = lazy(() => import("@/components/admin/AssistantProfiles"));
const AdminInbox = lazy(() => import("@/components/admin/AdminInbox"));
const NotificationSettings = lazy(() => import("@/components/account/NotificationSettings"));
const PaymentShell = lazy(() => import("@/components/billing/PaymentShell"));
const AuditLog = lazy(() => import("@/components/billing/AuditLog"));
const TeamPanel = lazy(() => import("@/components/teams/TeamPanel"));
const GithubConnection = lazy(() => import("@/components/github/GithubConnection"));
const TursoCard = lazy(() => import("@/components/settings/TursoCard"));
const SessionsPanel = lazy(() => import("@/components/account/SessionsPanel"));
const DailyCapCard = lazy(() => import("@/components/account/DailyCapCard"));
const MemoryPanel = lazy(() => import("@/components/account/MemoryPanel"));
const HelpCenter = lazy(() => import("@/components/help/HelpCenter"));
const FirstVisitTour = lazy(() => import("@/components/help/HelpCenter").then(module => ({ default: module.FirstVisitTour })));
const ShortcutBar = lazy(() => import("@/components/shortcuts/ShortcutBar"));
const ShortcutSettings = lazy(() => import("@/components/shortcuts/ShortcutBar").then(module => ({ default: module.ShortcutSettings })));
const GlobalSearch = lazy(() => import("@/components/search/GlobalSearch"));

type ViewKey = "studio" | "chat" | "coding" | "media" | "instagram" | "trade" | "workspaces" | "files" | "inbox" | "usage" | "invite" | "help" | "admin" | "settings" | "events" | "localModels" | "download";
type Language = "fa" | "en" | "tr";
type JobStatus = "queued" | "running" | "waiting" | "done";

const LanguageContext = createContext<Language>("fa");
const labels: Record<Language, Record<string, string>> = {
  fa: {
    workspaceActive: "فضای کاری فعال", workspaces: "فضاهای کاری", workArea: "فضای کار", ownerPreview: "پیش‌نمایش مالک", admin: "مدیریت", private: "خصوصی", unconfigured: "تنظیم نشده", quotaNotConfigured: "سهمیه تا تنظیم مدیر نمایش داده نمی‌شود", settings: "تنظیمات", help: "راهنمای استفاده", signOut: "خروج از حساب", privateEnvironment: "محیط خصوصی", language: "زبان", closeMenu: "بستن منو", ownerAccount: "حساب مالک · پیش‌نمایش", active: "فعال", ready: "آماده", queued: "در صف", running: "در حال اجرا", waitingApproval: "نیازمند تأیید", completed: "انجام شد", copy: "کپی", continue: "ادامه", user: "شما", executionGuard: "حفاظت اجرا", assistant: "دستیار هوشمند SK", verifyPermissions: "بررسی مجوزها", personalRoom: "اتاق فرمان شخصی", privateWorkspace: "خصوصی · فضای کاری: اتاق فرمان SK", startClearly: "کار را روشن شروع کن.", chatIntro: "از ایده تا فایل و گزارش؛ هر تغییر حساس پیش از اجرا در یک کارت تأیید خلاصه می‌شود.", loadingChat: "در حال بارگذاری گفت‌وگو…", emptyChat: "هنوز گفت‌وگویی ذخیره نشده است. اولین پیام خود را بنویسید.", chatPlaceholder: "پیامتان را برای دستیار بنویسید…", attach: "پیوست", upload: "آپلود", microphone: "میکروفون", send: "ارسال", enterHint: "Enter برای ارسال · Shift + Enter برای خط جدید", handsFreeUnavailable: "مکالمهٔ hands-free آماده نیست؛ دسترسی میکروفون و ارائه‌دهندهٔ صوتی هنوز فعال نشده است.", privateRoom: "داده‌های این اتاق خصوصی است.", tokenUsage: "۰ توکن مصرف‌شده در این پیام", todayGuide: "راهنمای امروز", stepBack: "پیش از عمل، یک قدم عقب‌تر.", setupNote: "اتصال مدل، sandbox و storage از پنل مدیر فعال می‌شوند. تا آن زمان هیچ کلید یا فایل واقعی جایی ارسال نمی‌شود.", viewSettings: "مشاهدهٔ وضعیت تنظیمات", activeWorkspace: "فضای کاری فعال", local: "محلی", pending: "در انتظار", githubConnection: "اتصال GitHub", permissionRequired: "مجوز لازم دارد", adminMessage: "پیام مدیر", unreadMessage: "۱ پیام نخوانده", approvalCard: "کارت تأیید", connectGithub: "اتصال این فضای کاری به GitHub", scope: "محدوده", impact: "اثر احتمالی", currentStatus: "وضعیت فعلی", noCredential: "credential انتخاب نشده", later: "بعداً", approveContinue: "تأیید و ادامه", personalSpace: "فضای شخصی", projectIsolation: "هر پروژه، فایل و دستور پایدار خودش را دارد؛ خروجی‌ها بین اعضا و پروژه‌ها نشت نمی‌کنند.", newWorkspace: "workspace جدید", workspaceHint: "نام و توضیح پروژه را وارد کنید. مالکیت آن به حساب فعلی محدود می‌شود.", workspaceName: "نام فضای کاری", shortDescription: "توضیح کوتاه", createWorkspace: "ساخت فضای کاری", open: "باز کردن", currentOwner: "مالک فعلی", noDescription: "بدون توضیح", privateApiFiles: "فایل‌ها از API خصوصی", noRemote: "بدون remote", noWorkspace: "هنوز فضای کاری ساخته نشده است", workspaceStored: "با ساخت اولین workspace، رکورد آن در Supabase با RLS مالکیت‌محور ذخیره می‌شود.", privateContent: "محتوای خصوصی", filesMedia: "فایل‌ها و رسانه‌ها", filesHint: "فایل‌ها در bucket خصوصی Supabase و با مسیر مالک ذخیره می‌شوند. ZIP ناشناخته در backend اصلی extract یا اجرا نمی‌شود.", uploading: "در حال بارگذاری…", uploadFile: "بارگذاری فایل", searchFiles: "جست‌وجو در فایل‌های همین فضای کاری", allTypes: "همهٔ نوع‌ها", storage: "فضای ذخیره‌سازی", fileName: "نام فایل", type: "نوع", size: "حجم", lastChange: "آخرین تغییر", download: "دریافت", options: "گزینه‌ها", noFiles: "هنوز فایلی بارگذاری نشده است", storageHint: "fileHint", directContact: "ارتباط مستقیم", inbox: "صندوق پیام", inboxHint: "پیام‌های مدیر از پاسخ‌های دستیار جدا هستند و وضعیت خوانده‌شدنشان ثبت می‌شود.", archived: "بایگانی‌شده‌ها", emptyInbox: "صندوق پیام خالی است", emptyInboxHint: "پیام‌های مدیریتی واقعی پس از ارسال در اینجا نمایش داده می‌شوند.", system: "سیستم", read: "خوانده شده", unread: "خوانده نشده", privateMessage: "این پیام فقط برای حساب شماست. پاسخ‌ها در همین thread ذخیره خواهند شد.", replyDisabled: "پاسخ عضو در مرحلهٔ بعدی اتصال thread فعال می‌شود…", reply: "پاسخ", transparentLedger: "دفترکل شفاف", usage: "اعتبار و مصرف", usageHint: "مقدار سهمیه تا تعیین مدیر حدس زده نمی‌شود؛ این صفحه فقط وضعیت ثبت‌شده را نشان می‌دهد.", cart: "سبد خرید", availableCredit: "اعتبار قابل استفاده", usageRecords: "رکوردهای مصرف", pendingOrders: "سفارش‌های در انتظار", manualApproval: "تأیید دستی مدیر", ledger: "دفترکل", creditHistory: "تاریخچهٔ اعتبار", noLedger: "هنوز رکوردی وجود ندارد", ledgerHint: "اعطا، مصرف، خرید و تعدیل مدیر بعد از فعال‌سازی اعتبار در اینجا به‌صورت جدا ثبت می‌شوند.", orders: "سفارش‌های ثبت‌شده", noOrders: "هنوز سفارشی ثبت نشده است.", paymentNotConfigured: "قیمت بسته‌ها و مقصد پرداخت تا انتخاب مالک فعال نمی‌شوند.", ownerRoom: "اتاق فرمان مالک", adminPanel: "پنل مدیریت", adminHint: "پیش‌نمایش رابط مدیریت؛ کنترل‌های حساس پس از احراز هویت مستقل و اتصال backend فعال می‌شوند.", privateSignature: "امضای خصوصی", overview: "نمای کلی", modelsProviders: "مدل‌ها و ارائه‌دهنده‌ها", membersQuota: "اعضا و سهمیه", securityAudit: "امنیت و audit", activeMembers: "اعضای فعال", requests: "درخواست‌ها", securityWarning: "هشدار امنیتی", realAuthData: "دادهٔ واقعی پس از auth مستقل", noAiRequests: "بدون اجرای AI ثبت‌شده", noPayment: "درگاه پرداخت فعال نیست", afterAudit: "بعد از audit واقعی محاسبه می‌شود", systemStatus: "وضعیت سامانه", activationBoundaries: "سه مرز قبل از فعال‌سازی", sensitiveEvents: "رویداد حساس ثبت نشده", auditHint: "ثبت audit بدون مقدار secret، بعد از فعال‌سازی backend انجام می‌شود.", aiProviders: "Providerهای هوش مصنوعی", providerNew: "ارائه‌دهندهٔ جدید", modelPrivacy: "نام دقیق مدل برای عضو نمایش داده نمی‌شود. کلید خام فقط در runtime سرور استفاده می‌شود و هرگز به bundle، چت یا log عضو نمی‌رود.", allowedModels: "مدل‌های مجاز", refresh: "تازه‌سازی", catalogEmpty: "فهرست مدل‌ها هنوز sync نشده", catalogHint: "تا endpoint رسمی یا مدل دستی ثبت نشود، هیچ گزینه‌ای برای اجرای واقعی فعال نیست.", members: "اعضا", noMembers: "عضوی برای نمایش وجود ندارد", membersHint: "عضوهای واقعی پس از ثبت‌نام و تأیید ایمیل از Supabase خوانده می‌شوند.", defaultQuota: "سهمیهٔ پیش‌فرض", notSet: "تعیین نشده", initialAmount: "مقدار اولیه", renewalCycle: "چرخهٔ تمدید", warningThreshold: "آستانهٔ هشدار", manualCreditHint: "شارژ دستی از API مدیر فقط با مقدار صحیح و دلیل اجباری انجام می‌شود و در ledger/audit ثبت می‌گردد.", securityPosture: "امنیت حساب و نشست", auditBoundary: "آخرین رویدادها", languageSettings: "ترجیحات و اتصال‌ها", settingsHint: "زبان، حریم نمایش مدل و اتصال‌های شخصی از اینجا کنترل می‌شوند.", interfaceLanguage: "زبان رابط", languageHint: "انتخاب زبان در حساب عضو ذخیره می‌شود و در ورود بعدی قابل بازیابی است.", modelNamePrivacy: "حریم نام مدل", modelPrivacyHint: "در نمای عضو فقط عبارت «دستیار هوشمند SK» و وضعیت کلی کار نمایش داده می‌شود.", externalConnections: "اتصال‌های بیرونی", externalHint: "GitHub، Cloudflare، Turso و Supabase فقط با OAuth یا credential رمزگذاری‌شده و مجوز محدود متصل می‌شوند.", addConnection: "افزودن اتصال", noRemoteLabel: "بدون remote", accountOwner: "حساب مالک · پیش‌نمایش"
  },
  en: {},
  tr: {}
};
labels.en = Object.fromEntries(Object.entries(labels.fa).map(([key, value]) => [key, value])) as Record<string, string>;
labels.tr = Object.fromEntries(Object.entries(labels.fa).map(([key, value]) => [key, value])) as Record<string, string>;

const enOverrides: Record<string, string> = { workspaceActive: "Active workspace", workspaces: "Workspaces", workArea: "Workspace", ownerPreview: "Owner preview", admin: "Admin", private: "Private", unconfigured: "Not configured", quotaNotConfigured: "Quota is hidden until configured by the owner", settings: "Settings", help: "Help", signOut: "Sign out", privateEnvironment: "Private environment", language: "Language", closeMenu: "Close menu", ownerAccount: "Owner account · Preview", ready: "Ready", queued: "Queued", running: "Running", waitingApproval: "Needs approval", completed: "Completed", copy: "Copy", continue: "Continue", user: "You", executionGuard: "Execution guard", assistant: "SK intelligent assistant", verifyPermissions: "Review permissions", personalRoom: "Personal control room", privateWorkspace: "Private · فضای کاری: اتاق فرمان SK", startClearly: "Start with clarity.", chatIntro: "From ideas to files and reports; every sensitive change is summarized in an approval card before execution.", loadingChat: "Loading conversation…", emptyChat: "No conversation saved yet. Write your first message.", chatPlaceholder: "Write a message for the assistant…", attach: "Attach", upload: "Upload", microphone: "Microphone", send: "Send", enterHint: "Enter to send · Shift + Enter for a new line", handsFreeUnavailable: "Hands-free conversation is not ready; microphone access and an audio provider are not configured.", privateRoom: "This room is private.", tokenUsage: "0 tokens used in this message", todayGuide: "Today’s guide", stepBack: "Take one step back before acting.", viewSettings: "View configuration status", activeWorkspace: "Active workspace", local: "Local", pending: "Pending", githubConnection: "GitHub connection", permissionRequired: "Permission required", adminMessage: "Admin message", unreadMessage: "1 unread message", approvalCard: "Approval card", connectGithub: "Connect this workspace to GitHub", scope: "Scope", impact: "Potential impact", currentStatus: "Current status", noCredential: "No credential selected", later: "Later", approveContinue: "Approve and continue", personalSpace: "Personal space", projectIsolation: "Each project has its own files and persistent instructions; outputs never leak between members or projects.", newWorkspace: "New workspace", workspaceHint: "Enter a project name and description. Ownership is limited to this account.", workspaceName: "Workspace name", shortDescription: "Short description", createWorkspace: "Create workspace", open: "Open", currentOwner: "Current owner", noDescription: "No description", privateApiFiles: "Files from private API", noRemote: "No remote", noWorkspace: "No workspace has been created yet", workspaceStored: "Your first workspace will be stored in Supabase with owner-scoped RLS.", privateContent: "Private content", filesMedia: "Files and media", filesHint: "Files are stored in a private Supabase bucket under the owner path. Unknown ZIP files are never extracted or executed in the main backend.", uploading: "Uploading…", uploadFile: "Upload file", searchFiles: "Search files in this workspace", allTypes: "All types", storage: "Storage", fileName: "File name", type: "Type", size: "Size", lastChange: "Last changed", download: "Download", options: "Options", noFiles: "No files uploaded yet", storageHint: "The private bucket limit is 50 MB per file and ownership is recorded in the database.", directContact: "Direct contact", inbox: "Inbox", inboxHint: "Admin messages are separate from assistant replies and read status is recorded.", archived: "Archived", emptyInbox: "Your inbox is empty", emptyInboxHint: "Real admin messages will appear here after they are sent.", system: "System", read: "Read", unread: "Unread", privateMessage: "This message is only for your account. Replies will be stored in the same thread.", replyDisabled: "Member replies will be enabled when thread connection is added…", reply: "Reply", transparentLedger: "Transparent ledger", usage: "Usage and credits", usageHint: "Quota is never guessed; this page shows only recorded status.", cart: "Cart", availableCredit: "Available credit", usageRecords: "Usage records", pendingOrders: "Pending orders", manualApproval: "Manual admin approval", ledger: "Ledger", creditHistory: "Credit history", noLedger: "No records yet", ledgerHint: "Grants, usage, purchases and admin adjustments will be shown separately after credits are enabled.", orders: "Orders", noOrders: "No order has been created yet.", paymentNotConfigured: "Package prices and payment destination remain disabled until selected by the owner.", ownerRoom: "Owner control room", adminPanel: "Admin panel", adminHint: "Admin interface preview; sensitive controls activate after independent authentication and backend connection.", privateSignature: "Private signature", overview: "Overview", modelsProviders: "Models and providers", membersQuota: "Members and quota", securityAudit: "Security and audit", activeMembers: "Active members", requests: "Requests", securityWarning: "Security warnings", realAuthData: "Real data after independent auth", noAiRequests: "No AI execution recorded", noPayment: "Payment gateway is not active", afterAudit: "Calculated after real audit", systemStatus: "System status", activationBoundaries: "Three boundaries before activation", sensitiveEvents: "No sensitive events", auditHint: "Audit without secrets will appear after backend activation.", aiProviders: "AI providers", providerNew: "New provider", modelPrivacy: "Exact model names are hidden from members. Raw keys are used only at server runtime and never enter the bundle, chat or member-visible logs.", allowedModels: "Allowed models", refresh: "Refresh", catalogEmpty: "Model catalog is not synced yet", catalogHint: "No real execution option is enabled until an official endpoint or manual model is registered.", members: "Members", noMembers: "No members to display", membersHint: "Real members appear from Supabase after signup and email verification.", defaultQuota: "Default quota", notSet: "Not set", initialAmount: "Initial amount", renewalCycle: "Renewal cycle", warningThreshold: "Warning threshold", manualCreditHint: "Manual credits require an integer amount and a note, and are recorded in the ledger and audit log.", securityPosture: "Account and session security", auditBoundary: "Recent events", languageSettings: "Preferences and connections", settingsHint: "Control language, model-name privacy and personal connections here.", interfaceLanguage: "Interface language", languageHint: "Your language choice is stored on the account and restored on later sign-ins.", modelNamePrivacy: "Model-name privacy", modelPrivacyHint: "Members see only “SK intelligent assistant” and general work status.", externalConnections: "External connections", externalHint: "GitHub, Cloudflare, Turso and Supabase connect only through OAuth or encrypted credentials with limited scope.", addConnection: "Add connection" };
Object.assign(labels.en, enOverrides);
const trOverrides: Record<string, string> = { workspaceActive: "Aktif çalışma alanı", workspaces: "Çalışma alanları", workArea: "Çalışma alanı", ownerPreview: "Sahip önizlemesi", admin: "Yönetim", private: "Özel", unconfigured: "Yapılandırılmadı", settings: "Ayarlar", help: "Yardım", signOut: "Çıkış yap", privateEnvironment: "Özel ortam", language: "Dil", closeMenu: "Menüyü kapat", ready: "Hazır", queued: "Sırada", running: "Çalışıyor", waitingApproval: "Onay gerekli", completed: "Tamamlandı", copy: "Kopyala", continue: "Devam", user: "Siz", executionGuard: "Çalıştırma koruması", assistant: "SK akıllı asistanı", verifyPermissions: "İzinleri incele", personalRoom: "Kişisel kontrol odası", startClearly: "Net başlayın.", loadingChat: "Konuşma yükleniyor…", emptyChat: "Henüz kayıtlı konuşma yok. İlk mesajınızı yazın.", chatPlaceholder: "Asistana mesaj yazın…", attach: "Ekle", upload: "Yükle", microphone: "Mikrofon", send: "Gönder", privateRoom: "Bu oda özeldir.", todayGuide: "Bugünün rehberi", stepBack: "İşlemden önce bir adım geri çekilin.", viewSettings: "Yapılandırma durumunu gör", activeWorkspace: "Aktif çalışma alanı", local: "Yerel", pending: "Bekliyor", githubConnection: "GitHub bağlantısı", permissionRequired: "İzin gerekli", adminMessage: "Yönetici mesajı", approvalCard: "Onay kartı", scope: "Kapsam", impact: "Olası etki", currentStatus: "Mevcut durum", noCredential: "Kimlik bilgisi seçilmedi", later: "Daha sonra", approveContinue: "Onayla ve devam et", personalSpace: "Kişisel alan", newWorkspace: "Yeni çalışma alanı", workspaceName: "Çalışma alanı adı", shortDescription: "Kısa açıklama", createWorkspace: "Çalışma alanı oluştur", open: "Aç", currentOwner: "Mevcut sahip", noDescription: "Açıklama yok", privateContent: "Özel içerik", filesMedia: "Dosyalar ve medya", uploading: "Yükleniyor…", uploadFile: "Dosya yükle", searchFiles: "Bu çalışma alanında dosya ara", allTypes: "Tüm türler", storage: "Depolama", fileName: "Dosya adı", type: "Tür", size: "Boyut", lastChange: "Son değişiklik", download: "İndir", options: "Seçenekler", noFiles: "Henüz dosya yüklenmedi", directContact: "Doğrudan iletişim", inbox: "Gelen kutusu", archived: "Arşivlendi", emptyInbox: "Gelen kutunuz boş", system: "Sistem", read: "Okundu", unread: "Okunmadı", reply: "Yanıtla", transparentLedger: "Şeffaf defter", usage: "Kullanım ve krediler", cart: "Sepet", availableCredit: "Kullanılabilir kredi", usageRecords: "Kullanım kayıtları", pendingOrders: "Bekleyen siparişler", manualApproval: "Yönetici manuel onayı", ledger: "Defter", creditHistory: "Kredi geçmişi", noLedger: "Henüz kayıt yok", orders: "Siparişler", noOrders: "Henüz sipariş oluşturulmadı.", ownerRoom: "Sahip kontrol odası", adminPanel: "Yönetim paneli", privateSignature: "Özel imza", overview: "Genel bakış", modelsProviders: "Modeller ve sağlayıcılar", membersQuota: "Üyeler ve kota", securityAudit: "Güvenlik ve denetim", activeMembers: "Aktif üyeler", requests: "İstekler", securityWarning: "Güvenlik uyarıları", systemStatus: "Sistem durumu", aiProviders: "Yapay zeka sağlayıcıları", providerNew: "Yeni sağlayıcı", allowedModels: "İzin verilen modeller", refresh: "Yenile", members: "Üyeler", noMembers: "Gösterilecek üye yok", defaultQuota: "Varsayılan kota", notSet: "Ayarlanmadı", initialAmount: "Başlangıç miktarı", renewalCycle: "Yenileme döngüsü", warningThreshold: "Uyarı eşiği", securityPosture: "Hesap ve oturum güvenliği", auditBoundary: "Son olaylar", languageSettings: "Tercihler ve bağlantılar", interfaceLanguage: "Arayüz dili", modelNamePrivacy: "Model adı gizliliği", externalConnections: "Harici bağlantılar", addConnection: "Bağlantı ekle" };
Object.assign(labels.tr, trOverrides);
Object.assign(labels.fa, { rejected: "ردشده", chatErrorUnconfigured: "اتصال ارائه‌دهندهٔ هوش مصنوعی هنوز توسط مدیر تنظیم نشده است؛ پیام ذخیره شد اما اجرا نشد و هزینه‌ای ثبت نشد.", chatErrorGeneric: "اجرای درخواست انجام نشد؛ پیام شما ذخیره شده و پس از رفع اتصال می‌توان دوباره تلاش کرد.", fileHint: "سقف این bucket خصوصی ۵۰ مگابایت برای هر فایل است و رکورد مالکیت در دیتابیس ثبت می‌شود.", settingsDescription: "زبان، حریم نمایش مدل و اتصال‌های شخصی از اینجا کنترل می‌شوند.", languageDescription: "انتخاب زبان در حساب عضو ذخیره می‌شود و در ورود بعدی قابل بازیابی است.", modelDescription: "در نمای عضو فقط عبارت «دستیار هوشمند SK» و وضعیت کلی کار نمایش داده می‌شود.", externalDescription: "GitHub، Cloudflare، Turso و Supabase فقط با OAuth یا credential رمزگذاری‌شده و مجوز محدود متصل می‌شوند." });
Object.assign(labels.en, { rejected: "Rejected", chatErrorUnconfigured: "The AI provider is not configured by the owner yet; your message was saved but not executed and no usage was recorded.", chatErrorGeneric: "The request was not executed; your message was saved and can be retried after the connection is fixed.", fileHint: "The private bucket limit is 50 MB per file and ownership is recorded in the database.", settingsDescription: "Control language, model-name privacy and personal connections here.", languageDescription: "Your language choice is stored on the account and restored on later sign-ins.", modelDescription: "Members see only “SK intelligent assistant” and general work status.", externalDescription: "GitHub, Cloudflare, Turso and Supabase connect only through OAuth or encrypted credentials with limited scope." });
Object.assign(labels.tr, { rejected: "Reddedildi", chatErrorUnconfigured: "Yapay zeka sağlayıcısı henüz yönetici tarafından yapılandırılmadı; mesajınız kaydedildi ancak çalıştırılmadı ve kullanım yazılmadı.", chatErrorGeneric: "İstek çalıştırılmadı; mesajınız kaydedildi ve bağlantı düzeltildikten sonra yeniden denenebilir.", fileHint: "Özel bucket dosya başına 50 MB ile sınırlıdır ve sahiplik veritabanına kaydedilir.", settingsDescription: "Dil, model adı gizliliği ve kişisel bağlantıları buradan yönetin.", languageDescription: "Dil seçiminiz hesaba kaydedilir ve sonraki girişlerde geri yüklenir.", modelDescription: "Üyeler yalnızca “SK akıllı asistanı” ve genel çalışma durumunu görür.", externalDescription: "GitHub, Cloudflare, Turso ve Supabase yalnızca OAuth veya sınırlı kapsamlı şifreli kimlik bilgileriyle bağlanır." });
Object.assign(labels.fa, { downloadApp: "دانلود اپلیکیشن" });
Object.assign(labels.en, { downloadApp: "Download app" });
Object.assign(labels.tr, { downloadApp: "Uygulamayı indir" });
function useUiLanguage() { return useContext(LanguageContext); }
function tr(key: string, language: Language) { return labels[language][key] ?? labels.fa[key] ?? key; }

type Message = {
  id: number | string;
  role: "user" | "assistant" | "system";
  text: string;
  time: string;
  status?: string;
};

const navItems: Array<{ key: ViewKey; icon: typeof MessageSquare; fa: string; en: string; tr: string }> = [
  { key: "studio", icon: Sparkles, fa: "استودیو", en: "Studio", tr: "Stüdyo" },
  { key: "localModels", icon: Download, fa: "مدیر مدل", en: "Model manager", tr: "Model yöneticisi" },
  { key: "chat", icon: MessageSquare, fa: "گفت‌وگو", en: "Chat", tr: "Sohbet" },
  { key: "coding", icon: Code2, fa: "کدنویسی", en: "Coding", tr: "Kodlama" },
  { key: "media", icon: ImageIcon, fa: "رسانه", en: "Media", tr: "Medya" },
  { key: "instagram", icon: InstagramIcon, fa: "مدیریت اینستاگرام", en: "Instagram", tr: "Instagram" },
  { key: "trade", icon: TrendingUp, fa: "دستیار ترید", en: "Trade assistant", tr: "Alım satım asistanı" },
  { key: "invite", icon: Gift, fa: "دعوت دوستان", en: "Invite", tr: "Davet" },
  { key: "workspaces", icon: FolderKanban, fa: "فضای کار", en: "Workspaces", tr: "Çalışma alanları" },
  { key: "files", icon: Files, fa: "فایل‌ها", en: "Files", tr: "Dosyalar" },
  { key: "inbox", icon: Inbox, fa: "صندوق پیام", en: "Inbox", tr: "Gelen kutusu" },
  { key: "usage", icon: WalletCards, fa: "اعتبار و مصرف", en: "Usage", tr: "Kullanım" },
];

const languageLabels: Record<Language, string> = { fa: "فارسی", en: "English", tr: "Türkçe" };

const viewKeys: ViewKey[] = ["studio", "chat", "coding", "media", "instagram", "trade", "workspaces", "files", "inbox", "usage", "invite", "admin", "settings", "events", "localModels", "download"];

// Persian is the default for this panel. Only a valid saved choice changes it.
function initialLanguage(): Language {
  try {
    const saved = localStorage.getItem("sk-language");
    if (saved === "fa" || saved === "en" || saved === "tr") return saved;
  } catch { /* private mode */ }
  return "fa";
}

// Restore the page the owner was on, so a reload or a copy/paste trip does not drop them into chat.
function initialView(): ViewKey {
  const fromHash = window.location.hash.replace(/^#\/?/, "").split("/")[0] as ViewKey;
  if (viewKeys.includes(fromHash)) return fromHash;
  // A direct link such as /credits opens the usage page, /coding opens the coding studio.
  const fromPath = window.location.pathname.replace(/^\//, "").split("/")[0];
  const pathAlias: Record<string, ViewKey> = { credits: "usage", login: "chat", signup: "chat", settings: "settings", help: "help" };
  if (fromPath && viewKeys.includes(fromPath as ViewKey)) return fromPath as ViewKey;
  if (pathAlias[fromPath]) return pathAlias[fromPath];
  const saved = localStorage.getItem("sk-active-view") as ViewKey | null;
  return saved && viewKeys.includes(saved) ? saved : "chat";
}

const messagesSeed: Message[] = [
  {
    id: 1,
    role: "assistant",
    text: "سلام سیاوش. من برای کارهای حساس، قبل از اجرا محدوده و اثر را شفاف می‌کنم. از کدام workspace شروع کنیم؟",
    time: "امروز، ۱۰:۴۲",
  },
  {
    id: 2,
    role: "user",
    text: "وضعیت پروژهٔ SK را بررسی کن و یک خلاصهٔ کوتاه از فایل‌های تغییرکرده بده.",
    time: "امروز، ۱۰:۴۳",
  },
  {
    id: 3,
    role: "assistant",
    text: "برای خواندن workspace باید اتصال اجرای ایزوله و مجوز این پروژه فعال باشد. فعلاً این اقدام اجرا نشده است؛ می‌توانم بعد از تنظیم سرویس، فایل‌ها، diff و تست‌ها را در همین timeline گزارش کنم.",
    time: "امروز، ۱۰:۴۳",
    status: "نیازمند تنظیم",
  },
];

const workspaceSeed = [
  { name: "SK Control Room", slug: "sk-control", description: "هستهٔ پلتفرم و داشبورد مدیریت", files: 24, state: "آمادهٔ اتصال", accent: "coral" },
  { name: "Landing / SEO", slug: "public-pages", description: "صفحات عمومی و محتوای قابل crawl", files: 8, state: "محلی", accent: "mint" },
  { name: "Android API", slug: "mobile-api", description: "قراردادهای نسخه‌بندی‌شدهٔ اپ آینده", files: 12, state: "در برنامه", accent: "gold" },
];

const fileSeed = [
  { name: "plan.md", type: "متن", size: "۸٫۴ KB", updated: "امروز، ۱۰:۳۸", icon: FileText, color: "coral" },
  { name: "TODO.md", type: "متن", size: "۶٫۱ KB", updated: "امروز، ۱۰:۳۹", icon: FileText, color: "gold" },
  { name: "skassistant.zip", type: "ZIP", size: "—", updated: "در انتظار اتصال storage", icon: FileArchive, color: "mint" },
  { name: "preview-assets", type: "پوشه", size: "—", updated: "خصوصی", icon: ImageIcon, color: "violet" },
];

function getLabel(item: (typeof navItems)[number], language: Language) {
  return item[language];
}

function StatusPill({ status, label }: { status: JobStatus | "private" | "disabled" | "ready"; label?: string }) {
  const language = useUiLanguage();
  const meta = {
    queued: { icon: Clock3, text: tr("queued", language), className: "status-queued" },
    running: { icon: Activity, text: tr("running", language), className: "status-running" },
    waiting: { icon: ShieldCheck, text: tr("waitingApproval", language), className: "status-waiting" },
    done: { icon: CheckCircle2, text: tr("completed", language), className: "status-done" },
    private: { icon: LockKeyhole, text: tr("private", language), className: "status-private" },
    disabled: { icon: Pause, text: tr("unconfigured", language), className: "status-disabled" },
    ready: { icon: CircleDot, text: tr("ready", language), className: "status-done" },
  }[status];
  const Icon = meta.icon;
  return <span className={`status-pill ${meta.className}`}><Icon size={13} />{label || meta.text}</span>;
}

function SectionHeading({ eyebrow, title, description, action }: { eyebrow?: string; title: string; description?: string; action?: React.ReactNode }) {
  return (
    <div className="section-heading">
      <div>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {action}
    </div>
  );
}

function MetricCard({ label, value, detail, tone = "neutral", icon: Icon }: { label: string; value: string; detail: string; tone?: string; icon: typeof Activity }) {
  return (
    <div className={`metric-card metric-${tone}`}>
      <div className="metric-top"><span>{label}</span><span className="metric-icon"><Icon size={16} /></span></div>
      <strong>{value}</strong>
      <small>{detail}</small>
    </div>
  );
}

function ChatView({ language, isAdmin, isOwner, isGuest = false, category = "chat" }: { language: Language; isAdmin: boolean; isOwner: boolean; onOpenSettings: () => void; isGuest?: boolean; category?: "chat" | "coding" }) {
  // The model tag under an answer is for an admin only. A member's chat never gets it.
  return <ChatWorkspace language={language} isAdmin={isAdmin} isOwner={isOwner} isGuest={isGuest} category={category} />;
}

function MessageBubble({ message }: { message: Message }) {
  const language = useUiLanguage();
  const isUser = message.role === "user";
  const isSystem = message.role === "system";
  return <div className={`message-row ${isUser ? "message-user" : isSystem ? "message-system" : ""}`}><div className={`message-avatar ${isUser ? "avatar-user" : isSystem ? "avatar-system" : "avatar-assistant"}`}>{isUser ? <UserRound size={15} /> : isSystem ? <Shield size={15} /> : <Bot size={16} />}</div><div className="message-content"><div className="message-meta"><strong>{isUser ? tr("user", language) : isSystem ? tr("executionGuard", language) : tr("assistant", language)}</strong><span>{message.time}</span>{message.status && <StatusPill status="disabled" label={message.status} />}</div><div className="message-bubble">{message.text}</div>{!isUser && !isSystem && <div className="message-actions"><button><Copy size={13} /> {tr("copy", language)}</button><button><RefreshCw size={13} /> {tr("continue", language)}</button></div>}</div></div>;
}

function ApprovalModal({ onClose }: { onClose: () => void }) {
  const language = useUiLanguage();
  return <div className="modal-backdrop" role="dialog" aria-modal="true"><div className="approval-modal"><button className="modal-close" onClick={onClose}><X size={18} /></button><div className="modal-icon"><ShieldCheck size={22} /></div><span className="eyebrow">{tr("approvalCard", language)}</span><h2>{tr("connectGithub", language)}</h2><p>این اقدام می‌تواند دسترسی خواندن وضعیت Git و ارسال تغییرات پیشنهادی را ایجاد کند. تا انتخاب حساب و scope، هیچ اتصال واقعی ساخته نمی‌شود.</p><div className="approval-summary"><div><span>{tr("scope", language)}</span><strong>فضای کاری: اتاق فرمان SK</strong></div><div><span>{tr("impact", language)}</span><strong>دسترسی به یک مخزن خصوصی</strong></div><div><span>{tr("currentStatus", language)}</span><strong className="text-coral">{tr("noCredential", language)}</strong></div></div><div className="modal-actions"><Button variant="outline" onClick={onClose}>{tr("later", language)}</Button><Button disabled>{tr("approveContinue", language)}</Button></div></div></div>;
}

function WorkspacesView() {
  const language = useUiLanguage();
  const [workspaces, setWorkspaces] = useState<Array<{ id: string; name: string; slug: string; description: string | null }>>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = async () => { const response = await authenticatedFetch("/api/workspaces"); if (response.ok) { const payload = await response.json() as { workspaces: typeof workspaces }; setWorkspaces(payload.workspaces); } };
  useEffect(() => { void load(); }, []);
  const create = async () => {
    const trimmed = name.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setError(null);
    try {
      const response = await authenticatedFetch("/api/workspaces", { method: "POST", body: JSON.stringify({ name: trimmed, description }) });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({})) as { error?: string; detail?: string | null };
        setError(payload.error ? `${payload.error}${payload.detail ? ` (${payload.detail})` : ""}` : "WORKSPACE_CREATE_FAILED");
        return;
      }
      setName("");
      setDescription("");
      setShowCreate(false);
      await load();
    } catch {
      setError("NETWORK_ERROR");
    } finally {
      setBusy(false);
    }
  };
  return <div className="page-view"><SectionHeading eyebrow="فضای شخصی" title="workspaceها" description="هر پروژه، فایل و دستور پایدار خودش را دارد؛ خروجی‌ها بین اعضا و پروژه‌ها نشت نمی‌کنند." action={<Button onClick={() => setShowCreate((value) => !value)}><Plus size={16} /> {tr("newWorkspace", language)}</Button>} />{showCreate && <div className="settings-panel"><div><h2>{tr("newWorkspace", language)}</h2><p>{tr("workspaceHint", language)}</p></div><div className="auth-form"><input placeholder={tr("workspaceName", language)} value={name} onChange={(event) => setName(event.target.value)} /><input placeholder={tr("shortDescription", language)} value={description} onChange={(event) => setDescription(event.target.value)} /><Button onClick={create} disabled={!name.trim() || busy}>{busy ? "در حال ساخت…" : tr("createWorkspace", language)}</Button></div></div>}{error && <div className="save-notice" role="alert">ساخت workspace انجام نشد. کد خطا: {error}</div>}<div className="workspace-grid">{workspaces.map((workspace, index) => <div className="workspace-card" key={workspace.id}><div className={`workspace-cover ${["coral", "mint", "gold", "violet"][index % 4]}`}><div className="cover-grid" /><div className="workspace-cover-top"><span className="workspace-tag">PRIVATE</span><MoreHorizontal size={17} /></div><div className="cover-icon"><FolderKanban size={22} /></div></div><div className="workspace-card-body"><div className="workspace-card-title"><div><h3>{workspace.name}</h3><span>{workspace.slug}</span></div><StatusPill status="ready" label="خصوصی" /></div><p>{workspace.description || tr("noDescription", language)}</p><div className="workspace-card-meta"><span><Files size={14} /> {tr("privateApiFiles", language)}</span><span><GitBranch size={14} /> {tr("noRemote", language)}</span></div><div className="workspace-card-foot"><button className="text-link">{tr("open", language)} <ArrowUpRight size={14} /></button><span>{tr("currentOwner", language)}</span></div></div></div>)}</div>{workspaces.length === 0 && <div className="empty-note"><div className="note-icon"><ShieldCheck size={18} /></div><div><strong>{tr("noWorkspace", language)}</strong><p>{tr("workspaceStored", language)}</p></div></div>}</div>;
}

function FilesView() {
  const language = useUiLanguage();
  const [files, setFiles] = useState<Array<{ id: string; object_key: string; original_name: string; mime_type: string; size_bytes: number; created_at: string }>>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const load = async () => { if (!supabase) return; const { data } = await supabase.from("files").select("id,object_key,original_name,mime_type,size_bytes,created_at").order("created_at", { ascending: false }).limit(100); setFiles(data ?? []); };
  useEffect(() => { void load(); }, []);
  const upload = async (file?: File) => {
    if (!file || !supabase) return;
    setBusy(true);
    setError(null);
    try {
      // 1) ask the server for a one-time signed upload URL (it checks size, type and quota)
      const type = file.type || "application/octet-stream";
      const issued = await authenticatedFetch("/api/v1/files/upload-url", { method: "POST", body: JSON.stringify({ name: file.name, type, size: file.size }) });
      if (!issued.ok) throw new Error(((await issued.json().catch(() => ({}))) as { error?: string }).error ?? "UPLOAD_URL_FAILED");
      const ticket = (await issued.json()) as { path: string; token: string };
      // 2) the browser sends the bytes straight to Supabase Storage (they never pass through the Worker)
      const uploaded = await supabase.storage.from("sk-private-files").uploadToSignedUrl(ticket.path, ticket.token, file, { contentType: type });
      if (uploaded.error) throw uploaded.error;
      // 3) the server verifies the stored object and records its metadata
      const recorded = await authenticatedFetch("/api/v1/files", { method: "POST", body: JSON.stringify({ path: ticket.path, name: file.name, type, size: file.size }) });
      if (!recorded.ok) throw new Error(((await recorded.json().catch(() => ({}))) as { error?: string }).error ?? "FILE_RECORD_FAILED");
      await load();
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "UPLOAD_FAILED");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const download = async (objectKey: string) => { if (!supabase) return; const { data } = await supabase.storage.from("sk-private-files").createSignedUrl(objectKey, 300); if (data?.signedUrl) window.open(data.signedUrl, "_blank", "noopener,noreferrer"); };
  return <div className="page-view"><input ref={inputRef} type="file" hidden onChange={(event) => void upload(event.target.files?.[0])} />{error && <div className="save-notice" role="alert">{error}</div>}<SectionHeading eyebrow="محتوای خصوصی" title="فایل‌ها و رسانه‌ها" description="فایل‌ها در bucket خصوصی Supabase و با مسیر مالک ذخیره می‌شوند. ZIP ناشناخته در backend اصلی extract یا اجرا نمی‌شود." action={<Button onClick={() => inputRef.current?.click()} disabled={busy}><UploadCloud size={16} /> {busy ? "در حال بارگذاری…" : "بارگذاری فایل"}</Button>} /><div className="file-toolbar"><div className="search-box"><Search size={16} /><input placeholder={tr("searchFiles", language)} /></div><div className="filter-chip"><SlidersHorizontal size={15} /> {tr("allTypes", language)} <ChevronDown size={14} /></div><StatusPill status="private" label={tr("privateContent", language)} /></div><div className="file-table"><div className="file-row file-header"><span>{tr("fileName", language)}</span><span>{tr("type", language)}</span><span>{tr("size", language)}</span><span>{tr("lastChange", language)}</span><span /></div>{files.map((file) => <div className="file-row" key={file.id}><div className="file-name"><span className="file-icon mint"><FileText size={17} /></span><div><strong>{file.original_name}</strong><small>{file.mime_type}</small></div></div><span>{file.mime_type.split("/")[0]}</span><span>{(Number(file.size_bytes) / 1024).toFixed(1)} KB</span><span>{new Date(file.created_at).toLocaleDateString("fa-IR")}</span><div className="row-actions"><button onClick={() => void download(file.object_key)} aria-label={tr("download", language)}><Download size={15} /></button><button aria-label={tr("options", language)}><MoreHorizontal size={15} /></button></div></div>)}</div>{files.length === 0 && <div className="storage-card"><div><span className="eyebrow">{tr("storage", language)}</span><strong>{tr("noFiles", language)}</strong><p>{tr("fileHint", language)}</p></div><Database size={30} /></div>}</div>;
}

function InboxView() {
  const language = useUiLanguage();
  const [selected, setSelected] = useState<string>();
  const [inbox, setInbox] = useState<Array<{ id: string; title: string; body: string; sender_kind: string; read_at: string | null; created_at: string }>>([]);
  useEffect(() => { void authenticatedFetch("/api/inbox").then(async (response) => { if (response.ok) { const payload = await response.json() as { messages: typeof inbox }; setInbox(payload.messages); setSelected(payload.messages[0]?.id); } }); }, []);
  const current = inbox.find((item) => item.id === selected) || inbox[0];
  const markRead = async (item: { id: string; read_at: string | null }) => {
    if (item.read_at) return;
    const response = await authenticatedFetch(`/api/inbox/${item.id}/read`, { method: "POST" });
    if (!response.ok) return;
    const readAt = new Date().toISOString();
    setInbox((list) => list.map((row) => row.id === item.id ? { ...row, read_at: readAt } : row));
    // The bell and the sidebar badge refresh from the real counter.
    window.dispatchEvent(new Event("sk-inbox-changed"));
  };
  return <div className="page-view"><SectionHeading eyebrow="ارتباط مستقیم" title="صندوق پیام" description="پیام‌های مدیر از پاسخ‌های دستیار جدا هستند و وضعیت خوانده‌شدنشان ثبت می‌شود." action={<Button variant="outline"><Archive size={16} /> {tr("archived", language)}</Button>} />{!current ? <div className="empty-note"><div className="note-icon"><Inbox size={18} /></div><div><strong>{tr("emptyInbox", language)}</strong><p>{tr("emptyInboxHint", language)}</p></div></div> : <div className="inbox-layout"><div className="inbox-list">{inbox.map((item) => <button className={`inbox-item ${selected === item.id ? "selected" : ""}`} onClick={() => { setSelected(item.id); void markRead(item); }} key={item.id}><div className="inbox-item-top"><span className="message-type">{item.sender_kind === "admin" ? <ShieldCheck size={14} /> : <Bot size={14} />}{item.sender_kind === "admin" ? tr("adminMessage", language) : tr("system", language)}</span>{!item.read_at && <span className="unread-dot" />}</div><strong>{item.title}</strong><small>{new Date(item.created_at).toLocaleString("fa-IR")}</small><p>{item.body}</p></button>)}</div><div className="inbox-detail"><div className="detail-head"><div><span className="eyebrow">{current.sender_kind === "admin" ? tr("adminMessage", language) : tr("system", language)}</span><h2>{current.title}</h2></div><StatusPill status={current.read_at ? "done" : "waiting"} label={current.read_at ? tr("read", language) : tr("unread", language)} /></div><div className="detail-body"><p>{current.body}</p><div className="detail-note"><LockKeyhole size={16} /><span>{tr("privateMessage", language)}</span></div></div><div className="reply-box"><textarea placeholder={tr("replyDisabled", language)} disabled /><Button size="sm" disabled>{tr("reply", language)} <Send size={14} /></Button></div></div></div>}</div>;
}

function UsageView() {
  const language = useUiLanguage();
  const locale = localeOf(language);
  const [balance, setBalance] = useState<number | null>(null);
  const [entries, setEntries] = useState<Array<{ id: string; kind: string; amount: number; note: string | null; created_at: string }>>([]);
  const [orders, setOrders] = useState<Array<{ id: string; status: string; package_code: string; created_at: string }>>([]);
  type Summary = {
    configured: boolean;
    balance: number | null;
    today: { requests: number; tokens: number; credits: number };
    week: { requests: number; tokens: number; credits: number };
    categories: Array<{ category: string; requests: number; tokens: number; credits: number }>;
    days: Array<{ day: string; requests: number; tokens: number; credits: number }>;
    source?: "turso" | "supabase" | null;
    note?: string | null;
  };
  const [summary, setSummary] = useState<Summary | null>(null);

  useEffect(() => {
    void Promise.all([
      authenticatedFetch("/api/usage"),
      authenticatedFetch("/api/orders"),
      authenticatedFetch("/api/usage/summary"),
    ]).then(async ([usageResponse, ordersResponse, summaryResponse]) => {
      if (usageResponse.ok) {
        const payload = await usageResponse.json() as { balance: number; entries: typeof entries };
        setBalance(payload.balance);
        setEntries(payload.entries);
      }
      if (ordersResponse.ok) {
        const payload = await ordersResponse.json() as { orders: typeof orders };
        setOrders(payload.orders);
      }
      if (summaryResponse.ok) {
        const payload = await summaryResponse.json() as Summary;
        setSummary(payload);
        if (typeof payload.balance === "number") setBalance(payload.balance);
      }
    });
  }, []);

  const categoryName = (category: string) => {
    const names: Record<string, [string, string, string]> = {
      chat: ["چت", "Chat", "Sohbet"], coding: ["کدنویسی", "Coding", "Kodlama"],
      image: ["تصویر", "Image", "Görüntü"], video: ["ویدیو", "Video", "Video"],
      music: ["موسیقی", "Music", "Müzik"], voice: ["صدا", "Voice", "Ses"],
    };
    const row = names[category] ?? [category, category, category];
    return language === "en" ? row[1] : language === "tr" ? row[2] : row[0];
  };

  const noUsage = !summary || summary.week.tokens === 0;
  const dash = "—";
  const num = (value: number | undefined) => (summary && summary.configured ? formatCount(value ?? 0, locale) : dash);
  const sourceNote = summary && !summary.configured
    ? (summary.note ?? "لاگ مصرف در دسترس نیست؛ عددی نشان داده نمی‌شود.")
    : summary?.source === "supabase"
      ? "مصرف از Supabase خوانده شد (Turso وصل نیست)."
      : "";

  return <div className="page-view">
    <PaymentShell language={language} />
    <SectionHeading eyebrow="دفترکل شفاف" title="اعتبار و مصرف" description="اعتبار واقعی حساب و مصرف توکن از دفترکل و لاگ مصرف خوانده می‌شود؛ هیچ عددی حدس زده نمی‌شود." />
    {sourceNote && <div className="empty-note usage-source-note"><span>{sourceNote}</span></div>}
    <div className="usage-figures">
      <div className="usage-figure"><span>اعتبار قابل استفاده</span><strong>{balance === null ? dash : formatCount(balance, locale)}</strong><small>از دفترکل حساب</small></div>
      <div className="usage-figure"><span>توکن امروز</span><strong>{num(summary?.today.tokens)}</strong><small>{summary && summary.configured ? `${formatCount(summary.today.requests ?? 0, locale)} درخواست · ${formatCount(summary.today.credits ?? 0, locale)} اعتبار` : "نیازمند لاگ مصرف"}</small></div>
      <div className="usage-figure"><span>توکن هفت روز اخیر</span><strong>{num(summary?.week.tokens)}</strong><small>{summary && summary.configured ? `${formatCount(summary.week.requests ?? 0, locale)} درخواست · ${formatCount(summary.week.credits ?? 0, locale)} اعتبار` : "نیازمند لاگ مصرف"}</small></div>
      <div className="usage-figure"><span>رکوردهای دفترکل</span><strong>{formatCount(entries.length, locale)}</strong><small>ثبت‌شده در دفترکل</small></div>
    </div>
    {noUsage && <div className="empty-note"><span>هنوز مصرفی ثبت نشده است. اولین پیام یا فایل را بفرست تا در اینجا دیده شود.</span></div>}
    {summary?.categories && summary.categories.length > 0 && (
      <div className="admin-panel">
        <div className="card-title-row"><div><span className="eyebrow">هفت روز اخیر</span><h2>مصرف به تفکیک دسته</h2></div><Activity size={18} /></div>
        <div className="catalog-table">
          {summary.categories.map(row => (
            <div className="catalog-row usage-row" key={row.category}>
              <div className="catalog-row-main"><strong>{categoryName(row.category)}</strong><small>{formatCount(row.requests, locale)} درخواست</small></div>
              <span>{formatCount(row.tokens, locale)} توکن</span>
              <span>{formatCount(row.credits, locale)} اعتبار</span>
            </div>
          ))}
        </div>
      </div>
    )}
    {summary?.days && summary.days.length > 0 && (
      <div className="admin-panel">
        <div className="card-title-row"><div><span className="eyebrow">روز به روز</span><h2>مصرف هفت روز اخیر</h2></div><Clock3 size={18} /></div>
        <div className="catalog-table">
          {summary.days.map(row => (
            <div className="catalog-row usage-row" key={row.day}>
              <div className="catalog-row-main"><strong>{row.day}</strong><small>{formatCount(row.requests, locale)} درخواست</small></div>
              <span>{formatCount(row.tokens, locale)} توکن</span>
              <span>{formatCount(row.credits, locale)} اعتبار</span>
            </div>
          ))}
        </div>
      </div>
    )}
    <div className="usage-layout"><div className="ledger-card"><div className="card-title-row"><div><span className="eyebrow">{tr("ledger", language)}</span><h2>{tr("creditHistory", language)}</h2></div><Button variant="ghost" size="sm" disabled><Download size={15} /> دریافت</Button></div>{entries.length === 0 ? <div className="ledger-empty"><div className="ledger-orbit"><WalletCards size={23} /></div><strong>{tr("noLedger", language)}</strong><p>{tr("ledgerHint", language)}</p></div> : <div className="rule-list">{entries.map((entry) => <div key={entry.id}><Check size={14} />{entry.kind} · {formatCount(entry.amount, locale)} · {new Date(entry.created_at).toLocaleDateString(locale)}</div>)}</div>}</div><div className="warning-card"><div className="warning-icon"><AlertTriangle size={18} /></div><div><strong>{tr("orders", language)}</strong>{orders.length === 0 ? <p>{tr("noOrders", language)}</p> : <div className="rule-list">{orders.slice(0, 5).map((order) => <div key={order.id}><Clock3 size={14} />{order.package_code} · {order.status === "pending" ? tr("pending", language) : order.status === "paid" ? tr("completed", language) : (language === "en" ? "Rejected" : language === "tr" ? "Reddedildi" : "ردشده")}</div>)}</div>}<p>{tr("paymentNotConfigured", language)}</p></div></div></div>
  </div>;
}

function AdminModelCatalog() {
  const language = useUiLanguage();
  return <ModelCatalogPanel language={language} />;
}

function AdminMediaStudio() {
  const language = useUiLanguage();
  const text = (fa: string, en: string, trText: string) => language === "en" ? en : language === "tr" ? trText : fa;
  type Readiness = { ready: boolean; provider?: string | null; model?: string | null; hint?: string | null; reason?: string | null };
  type MediaSettingsState = { musicProvider: string; voiceProvider: string; imageProvider: string; enabled: boolean; voiceConsentRequired: boolean; readiness?: { image?: Readiness | null; music?: Readiness | null; voice?: Readiness | null } };
  const [settings, setSettings] = useState<MediaSettingsState>({ musicProvider: "", voiceProvider: "", imageProvider: "", enabled: false, voiceConsentRequired: true }); const [notice, setNotice] = useState("");
  useEffect(() => { void authenticatedFetch("/api/admin/media-settings").then(async r => { if (r.ok) { const s = (await r.json() as { settings: any }).settings; if (s) setSettings({ musicProvider: s.music_provider ?? "", voiceProvider: s.voice_provider ?? "", imageProvider: s.image_provider ?? "", enabled: s.enabled === true, voiceConsentRequired: s.voice_consent_required !== false, readiness: s.readiness ?? undefined }); } }); }, []);
  const save = async () => { const r = await authenticatedFetch("/api/admin/media-settings", { method: "PUT", body: JSON.stringify(settings) }); setNotice(r.ok ? text("تنظیمات رسانه ذخیره شد.", "Media settings saved.", "Medya ayarları kaydedildi.") : text("ذخیره انجام نشد.", "Save failed.", "Kaydetme başarısız.")); };
  return <div className="admin-grid single-wide"><div className="admin-panel media-studio-panel"><div className="card-title-row"><div><span className="eyebrow">استودیوی صدا و موسیقی</span><h2>{text("استودیوی صدا و موسیقی", "Voice and music studio", "Ses ve müzik stüdyosu")}</h2></div><Music2 size={19} /></div><p className="panel-lead">{text("جریان کاری شبیه ابزارهای تولید موسیقی آماده است، اما تا انتخاب provider واقعی و credential معتبر فقط در حالت پیکربندی نمایش داده می‌شود.", "The creation flow is configuration-ready, but remains disabled until a real provider and credential are selected.", "Üretim akışı yapılandırmaya hazırdır; gerçek sağlayıcı ve kimlik bilgisi seçilene kadar devre dışıdır.")}</p><div className="media-status"><StatusPill status={settings.readiness?.image?.ready ? "ready" : "disabled"} label={settings.readiness?.image?.ready ? `${text("عکس متصل", "Image connected", "Görsel bağlı")}: ${settings.readiness.image.provider ?? "provider"}${settings.readiness.image.model ? ` · ${settings.readiness.image.model}` : ""}` : text("عکس نیازمند تنظیم", "Image needs setup", "Görsel kurulum gerekli")} /><StatusPill status={settings.readiness?.music?.ready ? "ready" : "disabled"} label={settings.readiness?.music?.ready ? `${text("موسیقی متصل", "Music connected", "Müzik bağlı")}: ${settings.readiness.music.provider ?? "provider"}` : text("موسیقی نیازمند تنظیم", "Music needs setup", "Müzik kurulum gerekli")} /><StatusPill status={settings.readiness?.voice?.ready ? "ready" : "disabled"} label={settings.readiness?.voice?.ready ? `${text("صدا متصل", "Voice connected", "Ses bağlı")}: ${settings.readiness.voice.provider ?? "provider"}` : text("صدا نیازمند تنظیم", "Voice needs setup", "Ses kurulum gerekli")} /><span>{text("نمونه صدای کاربر فقط با رضایت صریح و در storage خصوصی نگهداری می‌شود.", "User voice samples require explicit consent and private storage.", "Kullanıcı ses örnekleri açık rıza ve özel depolama gerektirir.")}</span></div>{settings.readiness?.image && !settings.readiness.image.ready && <p className="settings-message">{settings.readiness.image.hint}</p>}{settings.readiness?.music && !settings.readiness.music.ready && <p className="settings-message">{settings.readiness.music.hint}</p>}<div className="form-grid"><label><span>{text("provider موسیقی", "Music provider", "Müzik sağlayıcısı")}</span><input placeholder="Suno / Sono adapter (configuration-ready)" value={settings.musicProvider} onChange={e => setSettings({ ...settings, musicProvider: e.target.value })} /></label><label><span>{text("provider صدا و TTS", "Voice / TTS provider", "Ses / TTS sağlayıcısı")}</span><input placeholder="TTS adapter" value={settings.voiceProvider} onChange={e => setSettings({ ...settings, voiceProvider: e.target.value })} /></label></div><div className="studio-form-preview"><div className="studio-field"><label>{text("توضیح آهنگ", "Music description", "Müzik açıklaması")}</label><textarea rows={3} placeholder={text("مثلاً: قطعه سینمایی آرام با اوج احساسی…", "For example: cinematic, calm track with an emotional build…", "Örnek: duygusal yükselişli sakin sinematik parça…")} /></div><div className="studio-field"><label>{text("متن ترانه", "Lyrics", "Şarkı sözleri")}</label><textarea rows={5} placeholder={text("متن ترانه را وارد کنید…", "Enter lyrics…", "Şarkı sözlerini girin…")} /></div><div className="studio-options"><input placeholder={text("سبک", "Style", "Stil")} /><input placeholder={text("حال‌وهوا", "Mood", "Ruh hali")} /><input placeholder={text("سازها", "Instruments", "Enstrümanlar")} /><input placeholder={text("Tempo / BPM", "Tempo / BPM", "Tempo / BPM")} /><input placeholder={text("مدت (ثانیه)", "Duration (seconds)", "Süre (saniye)")} /></div><label className="consent-check"><input type="checkbox" checked={settings.voiceConsentRequired} onChange={e => setSettings({ ...settings, voiceConsentRequired: e.target.checked })} />{text("برای نمونه صدای شخصی، رضایت صریح و تأیید مالکیت صدا الزامی است.", "Explicit consent and voice ownership confirmation are required for personal voice samples.", "Kişisel ses örnekleri için açık rıza ve ses sahipliği onayı gereklidir.")}</label><div className="form-actions"><Button disabled={!settings.readiness?.music?.ready}><Music2 size={15} />{text("تولید فایل (پس از اتصال provider)", "Generate file (after provider setup)", "Dosya üret (sağlayıcı kurulumundan sonra)")}</Button><Button variant="outline" onClick={() => void save()}><Save size={15} />{text("ذخیره تنظیمات", "Save settings", "Ayarları kaydet")}</Button>{notice && <span className="save-notice">{notice}</span>}</div></div></div></div>;
}


function AdminModelRouting() {
  const language = useUiLanguage();
  const text = (fa: string, en: string, trText: string) => language === "en" ? en : language === "tr" ? trText : fa;
  type Model = { id: string; catalog_key: string; category: string | null; categories?: Array<{ category: string }>; availability_status: string; enabled: boolean; supportsTools?: boolean; capabilities?: Record<string, unknown> };
  type Policy = { category: string; selection_mode: "auto" | "manual"; selected_model_id: string | null; selected_model_key?: string | null; selected_ready?: boolean; fallback_model_id: string | null; enabled: boolean };
  // The six groups come from the server (one source of truth), not from a second local list.
  const categories = [{ key: "chat", label: text("گفت‌وگو", "Chat", "Sohbet") }, { key: "coding", label: text("کدنویسی", "Coding", "Kodlama") }, { key: "image", label: text("تصویر", "Image", "Görüntü") }, { key: "video", label: text("ویدیو", "Video", "Video") }, { key: "music", label: text("موسیقی", "Music", "Müzik") }, { key: "voice", label: text("صدا", "Voice", "Ses") }];
  const [models, setModels] = useState<Model[]>([]); const [policies, setPolicies] = useState<Policy[]>([]); const [ready, setReady] = useState<Record<string, number>>({}); const [refresh, setRefresh] = useState({ enabled: true, runsPerDay: 3, lastCompletedAt: null as string | null, lastDiscoveredCount: 0 }); const [notice, setNotice] = useState(""); const [busy, setBusy] = useState(false);
  const load = async () => { const [catalog, routing] = await Promise.all([authenticatedFetch("/api/admin/models/catalog"), authenticatedFetch("/api/admin/models/routing")]); if (catalog.ok) setModels((await catalog.json() as { models: Model[] }).models); if (routing.ok) { const p = await routing.json() as { policies: Policy[]; refresh: any; ready?: Record<string, number> }; setPolicies(p.policies); if (p.ready) setReady(p.ready); if (p.refresh) setRefresh({ enabled: p.refresh.enabled, runsPerDay: p.refresh.runs_per_day, lastCompletedAt: p.refresh.last_completed_at, lastDiscoveredCount: p.refresh.last_discovered_count ?? 0 }); } };
  useEffect(() => { void load(); }, []);
  const policyFor = (key: string) => policies.find(p => p.category === key) ?? { category: key, selection_mode: "auto" as const, selected_model_id: null, fallback_model_id: null, enabled: true };
  const update = (key: string, patch: Partial<Policy>) => setPolicies(current => current.some(p => p.category === key) ? current.map(p => p.category === key ? { ...p, ...patch } : p) : [...current, { ...policyFor(key), ...patch }]);
  const save = async () => { setBusy(true); const r = await authenticatedFetch("/api/admin/models/routing", { method: "PUT", body: JSON.stringify({ policies, refresh }) }); if (r.ok) { const saved = await r.json() as { policies?: Policy[] }; if (saved.policies) setPolicies(saved.policies); await load(); } setNotice(r.ok ? text("سیاست انتخاب و زمان‌بندی ذخیره شد.", "Routing and refresh settings saved.", "Yönlendirme ve yenileme ayarları kaydedildi.") : text("ذخیره انجام نشد.", "Save failed.", "Kaydetme başarısız.")); setBusy(false); };
  const setToolSupport = async (id: string, supported: boolean) => { setBusy(true); const r = await authenticatedFetch(`/api/admin/catalog/models/${id}`, { method: "PATCH", body: JSON.stringify({ supportsTools: supported }) }); setNotice(r.ok ? text("پشتیبانی صدا زدن ابزار ذخیره شد.", "Tool calling support saved.", "Araç çağırma desteği kaydedildi.") : text("ذخیره انجام نشد.", "Save failed.", "Kaydetme başarısız.")); if (r.ok) await load(); setBusy(false); };
  const refreshNow = async () => { setBusy(true); const r = await authenticatedFetch("/api/admin/models/refresh-now", { method: "POST" }); setNotice(r.ok ? text("درخواست بروزرسانی همه providerها اجرا شد.", "Refresh requested for all providers.", "Tüm sağlayıcılar için yenileme istendi.") : text("بروزرسانی انجام نشد.", "Refresh failed.", "Yenileme başarısız.")); await load(); setBusy(false); };
  return <div className="admin-grid single-wide"><div className="admin-panel"><div className="card-title-row"><div><span className="eyebrow">مسیریابی بر اساس قابلیت</span><h2>{text("انتخاب مدل بر اساس رستهٔ کاری", "Model مسیریابی بر اساس قابلیت", "Yeteneğe göre model yönlendirme")}</h2></div><Button variant="outline" size="sm" onClick={() => void refreshNow()} disabled={busy}><RefreshCw size={15} />{text("بروزرسانی همه", "Refresh all", "Tümünü yenile")}</Button></div><p className="panel-lead">{text("در هر بخش، گزینهٔ اول «خودکار؛ بهترین مدل» است. در صورت نیاز می‌توانید مدل دستی و fallback را تعیین کنید.", "Each category defaults to Auto; best available model. Manual and fallback choices are available below it.", "Her kategori varsayılan olarak Otomatik; en iyi model seçeneğini kullanır. Manuel ve yedek seçimleri aşağıdadır.")}</p><div className="routing-grid">{categories.map(category => { const policy = policyFor(category.key); const inCategory = models.filter(model => model.categories?.some(item => item.category === category.key) ?? model.category === category.key); const available = inCategory.filter(model => model.enabled && model.availability_status === "available"); const rank = (model: Model) => `${model.enabled && model.availability_status === "available" ? "0" : "1"}:${model.catalog_key}`; const choices = [...inCategory].sort((a, b) => rank(a).localeCompare(rank(b))).slice(0, 60); return <div className="routing-card" key={category.key}><div className="routing-card-head"><strong>{category.label}</strong><span>{ready[category.key] ?? available.length} {text("مدل آماده", "ready", "hazır")}</span></div><label className="auto-choice"><input type="radio" checked={policy.selection_mode === "auto"} onChange={() => update(category.key, { selection_mode: "auto" })} />{text("خودکار؛ بهترین مدل برای کار", "Auto; best model for this task", "Otomatik; bu iş için en iyi model")}</label><label className="manual-choice"><input type="radio" checked={policy.selection_mode === "manual"} onChange={() => update(category.key, { selection_mode: "manual" })} />{text("انتخاب دستی", "Manual selection", "Manuel seçim")}</label>{policy.selection_mode === "manual" && <select value={policy.selected_model_id ?? ""} onChange={e => update(category.key, { selected_model_id: e.target.value || null, selected_ready: undefined })}><option value="">{text("انتخاب مدل…", "Choose a model…", "Model seç…")}</option>{choices.map(model => <option key={model.id} value={model.id}>{model.catalog_key}{model.enabled && model.availability_status === "available" ? "" : text(" (غیرفعال)", " (disabled)", " (devre dışı)")}</option>)}{policy.selected_model_id && !choices.some(model => model.id === policy.selected_model_id) && <option value={policy.selected_model_id}>{policy.selected_model_key || policy.selected_model_id} {text("(حذف‌شده)", "(deleted)", "(silinmiş)")}</option>}</select>}{policy.selection_mode === "manual" && category.key === "chat" && (() => { const chosen = models.find(model => model.id === policy.selected_model_id); if (!chosen) return null; const supported = chosen.supportsTools === true; return <div className="tool-support-line"><label className="switch-line"><input type="checkbox" checked={supported} onChange={e => void setToolSupport(chosen.id, e.target.checked)} disabled={busy} />{text("این مدل صدا زدن ابزار را پشتیبانی می‌کند", "This model supports tool calling", "Bu model araç çağırmayı destekler")}</label>{!supported && <p className="routing-warning" role="alert">{text("مدل انتخابی ابزار صدا زدن ندارد؛ دستیار اینستاگرام با آن کار نمی‌کند. مدل دارای ابزار را انتخاب یا همین گزینه را فعال کن.", "The chosen model has no tool calling; the Instagram assistant cannot use it. Pick a tool-capable model or enable this flag.", "Seçilen model araç çağırmayı desteklemiyor; Instagram asistanı çalışmaz.")}</p>}</div>; })()}{policy.selection_mode === "manual" && policy.selected_ready === false && <p className="routing-warning" role="alert">{text("مدل انتخابی حذف، غیرفعال یا بدون کلید سالم شده است. تا انتخاب دوباره، مدل سالم بعدی جواب می‌دهد.", "The chosen model is deleted, disabled or has no healthy key. The next healthy model answers until you choose again.", "Seçilen model silinmiş, devre dışı veya sağlıklı anahtarsız. Yeniden seçene kadar sıradaki sağlıklı model yanıtlar.")}</p>}<select value={policy.fallback_model_id ?? ""} onChange={e => update(category.key, { fallback_model_id: e.target.value || null })}><option value="">{text("Fallback خودکار", "Auto fallback", "Otomatik yedek")}</option>{available.slice(0, 40).map(model => <option key={model.id} value={model.id}>{text("Fallback: ", "Fallback: ", "Yedek: ")}{model.catalog_key}</option>)}</select></div>; })}</div><div className="refresh-settings"><div><strong>{text("بروزرسانی خودکار catalog", "Automatic catalog refresh", "Otomatik katalog yenileme")}</strong><small>{text("همه ارائه‌دهنده‌های فعال بررسی و مدل‌ها در رستهٔ مناسب قرار می‌گیرند.", "All enabled providers are checked and models are categorized.", "Tüm etkin sağlayıcılar kontrol edilir ve modeller kategorilere ayrılır.")}</small></div><label className="switch-line"><input type="checkbox" checked={refresh.enabled} onChange={e => setRefresh({ ...refresh, enabled: e.target.checked })} />{text("فعال", "Enabled", "Etkin")}</label><select value={refresh.runsPerDay} onChange={e => setRefresh({ ...refresh, runsPerDay: Number(e.target.value) === 2 ? 2 : 3 })}><option value={3}>{text("۳ بار در روز", "3 times daily", "Günde 3 kez")}</option><option value={2}>{text("۲ بار در روز", "2 times daily", "Günde 2 kez")}</option></select><span className="last-refresh">{refresh.lastCompletedAt ? `${text("آخرین اجرا: ", "Last run: ", "Son çalışma: ")}${new Date(refresh.lastCompletedAt).toLocaleString()}` : text("هنوز اجرا نشده", "Not run yet", "Henüz çalışmadı")}</span></div><div className="form-actions"><Button onClick={() => void save()} disabled={busy}><Save size={15} />{text("ذخیره routing و زمان‌بندی", "Save routing and schedule", "Yönlendirme ve zamanlamayı kaydet")}</Button>{notice && <span className="save-notice">{notice}</span>}</div></div></div>;
}

function AdminAiWorkbench() {
  const language = useUiLanguage(); const text = (fa: string, en: string, trText: string) => language === "en" ? en : language === "tr" ? trText : fa;
  const categories = [{ key: "chat", label: text("گفت‌وگو", "Chat", "Sohbet"), icon: MessageSquare }, { key: "coding", label: text("کدنویسی", "Coding", "Kodlama"), icon: Code2 }, { key: "image", label: text("تصویر", "Image", "Görüntü"), icon: ImageIcon }, { key: "video", label: text("ویدیو", "Video", "Video"), icon: Video }, { key: "music", label: text("موسیقی", "Music", "Müzik"), icon: Music2 }, { key: "voice", label: text("صدا", "Voice", "Ses"), icon: Mic }];
  const [category, setCategory] = useState("chat"); const [prompt, setPrompt] = useState(""); const [result, setResult] = useState(""); const [busy, setBusy] = useState(false);
  const run = async () => { if (!prompt.trim()) return; setBusy(true); const r = await authenticatedFetch("/api/ai/chat", { method: "POST", body: JSON.stringify({ message: prompt.trim(), category, adminMode: true }) }); const payload = await r.json().catch(() => ({})) as { message?: string; error?: string }; setResult(r.ok ? payload.message ?? text("پاسخ خالی بود.", "Empty response.", "Boş yanıt.") : text("provider برای این رسته آماده نیست.", "No provider is ready for this capability.", "Bu yetenek için sağlayıcı hazır değil.")); setBusy(false); };
  return <div className="admin-grid single-wide"><div className="admin-panel"><div className="card-title-row"><div><span className="eyebrow">کارگاه هوش مصنوعی مدیر</span><h2>{text("استفادهٔ مستقیم مدیر از امکانات AI", "Admin کارگاه هوش مصنوعی", "Yönetici yapay zeka çalışma alanı")}</h2></div><Bot size={19} /></div><p className="panel-lead">{text("هر رسته پنل خودش را دارد و انتخاب مدل از routing موضوعی انجام می‌شود؛ نام مدل در خروجی نمایش داده نمی‌شود.", "Each capability has its own workspace and uses the category routing policy; model names are not exposed in output.", "Her yeteneğin kendi çalışma alanı vardır ve kategori yönlendirmesini kullanır; model adları çıktıda gösterilmez.")}</p><div className="workbench-categories">{categories.map(item => <button className={category === item.key ? "active" : ""} onClick={() => setCategory(item.key)} key={item.key}><item.icon size={17} />{item.label}</button>)}</div><div className="workbench-editor"><textarea rows={7} value={prompt} onChange={e => setPrompt(e.target.value)} placeholder={text("درخواست خود را برای این رسته بنویسید…", "Write a request for this capability…", "Bu yetenek için isteğinizi yazın…")} /><div className="form-actions"><Button onClick={() => void run()} disabled={busy || !prompt.trim()}><Send size={15} />{busy ? text("در حال اجرا…", "Running…", "Çalışıyor…") : text("اجرا", "Run", "Çalıştır")}</Button><StatusPill status={busy ? "running" : "disabled"} label={busy ? text("در حال اجرا", "Running", "Çalışıyor") : text("آماده پس از provider", "Ready after provider setup", "Sağlayıcı kurulumu bekleniyor")} /></div>{result && <div className="workbench-result"><span className="eyebrow">{text("نتیجه", "Result", "Sonuç")}</span><p>{result}</p></div>}</div></div></div>;
}

function AdminCapabilities() {
  const language = useUiLanguage();
  const text = (fa: string, en: string, trText: string) => language === "en" ? en : language === "tr" ? trText : fa;
  type Capability = { capability: string; enabled: boolean; availability_status: "ready" | "unconfigured" | "unsupported" | "blocked"; requires_approval: boolean; allowed_roles: string[]; provider_required: string | null };
  const names: Record<string, [string, string, string]> = { chat: ["گفت‌وگو", "Chat", "Sohbet"], content: ["تولید محتوا", "Content generation", "İçerik üretimi"], coding: ["کدنویسی", "Coding", "Kodlama"], image: ["تولید تصویر", "Image generation", "Görüntü üretimi"], media: ["رسانه", "Media", "Medya"], voice: ["صدا و گفتار", "Voice and speech", "Ses ve konuşma"], music: ["موسیقی", "Music", "Müzik"], code_execution: ["اجرای کد", "Code execution", "Kod çalıştırma"], browser_actions: ["اقدام‌های مرورگر", "Browser actions", "Tarayıcı işlemleri"], external_connectors: ["اتصال‌های بیرونی", "External connectors", "Harici bağlantılar"] };
  const statusLabel = (status: Capability["availability_status"]) => ({ ready: text("آماده", "Ready", "Hazır"), unconfigured: text("نیازمند پیکربندی", "Needs setup", "Kurulum gerekli"), unsupported: text("پشتیبانی‌نشده", "Unsupported", "Desteklenmiyor"), blocked: text("مسدود", "Blocked", "Engellendi") })[status];
  const [capabilities, setCapabilities] = useState<Capability[]>([]); const [notice, setNotice] = useState(""); const [busy, setBusy] = useState(false);
  const load = async () => { const response = await authenticatedFetch("/api/admin/capabilities"); if (response.ok) setCapabilities((await response.json() as { capabilities: Capability[] }).capabilities); };
  useEffect(() => { void load(); }, []);
  const update = (capability: string, patch: Partial<Capability>) => setCapabilities(current => current.map(item => item.capability === capability ? { ...item, ...patch } : item));
  const save = async () => { setBusy(true); const response = await authenticatedFetch("/api/admin/capabilities", { method: "PUT", body: JSON.stringify({ capabilities: capabilities.map(item => ({ capability: item.capability, enabled: item.enabled, availabilityStatus: item.availability_status, requiresApproval: item.requires_approval, allowedRoles: item.allowed_roles, providerRequired: item.provider_required })) }) }); setNotice(response.ok ? text("سیاست قابلیت‌ها ذخیره شد.", "Capability policies saved.", "Yetenek politikaları kaydedildi.") : text("ذخیره انجام نشد.", "Save failed.", "Kaydetme başarısız.") ); setBusy(false); };
  return <div className="admin-grid single-wide"><div className="admin-panel"><div className="card-title-row"><div><span className="eyebrow">{text("مجوز قابلیت‌ها", "Capability permissions", "Yetenek izinleri")}</span><h2>{text("ماتریس مستقل قابلیت‌ها", "Independent capability matrix", "Bağımsız yetenek matrisi")}</h2></div><ShieldCheck size={19} /></div><p className="panel-lead">{text("هر قابلیت مستقل از مدل و ارائه‌دهنده وضعیت و مجوز دارد. قابلیت‌های بدون provider واقعی فقط به‌عنوان نیازمند پیکربندی نمایش داده می‌شوند.", "Every capability has its own status and permission, independent of model and provider. Capabilities without a real provider remain setup-only.", "Her yeteneğin model ve sağlayıcıdan bağımsız durumu ve izni vardır. Gerçek sağlayıcısı olmayan yetenekler yalnızca kurulum bekliyor olarak görünür.")}</p><div className="capability-list">{capabilities.map(item => { const label = names[item.capability] ?? [item.capability, item.capability, item.capability]; return <div className="capability-row" key={item.capability}><div className="capability-name"><strong>{text(label[0], label[1], label[2])}</strong><small>{item.provider_required || text("ارائه‌دهنده تعیین نشده", "No provider selected", "Sağlayıcı seçilmedi")}</small></div><select value={item.availability_status} onChange={e => update(item.capability, { availability_status: e.target.value as Capability["availability_status"] })}><option value="ready">{statusLabel("ready")}</option><option value="unconfigured">{statusLabel("unconfigured")}</option><option value="unsupported">{statusLabel("unsupported")}</option><option value="blocked">{statusLabel("blocked")}</option></select><label className="switch-line"><input type="checkbox" checked={item.enabled} onChange={e => update(item.capability, { enabled: e.target.checked })} />{text("فعال", "Enabled", "Etkin")}</label><label className="switch-line"><input type="checkbox" checked={item.requires_approval} onChange={e => update(item.capability, { requires_approval: e.target.checked })} />{text("نیازمند تأیید", "Approval required", "Onay gerekli")}</label></div>; })}</div>{capabilities.length === 0 && <div className="empty-note"><span>{text("سیاستی ثبت نشده است.", "No capability policies found.", "Yetenek politikası bulunamadı.")}</span></div>}<div className="form-actions"><Button onClick={() => void save()} disabled={busy}><Save size={15} />{text("ذخیره سیاست‌ها", "Save policies", "Politikaları kaydet")}</Button>{notice && <span className="save-notice">{notice}</span>}</div></div></div>;
}

function AdminView({ role, onTabChange }: { role: PanelRole; onTabChange?: (tab: string) => void }) {
  const isOwner = role === "owner";
  const language = useUiLanguage();
  const [tab, setTab] = useState(() => {
    const saved = localStorage.getItem("sk-admin-tab");
    const ids = ["overview", "orders", "models", "catalog", "modelTest", "routing", "capabilities", "workbench", "assistant", "inbox", "instagram", "media", "billing", "members", "health", "security"];
    // The old personality tab is gone; its prompt now lives in the assistant profiles.
    if (saved === "personality") return "assistant";
    return saved && ids.includes(saved) ? saved : "overview";
  });
  // A search result can open one admin tab directly.
  useEffect(() => {
    const open = (event: Event) => {
      const id = (event as CustomEvent<string | undefined>).detail;
      if (!id) return;
      onTabChange?.(id);
      setTab(id);
      localStorage.setItem("sk-admin-tab", id);
    };
    window.addEventListener("sk-admin-tab", open);
    return () => window.removeEventListener("sk-admin-tab", open);
  }, []);
  // A plain admin keeps orders, credit and the inbox; model settings are the owner's.
  useEffect(() => {
    if (!isOwner && !["orders", "members", "inbox", "instagram"].includes(tab)) setTab("members");
  }, [isOwner, tab]);
  const shownTab = safeAdminTab(role, tab);
  const tabs = [{ id: "overview", icon: LayoutDashboard }, { id: "orders", icon: CreditCard }, { id: "models", icon: ServerCog }, { id: "catalog", icon: Database }, { id: "modelTest", icon: Bot }, { id: "routing", icon: SlidersHorizontal }, { id: "capabilities", icon: ShieldCheck }, { id: "workbench", icon: Bot }, { id: "assistant", icon: Bot }, { id: "inbox", icon: Inbox }, { id: "instagram", icon: InstagramIcon }, { id: "media", icon: Music2 }, { id: "billing", icon: CreditCard }, { id: "members", icon: Users }, { id: "health", icon: ShieldCheck }, { id: "security", icon: ShieldCheck }];
  const tabLabels: Record<string, Record<Language, string>> = { overview: { fa: "نمای کلی", en: "Overview", tr: "Genel bakış" }, orders: { fa: "سفارش‌ها و تأیید سفارش", en: "Orders and approval", tr: "Siparişler ve onay" }, models: { fa: "ارائه‌دهنده‌ها و کلیدها", en: "Providers and keys", tr: "Sağlayıcılar ve anahtarlar" }, catalog: { fa: "فهرست مدل‌ها", en: "Model catalog", tr: "Model kataloğu" }, modelTest: { fa: "تست مدل‌ها", en: "Model test", tr: "Model testi" }, routing: { fa: "مسیریابی موضوعی", en: "Capability routing", tr: "Yetenek yönlendirme" }, capabilities: { fa: "مجوز قابلیت‌ها", en: "Capability permissions", tr: "Yetenek izinleri" }, workbench: { fa: "کارگاه استفاده مدیر", en: "Admin workbench", tr: "Yönetici çalışma alanı" }, media: { fa: "صدا و موسیقی", en: "Voice and music", tr: "Ses ve müzik" }, billing: { fa: "پرداخت و بسته‌ها", en: "Payment and packages", tr: "Ödeme ve paketler" }, members: { fa: "اعضا و سهمیه", en: "Members and quota", tr: "Üyeler ve kota" }, health: { fa: "سلامت پنل", en: "Panel health", tr: "Panel sağlığı" }, security: { fa: "امنیت و گزارش رویداد", en: "Security and audit", tr: "Güvenlik ve denetim" }, assistant: { fa: "سه شخصیت دستیار (مالک، مدیر، عضو)", en: "Three assistant personas (owner, admin, member)", tr: "Üç asistan kişiliği (sahip, yönetici, üye)" }, inbox: { fa: "صندوق پیام و تیکت", en: "Inbox and tickets", tr: "Gelen kutusu ve talepler" }, instagram: { fa: "مدیریت اینستاگرام", en: "Instagram admin", tr: "Instagram yönetimi" } };
  return <div className="page-view admin-view"><SectionHeading eyebrow={isOwner ? (language === "en" ? "Owner control room" : language === "tr" ? "Sahip kontrol odası" : "اتاق فرمان مالک") : (language === "en" ? "Admin panel" : language === "tr" ? "Yönetici paneli" : "پنل مدیر")} title="Ai.Skteam" description={isOwner ? (language === "en" ? "Manage providers, models, capabilities, AI behavior and media from one private control room." : language === "tr" ? "Sağlayıcıları, modelleri, yetenekleri, yapay zeka davranışını ve medyayı özel kontrol odasından yönetin." : "ارائه‌دهنده‌ها، مدل‌ها، قابلیت‌ها، رفتار هوش مصنوعی و رسانه را از یک اتاق فرمان خصوصی مدیریت کنید.") : (language === "en" ? "Review orders, charge credits, and answer inbox messages and tickets." : language === "tr" ? "Siparişleri inceleyin, kredi yükleyin, gelen kutusu ve talepleri yanıtlayın." : "سفارش‌ها را بررسی و تأیید کن، اعتبار شارژ کن و به صندوق پیام و تیکت‌ها جواب بده.")} action={<div className="admin-signature"><span>{tr("privateSignature", language)}</span><strong>Ai.Skteam</strong></div>} /><div className="admin-tabs">{(isOwner ? tabs : tabs.filter((item) => item.id === "orders" || item.id === "members" || item.id === "inbox" || item.id === "instagram")).map((item) => <button className={shownTab === item.id ? "active" : ""} onClick={() => { onTabChange?.(item.id); setTab(item.id); localStorage.setItem("sk-admin-tab", item.id); }} key={item.id}><item.icon size={16} />{!isOwner && item.id === "members" ? (language === "en" ? "Credit charge" : language === "tr" ? "Kredi yükleme" : "شارژ اعتبار") : (tabLabels[item.id]?.[language] ?? item.id)}</button>)}</div>{shownTab === "overview" && isOwner && <><BackupButton /><AdminOverview /></>}{shownTab === "orders" && <AdminOrders />}{shownTab === "models" && isOwner && <AdminModels />}{shownTab === "catalog" && isOwner && <AdminModelCatalog />}{shownTab === "modelTest" && isOwner && <ModelTestPanel language={language} />}{shownTab === "routing" && isOwner && <AdminModelRouting />}{shownTab === "capabilities" && isOwner && <AdminCapabilities />}{shownTab === "workbench" && isOwner && <AdminAiWorkbench />}{shownTab === "health" && isOwner && <AdminHealth />}{shownTab === "media" && isOwner && <AdminMediaStudio />}{shownTab === "billing" && isOwner && <AdminBilling language={language} />}{shownTab === "members" && (isOwner ? <AdminMembers /> : <AdminCredit />)}{shownTab === "assistant" && isOwner && <AssistantProfiles language={language} />}{shownTab === "inbox" && <AdminInbox language={language} />}{shownTab === "instagram" && <AdminInstagram language={language} />}{shownTab === "security" && isOwner && <AdminSecurity />}</div>;
}

function AdminOverview() {
  const language = useUiLanguage();
  type Overview = {
    members: number; activeMembers: number; openTickets: number; pendingOrders: number;
    quotas: { members: number; configured: number }; ledgerEntries: number;
    usage: { configured: boolean; requests: number; tokens: number; source?: string | null; note?: string | null };
  };
  const [data, setData] = useState<Overview | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    void authenticatedFetch("/api/admin/overview").then(async response => {
      if (response.ok) setData((await response.json()) as Overview);
      else setFailed(true);
    });
  }, []);
  const count = (value: number | undefined) => (value === undefined ? "…" : formatCount(value, language === "fa" ? "fa-IR" : language === "tr" ? "tr-TR" : "en-US"));
  const suspended = data ? Math.max(data.members - data.activeMembers, 0) : 0;
  const membersDetail = failed
    ? "خواندن داده انجام نشد؛ دوباره صفحه را باز کن."
    : data === null
      ? "در حال خواندن از دیتابیس…"
      : data.members === 0
        ? "هنوز هیچ پروفایلی ثبت نشده است."
        : `${count(data.members)} پروفایل ثبت‌شده${suspended ? ` · ${count(suspended)} تعلیق‌شده` : " · بدون تعلیق"}`;
  const usageDetail = failed
    ? "وضعیت مصرف خوانده نشد."
    : data === null
      ? "در حال خواندن لاگ مصرف…"
      : !data.usage.configured
        ? (data.usage.note ?? "لاگ مصرف در دسترس نیست؛ عددی جعل نمی‌شود.")
        : data.usage.requests === 0
          ? "هنوز مصرفی ثبت نشده است."
          : `${count(data.usage.tokens)} توکن امروز${data.usage.source === "supabase" ? " · از Supabase" : ""}`;
  return <><div className="metrics-grid admin-metrics">
    <MetricCard icon={Users} label="اعضای فعال" value={count(data?.activeMembers)} detail={membersDetail} tone="coral" />
    <MetricCard icon={MessageSquare} label="درخواست‌های امروز" value={count(data?.usage.requests)} detail={usageDetail} tone="mint" />
    <MetricCard icon={CreditCard} label="سفارش‌های در انتظار" value={count(data?.pendingOrders)} detail={data === null ? "در حال خواندن…" : data.pendingOrders === 0 ? "هیچ سفارشی در انتظار تأیید نیست." : "برای تأیید دستی به تب پرداخت برو."} tone="gold" />
    <MetricCard icon={Shield} label="تیکت‌های باز" value={count(data?.openTickets)} detail={data === null ? "در حال خواندن…" : data.openTickets === 0 ? "تیکت بازی نیست." : "در تب صندوق پیام پاسخ بده."} tone="violet" />
  </div><div className="admin-grid"><div className="admin-panel"><div className="card-title-row"><div><span className="eyebrow">{tr("systemStatus", language)}</span><h2>{tr("activationBoundaries", language)}</h2></div><StatusPill status={failed ? "disabled" : "ready"} /></div>
    <div className="admin-check"><span className="check-icon"><Users size={17} /></span><div><strong>سقف توکن تعیین‌شده</strong><small>{data === null ? "در حال خواندن…" : data.quotas.configured === 0 ? "برای هیچ عضوی سقف تعیین نشده است؛ از تب اعضا سقف بگذار." : `برای ${count(data.quotas.configured)} عضو سقف تعیین شده است.`}</small></div><ArrowUpRight size={15} /></div>
    <div className="admin-check"><span className="check-icon"><KeyRound size={17} /></span><div><strong>Providerهای هوش مصنوعی</strong><small>{data === null ? "در حال خواندن…" : data.usage.requests > 0 ? "درخواست واقعی ثبت شده است؛ کلیدها کار می‌کنند." : "هنوز درخواستی ثبت نشده؛ کلید و مدل پیش‌فرض را بررسی کن."}</small></div><ArrowUpRight size={15} /></div>
    <div className="admin-check"><span className="check-icon"><CreditCard size={17} /></span><div><strong>دفترکل اعتبار</strong><small>{data === null ? "در حال خواندن…" : data.ledgerEntries === 0 ? "هنوز رکوردی در دفترکل نیست." : `${count(data.ledgerEntries)} رکورد در دفترکل ثبت شده است.`}</small></div><ArrowUpRight size={15} /></div>
  </div><AuditEventsCard /></div></>;
}

function AdminModels() {
  const language = useUiLanguage();
  type Provider = { id: string; providerName: string; displayName: string | null; endpoint: string; apiType: string; defaultModel: string | null; enabled: boolean; healthStatus: string; lastError: string | null; lastTestedAt: string | null; usageTokens: number; usageAmountMinor: number; usageResetAt: string | null; lastUsageAt: string | null; keyConfigured: boolean; ineffective?: boolean; ineffectiveReason?: string | null; metadata: { monthlyLimitTokens?: number | null; monthlyLimitUsd?: number | null } };
  type Backup = { id: string; label: string; created_at: string; restored_at: string | null };
  const [providers, setProviders] = useState<Provider[]>([]);
  const [supported, setSupported] = useState<string[]>([]);
  const [backups, setBackups] = useState<Backup[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [keyInputs, setKeyInputs] = useState<Record<string, string>>({});
  const [showWizard, setShowWizard] = useState(false);
  const [modelInputs, setModelInputs] = useState<Record<string, string>>({});
  const [keyBusy, setKeyBusy] = useState<string | null>(null);
  const [keyNotices, setKeyNotices] = useState<Record<string, string>>({});
  const load = async () => {
    const [providerResponse, backupResponse] = await Promise.all([authenticatedFetch("/api/admin/providers"), authenticatedFetch("/api/admin/settings/backups")]);
    if (providerResponse.ok) { const payload = await providerResponse.json() as { providers: Provider[]; supportedProviders: string[] }; setProviders(payload.providers); setSupported(payload.supportedProviders); }
    if (backupResponse.ok) { const payload = await backupResponse.json() as { backups: Backup[] }; setBackups(payload.backups); }
  };
  useEffect(() => { void load(); }, []);
  const saveProviderKey = async (provider: Provider) => {
    const apiKey = keyInputs[provider.id]?.trim();
    if (!apiKey) return;
    setKeyBusy(provider.id);
    setKeyNotices((current) => ({ ...current, [provider.id]: "" }));
    const response = await authenticatedFetch(`/api/admin/providers/${provider.id}`, { method: "PATCH", body: JSON.stringify({ apiKey }) });
    const payload = await response.json().catch(() => ({})) as { error?: string };
    const error = payload.error;
    const message = response.ok ? "کلید با موفقیت ذخیره شد؛ مقدار خام دیگر نمایش داده نمی‌شود." : error === "SERVICE_ROLE_NOT_CONFIGURED" ? "کلید دسترسی سرور Supabase در Cloudflare تنظیم نشده است." : error === "PROVIDER_ENCRYPTION_NOT_CONFIGURED" ? "کلید رمزنگاری Provider در Cloudflare تنظیم نشده است." : error || "ذخیرهٔ کلید انجام نشد.";
    setKeyNotices((current) => ({ ...current, [provider.id]: message }));
    if (response.ok) { setKeyInputs((current) => ({ ...current, [provider.id]: "" })); await load(); }
    setKeyBusy(null);
  };
  const toggleProvider = async (provider: Provider) => { await authenticatedFetch(`/api/admin/providers/${provider.id}`, { method: "PATCH", body: JSON.stringify({ enabled: !provider.enabled }) }); await load(); };
  const deleteProvider = async (provider: Provider) => { if (!window.confirm(language === "en" ? "Delete this provider?" : language === "tr" ? "Bu sağlayıcı silinsin mi?" : "این provider حذف شود؟")) return; await authenticatedFetch(`/api/admin/providers/${provider.id}`, { method: "DELETE" }); await load(); };
  const createBackup = async () => { const response = await authenticatedFetch("/api/admin/settings/backups", { method: "POST", body: JSON.stringify({ label: `admin-settings-${new Date().toISOString()}` }) }); setNotice(response.ok ? "پشتیبان تنظیمات ساخته شد؛ secretها به‌صورت رمزنگاری‌شده نگه‌داری شدند." : "ساخت پشتیبان انجام نشد."); await load(); };
  const restoreBackup = async (backup: Backup) => { if (!window.confirm("تنظیمات provider از این پشتیبان بازیابی شود؟")) return; const response = await authenticatedFetch(`/api/admin/settings/backups/${backup.id}/restore`, { method: "POST" }); setNotice(response.ok ? "تنظیمات بازیابی شد." : "بازیابی انجام نشد."); await load(); };
  return <div className="admin-grid single-wide">
    <div className="admin-panel">
      {showWizard && (
        <div style={{ marginBottom: 24 }}>
          <ProviderWizard
            language={language}
            onCancel={() => setShowWizard(false)}
            onDone={() => { setShowWizard(false); void load(); }}
          />
        </div>
      )}
      <ProviderList language={language} onAdd={() => setShowWizard(true)} />
    </div>
    <div className="admin-panel"><div className="card-title-row"><div><span className="eyebrow">ثبت ارائه‌دهنده</span><h2>{tr("aiProviders", language)}</h2></div><span className="status-pill status-ready">{providers.length} / {supported.length}</span></div><p className="panel-lead">کلیدها فقط با رمزنگاری AES-GCM سمت سرور ذخیره می‌شوند. نام مدل برای اعضا نمایش داده نمی‌شود و کلید خام پس از ثبت دوباره قابل مشاهده نیست.</p>
      <div className="settings-panel"><div className="card-title-row"><h3>افزودن ارائه‌دهنده</h3><KeyRound size={17} /></div><p className="panel-lead">کلید را در جادوگر واحد بالا وارد کنید؛ ارائه‌دهنده و مدل‌ها خودکار پر می‌شوند. فرم دومی وجود ندارد تا رفتار هر بار یکسان باشد.</p><Button onClick={() => setShowWizard(true)}><Plus size={15} /> افزودن ارائه‌دهنده</Button></div>
      <div className="provider-grid">{providers.map((provider) => <div className="provider-card" key={provider.id}><div className="provider-logo coral">{provider.providerName.slice(0, 2)}</div><div className="provider-card-main"><strong>{provider.displayName || provider.providerName}</strong><small>{provider.endpoint} · {provider.keyConfigured ? "کلید رمزنگاری‌شده" : "بدون کلید"}</small><div className="provider-model-edit"><input aria-label={`مدل پیش‌فرض برای ${provider.displayName || provider.providerName}`} placeholder={provider.defaultModel || "شناسه مدل (برای چت الزامی)"} value={modelInputs[provider.id] ?? provider.defaultModel ?? ""} onChange={(event) => setModelInputs((current) => ({ ...current, [provider.id]: event.target.value }))} /><Button size="sm" disabled={!(modelInputs[provider.id] ?? provider.defaultModel ?? "").trim()} onClick={async () => { const response = await authenticatedFetch(`/api/admin/providers/${provider.id}`, { method: "PATCH", body: JSON.stringify({ defaultModel: modelInputs[provider.id] ?? provider.defaultModel }) }); if (response.ok) { setModelInputs((current) => ({ ...current, [provider.id]: "" })); await load(); } }}>ذخیره مدل</Button></div>{!provider.enabled && <small className="provider-setup-hint">برای استفاده در چت، Provider را فعال کنید.</small>}<small>مصرف: {Number(provider.usageTokens || 0).toLocaleString("fa-IR")} توکن · {Number(provider.usageAmountMinor || 0).toLocaleString("fa-IR")} واحد هزینه</small>{provider.ineffective && <small className="text-coral" role="note">ناکارآمد: {provider.ineffectiveReason ?? "این ارائه‌دهنده خروجی قابل استفاده نمی‌دهد."}</small>}{provider.lastError && <small className="text-coral">{provider.lastError}</small>}<div className="form-grid"><input type="password" autoComplete="new-password" aria-label={`کلید API برای ${provider.displayName || provider.providerName}`} placeholder="افزودن یا جایگزینی کلید API" value={keyInputs[provider.id] || ""} onChange={(event) => setKeyInputs((current) => ({ ...current, [provider.id]: event.target.value }))} /><Button size="sm" disabled={keyBusy === provider.id || !(keyInputs[provider.id] || "").trim()} onClick={() => void saveProviderKey(provider)}>{keyBusy === provider.id ? "در حال ذخیره…" : "ذخیره کلید"}</Button></div>{keyNotices[provider.id] && <small role="status">{keyNotices[provider.id]}</small>}</div><div className="provider-actions"><StatusPill status={provider.enabled ? "ready" : "disabled"} label={provider.enabled ? "فعال" : "غیرفعال"} /><Button variant="ghost" size="sm" onClick={() => void toggleProvider(provider)}>{provider.enabled ? "غیرفعال‌سازی" : "فعال‌سازی"}</Button><Button variant="ghost" size="icon-sm" onClick={() => void deleteProvider(provider)}><Trash2 size={15} /></Button></div></div>)}</div>{providers.length === 0 && <div className="empty-note"><Bot size={20} /><span>هنوز ارائه‌دهنده‌ای ثبت نشده است. کلید واقعی فقط از فرم امن مدیر دریافت می‌شود.</span></div>}
    </div>
    <div className="admin-panel"><div className="card-title-row"><div><span className="eyebrow">پایش مصرف</span><h2>مانیتورینگ اعتبار و مصرف کلیدها</h2></div><Activity size={18} /></div><div className="metrics-grid">{providers.slice(0, 4).map((provider) => <MetricCard key={provider.id} icon={Activity} label={provider.displayName || provider.providerName} value={Number(provider.usageTokens || 0).toLocaleString("fa-IR")} detail={provider.metadata?.monthlyLimitTokens ? `سقف ${Number(provider.metadata.monthlyLimitTokens).toLocaleString("fa-IR")} توکن` : "سقف مصرف تعیین نشده"} tone="mint" />)}</div><p className="panel-lead">مصرف از ledger و گزارش‌های provider در اینجا جمع می‌شود. اگر provider جزئیات اعتبار را ارائه نکند، وضعیت «نامشخص» نمایش داده می‌شود و مقدار حدس زده نمی‌شود.</p></div>
    <div className="admin-panel"><div className="card-title-row"><div><span className="eyebrow">پشتیبان تنظیمات</span><h2>پشتیبان‌گیری و بازیابی تنظیمات</h2></div><Button variant="outline" size="sm" onClick={() => void createBackup()}><Database size={15} /> ساخت پشتیبان</Button></div><p className="panel-lead">پشتیبان شامل endpoint، وضعیت و secret رمزنگاری‌شده است؛ هیچ کلید خامی در پاسخ API یا فایل خروجی قرار نمی‌گیرد.</p>{backups.length === 0 ? <div className="empty-note"><Archive size={18} /><span>هنوز پشتیبانی ساخته نشده است.</span></div> : <div className="rule-list">{backups.map((backup) => <div key={backup.id}><Archive size={14} /><strong>{backup.label}</strong><span>{new Date(backup.created_at).toLocaleString("fa-IR")}</span><Button variant="ghost" size="sm" onClick={() => void restoreBackup(backup)}>بازیابی</Button></div>)}</div>}</div>
  </div>;
}
function AdminMembers() {
  const language = useUiLanguage();
  const [members, setMembers] = useState<Array<{ id: string; display_name: string | null; role: string; email_verified_at: string | null; suspended_at: string | null }>>([]);
  const [summary, setSummary] = useState<{ members: number; activeMembers: number; quotas: { members: number; configured: number }; usage: { configured: boolean; requests: number; tokens: number } } | null>(null);
  const [failed, setFailed] = useState(false);
  const [total, setTotal] = useState<number | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [quotaMemberId, setQuotaMemberId] = useSessionState<string | null>("sk-admin-members-quota", null);
  const membersScrollRef = useScrollMemory<HTMLDivElement>("admin-members-list");
  const PAGE = 25;
  const loadMembers = async (offset = 0) => {
    if (offset > 0) setLoadingMore(true);
    const [response, overview] = await Promise.all([
      authenticatedFetch(`/api/admin/members?limit=${PAGE}&offset=${offset}`),
      offset === 0 ? authenticatedFetch("/api/admin/overview") : Promise.resolve(null),
    ]);
    if (response.ok) {
      const payload = await response.json() as { members: typeof members; total?: number | null; hasMore?: boolean };
      setMembers(current => (offset === 0 ? payload.members : [...current, ...payload.members]));
      setTotal(payload.total ?? null);
      setHasMore(Boolean(payload.hasMore));
    } else setFailed(true);
    if (overview?.ok) setSummary(await overview.json() as NonNullable<typeof summary>);
    setLoadingMore(false);
  };
  useEffect(() => { void loadMembers(); }, []);
  const number = (value: number | undefined) => (value === undefined ? "…" : value.toLocaleString("fa-IR"));
  const quotaText = summary === null ? "در حال خواندن…" : summary.quotas.configured === 0 ? "سقف تعیین نشده است" : `${number(summary.quotas.configured)} عضو سقف دارد`;
  return <div className="admin-grid single-wide">
    <div className="admin-panel"><div className="card-title-row"><div><span className="eyebrow">مدیریت اعضا</span><h2>{tr("membersQuota", language)}</h2></div><div className="search-box compact"><Search size={15} /><input placeholder="جست‌وجوی عضو" /></div></div>{members.length === 0 ? <div className="member-empty"><div className="empty-avatar"><Users size={22} /></div><strong>{failed ? "خواندن اعضا انجام نشد؛ دوباره تلاش کن." : tr("noMembers", language)}</strong><p>{failed ? "اتصال به سرور برقرار نشد." : "هنوز پروفایلی در این پنل ثبت نشده است."}</p></div> : <div className="rule-list is-scroll" ref={membersScrollRef}>{members.map((member) => <Fragment key={member.id}><div className="member-row is-clickable" role="button" tabIndex={0} onClick={() => window.dispatchEvent(new CustomEvent("sk-preview-member", { detail: member.id }))} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); window.dispatchEvent(new CustomEvent("sk-preview-member", { detail: member.id })); } }}><Users size={14} /><strong>{member.display_name || "بدون نام"}</strong><span>{member.role} · {member.suspended_at ? "تعلیق‌شده" : member.email_verified_at ? "تأییدشده" : "در انتظار تأیید"}</span><ProfileAvatar language="fa" name={member.display_name ?? null} fileId={null} userId={member.id} onSaved={() => void loadMembers()} compact /><Button type="button" variant="outline" size="sm" data-quota-open={member.id} aria-expanded={quotaMemberId === member.id} onClick={(event) => { event.stopPropagation(); setQuotaMemberId(current => openQuota(current, member.id)); }}>سهمیه</Button><Button type="button" variant="outline" size="sm" onClick={(event) => { event.stopPropagation(); window.dispatchEvent(new CustomEvent("sk-preview-member", { detail: member.id })); }}>پیش‌نمایش</Button></div>{quotaMemberId === member.id && <MemberQuotaPanel memberId={member.id} language={language} onClose={() => setQuotaMemberId(closeQuota())} onSaved={() => void loadMembers()} />}</Fragment>)}</div>}{members.length > 0 && (<div className="list-footer"><span>{total === null ? `${members.length.toLocaleString("fa-IR")} عضو` : `${members.length.toLocaleString("fa-IR")} از ${total.toLocaleString("fa-IR")} عضو`}</span>{hasMore ? <Button variant="outline" size="sm" onClick={() => void loadMembers(members.length)} disabled={loadingMore}>{loadingMore ? "در حال بارگذاری…" : "نمایش بیشتر"}</Button> : <em>پایان لیست</em>}</div>)}</div><div className="admin-panel"><div className="card-title-row"><div><span className="eyebrow">policy</span><h2>{tr("defaultQuota", language)}</h2></div><Settings2 size={18} /></div><div className="policy-placeholder"><span>اعضای فعال</span><strong>{summary === null ? "…" : `${number(summary.activeMembers)} از ${number(summary.members)}`}</strong><span>سقف توکن</span><strong>{quotaText}</strong><span>مصرف امروز</span><strong>{summary === null ? "…" : !summary.usage.configured ? "لاگ مصرف وصل نیست" : summary.usage.requests === 0 ? "هنوز مصرفی ثبت نشده" : `${number(summary.usage.requests)} درخواست`}</strong></div><p className="panel-lead">شارژ دستی از API مدیر فقط با مقدار صحیح و دلیل اجباری انجام می‌شود و در ledger/audit ثبت می‌گردد.</p></div></div>;
}

function AdminSecurity() {
  const language = useUiLanguage();
  const [events, setEvents] = useState<Array<{ id: string; action: string; created_at: string }>>([]);
  useEffect(() => { void authenticatedFetch("/api/admin/audit").then(async (response) => { if (response.ok) { const payload = await response.json() as { events: typeof events }; setEvents(payload.events); } }); }, []);
  return <div className="admin-grid single-wide"><div className="admin-panel"><AuditLog language={language} /></div><div className="admin-panel"><div className="card-title-row"><div><span className="eyebrow">وضعیت امنیت</span><h2>{tr("securityPosture", language)}</h2></div><ShieldCheck size={18} /></div>{[{ icon: LockKeyhole, title: "حساب مدیر", text: "۲FA و ورود بدون رمز پیش‌فرض هنوز نیازمند فعال‌سازی در Supabase Auth است." }, { icon: KeyRound, title: "Vault کلیدها", text: "کلید provider فقط از runtime سرور خوانده می‌شود و در bundle، چت یا audit وارد نمی‌شود." }, { icon: TerminalSquare, title: "اجرای sandbox", text: "اجرای کد و ZIP در backend اصلی انجام نمی‌شود؛ محیط ایزوله هنوز انتخاب نشده." }].map((item) => <div className="security-row" key={item.title}><span className="security-icon"><item.icon size={17} /></span><div><strong>{item.title}</strong><small>{item.text}</small></div><StatusPill status="disabled" /></div>)}</div><div className="admin-panel"><div className="card-title-row"><div><span className="eyebrow">مرز گزارش رویداد</span><h2>{tr("auditBoundary", language)}</h2></div><FileText size={18} /></div>{events.length === 0 ? <div className="empty-audit"><ShieldCheck size={25} /><strong>{tr("sensitiveEvents", language)}</strong><span>بعد از عملیات مدیریتی، رویداد بدون secret در اینجا ثبت می‌شود.</span></div> : <div className="rule-list">{events.map((event) => <div key={event.id}><Check size={14} />{event.action} · {new Date(event.created_at).toLocaleString("fa-IR")}</div>)}</div>}</div></div>;
}

function TimeZoneCard({ ownerDefault = false }: { ownerDefault?: boolean }) {
  const [zone, setZone] = useState(() => storedTimeZone() ?? userTimeZone(ownerDefault));
  const browser = userTimeZone(false);
  const options = TIMEZONE_CHOICES.some(item => item.value === zone) ? TIMEZONE_CHOICES : [{ value: zone, label: zone }, ...TIMEZONE_CHOICES];
  const choose = (value: string) => {
    const next = value || userTimeZone(false);
    setZone(next);
    try {
      if (value) localStorage.setItem(USER_TIMEZONE_KEY, value);
      else localStorage.removeItem(USER_TIMEZONE_KEY);
    } catch { /* private mode */ }
    window.dispatchEvent(new Event("sk-timezone-changed"));
  };
  return <div className="settings-panel"><div className="panel-icon blue"><Clock3 size={18} /></div><div><h2>منطقهٔ زمانی ساعت چت</h2><p>ساعت پیام‌ها با وقت محلی خودت نشان داده می‌شود. پیش‌فرض از مرورگر خوانده می‌شود؛ اگر منطقه‌ای انتخاب کنی همان ذخیره می‌شود.</p></div><div className="language-options"><select value={zone} onChange={event => choose(event.target.value)} aria-label="منطقهٔ زمانی">{options.map(item => <option key={item.value} value={item.value}>{item.label} ({item.value})</option>)}</select><button onClick={() => choose("")}>استفاده از منطقهٔ مرورگر ({browser})</button></div></div>;
}

function SettingsView({ language, onLanguageChange, isOwner = false }: { language: Language; onLanguageChange: (language: Language) => void; isOwner?: boolean }) {
  const chooseLanguage = (value: Language) => { onLanguageChange(value); void authenticatedFetch("/api/profile", { method: "PATCH", body: JSON.stringify({ preferredLanguage: value }) }); };
  const account = useAccountProfile();
  return <div className="page-view"><SectionHeading eyebrow="ترجیحات و اتصال‌ها" title="تنظیمات" description="زبان، عکس پروفایل، حریم نمایش مدل و اتصال‌های شخصی از اینجا کنترل می‌شوند." /><div className="settings-grid"><TimeZoneCard ownerDefault={isOwner} /><DailyCapCard /><SessionsPanel /><div className="settings-panel"><div className="panel-icon coral"><UserRound size={18} /></div><div><h2>عکس پروفایل</h2><p>عکس از گالری یا دوربین گوشی انتخاب می‌شود و در فضای خصوصی حساب می‌ماند. اگر عکسی نباشد، حرف اول نام نمایش داده می‌شود.</p></div><ProfileAvatar language={language} name={account.profile?.displayName ?? null} fileId={account.profile?.avatarFileId ?? null} onSaved={() => void account.reload()} /></div><div className="settings-panel"><div className="panel-icon coral"><Languages size={18} /></div><div><h2>{tr("interfaceLanguage", language)}</h2><p>انتخاب زبان در حساب عضو ذخیره می‌شود و در ورود بعدی قابل بازیابی است.</p></div><div className="language-options">{([['fa', 'فارسی'], ['en', 'English'], ['tr', 'Türkçe']] as const).map(([value, label]) => <button key={value} className={language === value ? "selected" : ""} onClick={() => chooseLanguage(value)}>{label}{language === value && <Check size={15} />}</button>)}</div></div><div className="settings-panel"><div className="panel-icon mint"><Bot size={18} /></div><div><h2>{tr("modelNamePrivacy", language)}</h2><p>در نمای عضو فقط عبارت «دستیار هوشمند SK» و وضعیت کلی کار نمایش داده می‌شود.</p></div><StatusPill status="ready" label="فعال" /></div><div className="settings-panel"><div className="panel-icon violet"><Bot size={18} /></div><div><h2>نوار «مدل پیش‌فرض عوض شد»</h2><p>وقتی مدل پیش‌فرض پنل وسط یک گفت‌وگو عوض شود، یک نوار کوتاه پیشنهاد گفت‌گوی تازه می‌دهد. اگر آزارت می‌دهد، همین‌جا خاموشش کن.</p></div><label className="switch-line"><input type="checkbox" defaultChecked={localStorage.getItem("sk-hide-model-banner") !== "1"} onChange={event => { localStorage.setItem("sk-hide-model-banner", event.target.checked ? "0" : "1"); window.dispatchEvent(new Event("sk-model-banner-change")); }} /> نمایش داده شود</label></div><div className="settings-panel"><div className="panel-icon gold"><GitBranch size={18} /></div><div><h2>{tr("externalConnections", language)}</h2><p>GitHub، Cloudflare، Turso و Supabase فقط با OAuth یا credential رمزگذاری‌شده و مجوز محدود متصل می‌شوند.</p></div><Button variant="outline" size="sm" disabled>{tr("addConnection", language)}</Button></div><GithubConnection /><TursoCard /><NotificationSettings />
<MemoryPanel /><ShortcutSettings /><TeamPanel language={language} /></div></div>;
}

export default function Home({ isAdmin: _adminAccess = false, onSignOut, isGuest = false }: { isAdmin?: boolean; onSignOut: () => void; isGuest?: boolean }) {
  useBackButton();
  const [guestRemaining, setGuestRemaining] = useState<number | null>(null);

  // Android shell: hide the native splash screen and register for push once.
  useEffect(() => {
    if (!isNativeApp()) return;
    void (async () => {
      try {
        const { SplashScreen } = await import("@capacitor/splash-screen");
        await SplashScreen.hide();
      } catch {
        /* not available on the web */
      }
      let deviceId = localStorage.getItem("sk.device.id");
      if (!deviceId) {
        deviceId = crypto.randomUUID();
        localStorage.setItem("sk.device.id", deviceId);
      }
      await initPushRegistration(deviceId);
    })();
  }, []);

  const [language, setLanguage] = useState<Language>(initialLanguage);
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [activeView, setActiveView] = useState<ViewKey>(initialView);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  // The coding page stays mounted after the first visit, so its scroll, open files and
  // half-written message survive moving to another section and back on a phone.
  const [codingMounted, setCodingMounted] = useState(() => initialView() === "coding");
  useEffect(() => { if (activeView === "coding") setCodingMounted(true); }, [activeView]);

  // The guest banner shows how many free real answers are left.
  useEffect(() => {
    if (!isGuest) return;
    void authenticatedFetch("/api/guest/status").then(async response => {
      if (!response.ok) return;
      const payload = (await response.json()) as { remaining?: number };
      if (typeof payload.remaining === "number") setGuestRemaining(payload.remaining);
    }).catch(() => undefined);
  }, [isGuest, activeView]);
  // The role comes from the server on every view change. Unknown shows loading, never the member menu.
  // Guests have no account role, so they skip the role lookup.
  const viewer = useViewerRole(activeView, !isGuest);
  const isAdmin = viewer.isAdmin;
  const isOwner = viewer.isOwner;
  const account = useAccountProfile(!isGuest);
  const [quota, setQuota] = useState<{ balance: number | null; todayTokens: number } | null>(null);
  // The inbox badge counts real unread messages, so it never shows 1 on an empty inbox.
  const [unreadInbox, setUnreadInbox] = useState(0);
  const [adminTab, setAdminTab] = useState(() => {
    try { return localStorage.getItem("sk-admin-tab") || "overview"; } catch { return "overview"; }
  });
  const pageContentRef = useRef<HTMLDivElement>(null);
  const scrollByView = useRef<Record<string, number>>({});
  // Every page has its own scroll key; each admin tab has one too, so members and models stay apart.
  const activeScrollKey = activeView === "admin" ? `admin:${adminTab}` : activeView;
  const activeScrollKeyRef = useRef(activeScrollKey);
  activeScrollKeyRef.current = activeScrollKey;
  // The owner can look at the panel as one real member: name, role and that member's numbers.
  type MemberPreview = {
    member: { id: string; displayName: string | null; role: string | null; avatarFileId: string | null; suspended: boolean };
    balance: number | null;
    usageConfigured: boolean;
    today: { requests: number; tokens: number };
    week: { requests: number; tokens: number };
  };
  const [previewId, setPreviewId] = useState<string | null>(() => localStorage.getItem("sk-preview-member"));
  const [preview, setPreview] = useState<MemberPreview | null>(null);

  useEffect(() => {
    if (!isOwner || !previewId) { setPreview(null); return; }
    let active = true;
    void authenticatedFetch(`/api/admin/members/${previewId}/overview`).then(async response => {
      if (!active) return;
      if (response.ok) setPreview((await response.json()) as MemberPreview);
      else setPreview(null);
    });
    return () => { active = false; };
  }, [isOwner, previewId, activeView]);

  useEffect(() => {
    const handler = (event: Event) => {
      if (!isOwner) return;
      const id = (event as CustomEvent<string | null>).detail ?? null;
      setPreviewId(id);
      if (id) localStorage.setItem("sk-preview-member", id);
      else localStorage.removeItem("sk-preview-member");
      setActiveView(id ? "chat" : "admin");
    };
    window.addEventListener("sk-preview-member", handler);
    return () => window.removeEventListener("sk-preview-member", handler);
  }, [isOwner]);

  // The bell and the side bar count real unread messages from the server.
  const refreshUnread = useCallback(async () => {
    if (isGuest) return;
    try {
      const response = await authenticatedFetch("/api/inbox/unread");
      if (!response.ok) return;
      const payload = (await response.json()) as { unread?: number };
      if (typeof payload.unread === "number") setUnreadInbox(payload.unread);
    } catch { /* offline */ }
  }, [isGuest]);

  useEffect(() => {
    if (isGuest) return;
    void refreshUnread();
    const timer = window.setInterval(() => { if (!document.hidden) void refreshUnread(); }, 15000);
    const onChanged = () => { void refreshUnread(); };
    const offResume = onAppResume(() => { void refreshUnread(); });
    window.addEventListener("sk-inbox-changed", onChanged);
    return () => {
      window.clearInterval(timer);
      offResume();
      window.removeEventListener("sk-inbox-changed", onChanged);
    };
  }, [refreshUnread, isGuest]);

  useEffect(() => { if (!isGuest) void refreshUnread(); }, [activeView, refreshUnread, isGuest]);

  // Save the scroll of each page (and admin tab) and put it back when the member returns.
  const rememberScroll = useCallback((key: string) => {
    const node = pageContentRef.current;
    if (!node) return;
    scrollByView.current[key] = node.scrollTop;
    let storage: Storage | null = null;
    try { storage = sessionStorage; } catch { storage = null; }
    saveScrollTop(storage, pageScrollKey(key), node.scrollTop);
  }, []);
  const savedScrollOf = useCallback((key: string): number => {
    const inMemory = scrollByView.current[key];
    if (typeof inMemory === "number") return inMemory;
    let storage: Storage | null = null;
    try { storage = sessionStorage; } catch { storage = null; }
    return readScrollTop(storage, pageScrollKey(key));
  }, []);

  useEffect(() => {
    const node = pageContentRef.current;
    if (!node) return;
    const saved = savedScrollOf(activeScrollKey);
    // Async lists (events, members, catalog) grow after mount: retry briefly until the height fits.
    let cancelled = false;
    let attempts = 0;
    const apply = () => {
      const current = pageContentRef.current;
      if (cancelled || !current) return;
      const target = saved;
      current.scrollTop = target;
      attempts += 1;
      if (target > 0 && Math.abs(current.scrollTop - target) > 2 && attempts < 20) {
        window.setTimeout(apply, 100);
      }
    };
    const frame = window.requestAnimationFrame(apply);
    return () => { cancelled = true; window.cancelAnimationFrame(frame); };
  }, [activeScrollKey, savedScrollOf]);

  // Returning from a tab switch or the phone menu keeps the page and its scroll exactly where it was.
  useEffect(() => {
    const save = () => rememberScroll(activeScrollKeyRef.current);
    const onHidden = () => { if (document.visibilityState === "hidden") save(); };
    document.addEventListener("visibilitychange", onHidden);
    window.addEventListener("pagehide", save);
    const offResume = onAppResume(() => {
      window.requestAnimationFrame(() => {
        const node = pageContentRef.current;
        if (!node) return;
        const target = savedScrollOf(activeScrollKeyRef.current);
        if (Math.abs(node.scrollTop - target) > 2) node.scrollTop = target;
      });
    });
    return () => {
      offResume();
      document.removeEventListener("visibilitychange", onHidden);
      window.removeEventListener("pagehide", save);
    };
  }, [rememberScroll, savedScrollOf]);

  // Browser/hash back keeps the page in sync instead of jumping to chat.
  useEffect(() => {
    const syncFromUrl = () => {
      const fromHash = window.location.hash.replace(/^#\/?/, "").split("/")[0] as ViewKey;
      if (viewKeys.includes(fromHash) && panelViewAllowed(viewer.role, fromHash)) setActiveView(fromHash);
    };
    window.addEventListener("hashchange", syncFromUrl);
    window.addEventListener("popstate", syncFromUrl);
    return () => { window.removeEventListener("hashchange", syncFromUrl); window.removeEventListener("popstate", syncFromUrl); };
  }, [viewer.role]);

  useEffect(() => {
    if (isGuest) { setQuota(null); return; }
    void authenticatedFetch("/api/usage/summary").then(async response => {
      if (!response.ok) return;
      const payload = (await response.json()) as { balance: number | null; today: { tokens: number } };
      setQuota({ balance: payload.balance, todayTokens: payload.today?.tokens ?? 0 });
    });
  }, [activeView, isGuest]);

  useEffect(() => {
    localStorage.setItem("sk-theme", theme);
    document.documentElement.classList.toggle("theme-light", theme === "light");
  }, [theme]);

  useEffect(() => {
    try { localStorage.setItem("sk-language", language); } catch { /* private mode */ }
    document.documentElement.lang = language;
    document.documentElement.dir = language === "fa" ? "rtl" : "ltr";
  }, [language]);

  // Keep the current page after a reload, a tab switch or a copy/paste trip.
  useEffect(() => {
    // Wait for the server role before redirecting: a reload or resume must not drop the owner to chat.
    if (viewer.checked && !panelViewAllowed(viewer.role, activeView)) { setActiveView("chat"); return; }
    localStorage.setItem("sk-active-view", activeView);
    if (window.location.hash !== `#${activeView}`) window.history.replaceState(null, "", `#${activeView}`);
  }, [activeView, viewer.checked, viewer.role]);

  const previewMember = isOwner ? preview?.member ?? null : null;
  const shownName = account.profile?.displayName ?? null;
  const shownRole = account.profile?.role ?? null;
  const shownAvatar = previewMember ? previewMember.avatarFileId : account.profile?.avatarFileId ?? null;
  const shownBalance = preview ? preview.balance : quota?.balance;
  const shownTokens = preview ? preview.today.tokens : (quota?.todayTokens ?? 0);

  const pageTitle = useMemo(() => {
    if (activeView === "admin") return tr("adminPanel", language);
    if (activeView === "settings") return tr("settings", language);
    if (activeView === "help") return tr("help", language);
    if (activeView === "invite") return language === "en" ? "Invite" : language === "tr" ? "Davet" : "دعوت دوستان";
    if (activeView === "download") return tr("downloadApp", language);
    return getLabel(navItems.find((item) => item.key === activeView) || navItems[0], language);
  }, [activeView, language]);

  const navigate = (view: ViewKey) => { rememberScroll(activeScrollKeyRef.current); setActiveView(view); setSidebarOpen(false); };
  // The trade page's "بپرس از دستیار" link opens the chat with the same question already typed.
  const openTradeChat = (askQuestion: string) => {
    try { sessionStorage.setItem("sk-chat-ask", askQuestion); } catch { /* private mode */ }
    navigate("chat");
  };

  // The events card and the shortcut bar speak to the shell with small window events.
  useEffect(() => {
    // Members have no access to the admin audit log, so the events page never opens for them.
    const openEvents = () => { if (isAdmin) setActiveView("events"); };
    const toggleSidebar = () => setSidebarOpen(value => !value);
    // A global search result opens its page (and its conversation or admin tab).
    const openView = (event: Event) => {
      const detail = (event as CustomEvent<{ view?: string; id?: string }>).detail ?? {};
      if (!detail.view) return;
      if (detail.view === "admin" && detail.id) {
        localStorage.setItem("sk-admin-tab", detail.id);
        window.dispatchEvent(new CustomEvent("sk-admin-tab", { detail: detail.id }));
      }
      if (detail.view === "chat" && detail.id) {
        // The chat page may not be mounted yet; it reads this on mount.
        sessionStorage.setItem("sk-open-conversation", detail.id);
        window.dispatchEvent(new CustomEvent("sk-open-conversation", { detail: detail.id }));
      }
      setActiveView(detail.view as ViewKey);
      setSidebarOpen(false);
    };
    window.addEventListener("sk-open-events", openEvents);
    window.addEventListener("sk-toggle-sidebar", toggleSidebar);
    window.addEventListener("sk-open-view", openView);
    return () => { window.removeEventListener("sk-open-events", openEvents); window.removeEventListener("sk-toggle-sidebar", toggleSidebar); window.removeEventListener("sk-open-view", openView); };
  }, []);

  // The session row on the server stays fresh while the panel is open.
  useEffect(() => {
    if (isGuest) return;
    return startSessionHeartbeat();
  }, [isGuest]);

  // Until the server says who this is, never flash the member menu: show a loading state instead.
  if (viewer.loading) {
    return (
      <LanguageContext.Provider value={language}>
        <div className="app-shell neon-dashboard role-loading-screen" role="status" aria-live="polite">
          <div className="role-loading-card">
            <img className="role-loading-logo" src="/skteam-ring.png" alt="SK Team" width={112} height={112} />
            <span className="role-loading-spinner" aria-hidden="true" />
            <strong>{language === "en" ? "Checking your account…" : language === "tr" ? "Hesabınız denetleniyor…" : "در حال بررسی نقش حساب…"}</strong>
            <small>{viewer.failed
              ? (language === "en" ? "The connection failed; trying again…" : language === "tr" ? "Bağlantı kurulamadı; yeniden deneniyor…" : "ارتباط برقرار نشد؛ دوباره تلاش می‌شود…")
              : (language === "en" ? "This takes a moment." : language === "tr" ? "Bu biraz sürebilir." : "چند لحظه صبر کن.")}</small>
          </div>
        </div>
      </LanguageContext.Provider>
    );
  }

  return <LanguageContext.Provider value={language}><div className="app-shell neon-dashboard">
    <aside className={`sidebar ${sidebarOpen ? "open" : ""}`}>
      <div className="brand"><div className="brand-mark"><img src="/skteam-ring.png" alt="SK Team" /></div><span className="brand-name" dir="ltr">SK Team</span><button className="sidebar-close" onClick={() => setSidebarOpen(false)} aria-label={tr("closeMenu", language)}><X size={18} /></button></div>
      <div className="workspace-switcher"><div className="workspace-switcher-icon"><FolderKanban size={16} /></div><div><small>{tr("activeWorkspace", language)}</small><strong>{language === "en" ? "SK Control Room" : language === "tr" ? "SK Kontrol Odası" : "اتاق فرمان SK"}</strong></div><ChevronDown size={15} /></div>
      <nav className="main-nav"><span className="nav-label">{tr("workArea", language)}</span>{navItems.filter((item) => menuVisible(viewer.role, item.key)).map((item) => <button key={item.key} className={activeView === item.key ? "active" : ""} onClick={() => navigate(item.key)}><item.icon size={17} /><span>{getLabel(item, language)}</span>{item.key === "inbox" && unreadInbox > 0 && <em>{formatCount(unreadInbox, localeOf(language))}</em>}</button>)}{isAdmin && <><span className="nav-label nav-admin-label">{isOwner ? tr("ownerPreview", language) : tr("adminPanel", language)}</span><button className={activeView === "admin" ? "active" : ""} onClick={() => navigate("admin")}><LayoutDashboard size={17} /><span>{isOwner ? tr("admin", language) : tr("adminPanel", language)}</span>{isOwner && <span className="admin-badge">مالک</span>}</button></>}</nav>
      <div className="sidebar-bottom"><button className="quota-mini quota-mini-button" onClick={() => navigate("usage")}><div className="quota-head"><span>{tr("usage", language)}</span><StatusPill status={quota ? "ready" : "disabled"} label={quota ? tr("availableCredit", language) : tr("loading", language)} /></div><strong>{shownBalance === null || shownBalance === undefined ? "۰" : formatCount(shownBalance, localeOf(language))}</strong><small>{preview && !preview.usageConfigured ? "لاگ مصرف عضو وصل نیست" : `${formatCount(shownTokens, localeOf(language))} توکن امروز`}</small></button><button className={`sidebar-link${activeView === "download" ? " active" : ""}`} onClick={() => navigate("download")}><Smartphone size={16} /> {tr("downloadApp", language)}</button><button className="sidebar-link" onClick={() => navigate("settings")}><Settings2 size={16} /> {tr("settings", language)}</button><button className="sidebar-link" onClick={() => navigate("help")}><CircleDot size={16} /> {tr("help", language)} <ArrowUpRight size={13} /></button><button className="sidebar-link" onClick={onSignOut}><LogOut size={16} /> {tr("signOut", language)}</button></div>
      <button className="profile-chip" onClick={() => navigate("settings")}><Avatar fileId={shownAvatar ?? null} name={account.profile?.displayName ?? null} size={36} /><div><strong dir="auto">{shownName || (isOwner ? tr("ownerAccount", language) : isAdmin ? tr("adminPanel", language) : tr("user", language))}</strong><small>{previewMember ? (language === "fa" ? "پیش‌نمایش عضو" : language === "tr" ? "Üye önizlemesi" : "Member preview") : shownRole === "admin" || shownRole === "super_admin" ? tr("admin", language) : tr("user", language)}</small></div><MoreHorizontal size={16} /></button>
    </aside>
    {sidebarOpen && <button className="sidebar-overlay" aria-label={tr("closeMenu", language)} onClick={() => setSidebarOpen(false)} />}
    <main className="main-area">
      {/* One h1 per page, also on the panel; the visible title lives in the top bar. */}
      <h1 style={{ position: "absolute", width: 1, height: 1, padding: 0, margin: -1, overflow: "hidden", clip: "rect(0 0 0 0)", whiteSpace: "nowrap", border: 0 }}>{pageTitle}</h1>
      {previewMember && (
        <div className="member-preview-bar" role="status">
          <span>پیش‌نمایش حساب عضو: <strong dir="auto">{previewMember.displayName || "بدون نام"}</strong> · {previewMember.role === "member" ? "عضو" : previewMember.role}</span>
          <button onClick={() => window.dispatchEvent(new CustomEvent("sk-preview-member", { detail: null }))}>خروج از پیش‌نمایش</button>
        </div>
      )}
      <header className="topbar"><div className="topbar-left"><button className="mobile-menu" onClick={() => setSidebarOpen(true)}><Menu size={20} /></button><div className="breadcrumb"><span>SK</span><span>/</span><strong>{pageTitle}</strong></div></div><div className="topbar-actions"><button className="theme-toggle" onClick={() => setTheme(theme === "dark" ? "light" : "dark")} aria-label={theme === "dark" ? "روشن" : "تیره"} title={theme === "dark" ? "تم روز" : "تم شب"}>{theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}</button><div className="secure-status"><span className="secure-dot" /> {tr("privateEnvironment", language)}</div><div className="language-select"><Languages size={15} /><select value={language} onChange={(event) => setLanguage(event.target.value as Language)} aria-label={tr("language", language)}><option value="fa">{languageLabels.fa}</option><option value="en">{languageLabels.en}</option><option value="tr">{languageLabels.tr}</option></select><ChevronDown size={13} /></div><button className="notification-button" onClick={() => navigate("inbox")} aria-label={unreadInbox > 0 ? `${formatCount(unreadInbox, localeOf(language))} پیام نخوانده` : tr("inbox", language)} title={tr("inbox", language)}><Inbox size={18} />{unreadInbox > 0 && <span className="notification-count">{formatCount(unreadInbox, localeOf(language))}</span>}</button><button className="top-avatar" aria-label={tr("settings", language)} onClick={() => navigate("settings")}><Avatar fileId={shownAvatar ?? null} name={account.profile?.displayName ?? null} size={30} /></button></div>      </header>
      <Suspense fallback={null}>
        <InstallAppBar language={language} onAction={() => { if (isGuest) window.location.assign("/download"); else navigate("download"); }} />
        <FirstVisitTour language={language} />
      </Suspense>
      {isGuest && (
        <div className="guest-topbar" role="status">
          <span>حالت مهمان · {guestRemaining !== null && guestRemaining <= 0 ? "اعتبار رایگان تمام شد" : `${guestRemaining ?? "چند"} پاسخ رایگان باقی مانده`}</span>
          <a href="/signup">ساخت حساب رایگان</a>
          <a href="/login">ورود</a>
        </div>
      )}
      {!isGuest && !previewMember && quota?.balance !== null && quota?.balance !== undefined && quota.balance < 10 && activeView !== "usage" && (
        <div className="low-balance-bar" role="status">
          <span>اعتبار کم است، شارژ کن. موجودی فعلی: {formatCount(quota.balance, localeOf(language))}</span>
          <button onClick={() => navigate("usage")}>شارژ اعتبار</button>
        </div>
      )}
      <Suspense fallback={null}><GlobalSearch /></Suspense>
      <div className="page-content" ref={pageContentRef} onScroll={() => rememberScroll(activeScrollKey)}><Suspense fallback={<div className="view-loading" role="status">در حال بارگذاری…</div>}>{activeView === "studio" && <UnifiedStudio language={language} isGuest={isGuest} />}{activeView === "coding" && isGuest && <ChatView language={language} isAdmin={false} isOwner={false} isGuest category="coding" onOpenSettings={() => navigate("admin")} />}{!isGuest && codingMounted && <div className="coding-view" hidden={activeView !== "coding"}><CodingPage language={language} /></div>}{activeView === "media" && (isOwner && !isGuest ? <UnifiedStudio language={language} initialMode="image" isGuest={isGuest} /> : <MemberImageStudio isGuest={isGuest} />)}{activeView === "instagram" && <InstagramPanel isGuest={isGuest} />}{activeView === "trade" && <TradeAssistant isGuest={isGuest} onAskChat={openTradeChat} />}{activeView === "chat" && <ChatView language={language} isAdmin={isAdmin} isOwner={isOwner} isGuest={isGuest} onOpenSettings={() => navigate("admin")} />}{activeView === "invite" && <InviteView />}{activeView === "workspaces" && <WorkspacesView />}{activeView === "files" && <FileVault language={language} />}{activeView === "inbox" && <InboxView />}{activeView === "usage" && <UsageView />}{activeView === "admin" && isAdmin && <AdminView role={viewer.role} onTabChange={(tab) => { rememberScroll(activeScrollKeyRef.current); setAdminTab(tab); }} />}{activeView === "events" && isAdmin && <EventsView />}{activeView === "settings" && !isGuest && <SettingsView language={language} onLanguageChange={setLanguage} isOwner={isOwner} />}{activeView === "help" && <HelpCenter language={language} />}{activeView === "localModels" && isOwner && !isGuest && <LocalModelsManager />}{activeView === "download" && <DownloadView language={language} />}</Suspense></div>
      <Suspense fallback={null}><ShortcutBar /></Suspense>
    </main>
  </div></LanguageContext.Provider>;
}
