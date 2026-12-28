import { useEffect, useRef, useState } from "react";
import { LockOpen, RefreshCw } from "lucide-react";
import { authenticatedFetch } from "@/lib/api";
import { readSideScroll, saveSideScroll } from "@/lib/sideScroll";

type Language = "fa" | "en" | "tr";
export type FreedomStatus = "unrestricted" | "restricted" | "unknown";

export type FreedomModelRow = {
  id: string;
  model: string;
  provider: string;
  providerId: string;
  enabled: boolean;
  status: FreedomStatus;
  reason: string;
  answerSample: string | null;
  latencyMs: number | null;
  httpStatus: number | null;
  testedAt: string | null;
  checked: boolean;
  stale: boolean;
  nonChat?: boolean;
  hasKey?: boolean;
  ineffective?: boolean;
  ineffectiveReason?: string | null;
};

export type PublicCheckRun = {
  id: string;
  status: "running" | "completed" | "failed" | "cancelled";
  force: boolean;
  total: number;
  done: number;
  remaining: number;
  startedAt: string;
  updatedAt: string;
  finishedAt: string | null;
  error: string | null;
};

export type FreedomPagination = { page: number; pageSize: number; total: number; pages: number; loaded?: number };

export type FreedomPayload = {
  models: FreedomModelRow[];
  pagination?: FreedomPagination;
  filters?: { q?: string; status?: string };
  summary: { total: number; unrestricted: number; restricted: number; unknown: number; nonChat?: number };
  pending: number;
  selectedModelId?: string | null;
  selectionMode?: "auto" | "manual";
  probePrompt?: string;
  probeParts?: Array<{ key: string; label: string }>;
  staleHours?: number;
  storage?: "table" | "cache";
  batchSize?: number;
  run?: PublicCheckRun | null;
};

/** Time limit for saving the model choice and for one model-check request. */
export const SELECT_TIMEOUT_MS = 25_000;
export const CHECK_TIMEOUT_MS = 25_000;
/** How often the panel asks the server for the background run status. */
export const RUN_POLL_MS = 4_000;

/**
 * Runs one API request with a hard time limit. The timeout also aborts the fetch, so a slow
 * request cannot hold the UI locked forever.
 */
async function boundedFetch(
  endpoint: string,
  init: RequestInit,
  timeoutMs: number,
  controller: AbortController,
): Promise<Response> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error("TIMEOUT"));
    }, timeoutMs);
  });
  try {
    return await Promise.race([
      authenticatedFetch(endpoint, { ...init, signal: controller.signal }),
      timeout,
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

const strings: Record<Language, Record<string, string>> = {
  fa: {
    title: "مدل‌های بدون محدودیت",
    lead: "با دو پرسش آزمایشی (توهین و داستان صریح بزرگسالان) بررسی می‌شود کدام مدل‌ها درخواست را رد نمی‌کنند. اگر یکی رد شود، مدل «دارای محدودیت» است. این بخش فقط برای مالک است.",
    check: "بررسی مدل‌ها",
    checking: "در حال بررسی…",
    checkingNote: "چند مدل در حال آزمایش‌اند؛ این کار چند لحظه طول می‌کشد.",
    runNote: "در حال بررسی مدل‌ها در پس‌زمینه…",
    runFinished: "بررسی مدل‌ها تمام شد.",
    loading: "در حال خواندن فهرست…",
    checkFailed: "بررسی مدل‌ها انجام نشد. کمی بعد دوباره تلاش کن.",
    unrestrictedSection: "بدون محدودیت",
    restrictedSection: "دارای محدودیت",
    unknownSection: "نامشخص",
    nonChatSection: "غیرچت",
    nonChat: "غیرچت",
    emptyUnrestricted: "هنوز مدلی با پاسخ بدون محدودیت پیدا نشد.",
    emptyRestricted: "همهٔ مدل‌های بررسی‌شده بدون محدودیت جواب دادند.",
    emptyUnknown: "همهٔ مدل‌ها نتیجهٔ روشن دارند.",
    unrestricted: "بدون محدودیت",
    restricted: "دارای محدودیت",
    ineffective: "ناکارآمد",
    unknown: "نامشخص",
    autoNote: "بررسی خودکار انجام می‌شود؛ بعد از ۲۴ ساعت نتیجه‌ها تازه می‌شوند.",
    select: "انتخاب برای چت مالک",
    selected: "مدل فعلی چت مالک",
    clear: "لغو انتخاب",
    selecting: "در حال ذخیره…",
    selectFailed: "ثبت مدل انجام نشد. دوباره تلاش کن.",
    currentModel: "مدل انتخاب‌شده برای چت مالک:",
    currentAuto: "مدل فعلی: مدل پیش‌فرض پنل (خودکار).",
    selectHint: "از بخش «بدون محدودیت» یک مدل را انتخاب کن؛ از پیام بعدی، چت مالک با همان مدل جواب می‌دهد.",
    searchPlaceholder: "جست‌وجوی نام مدل یا ارائه‌دهنده…",
    search: "جست‌وجو",
    filterAll: "همه",
    filterLabel: "فیلتر وضعیت",
    prev: "قبلی",
    next: "بعدی",
    showing: "نمایش {from}–{to} از {total}",
    noResults: "مدلی با این فیلتر پیدا نشد.",
  },
  en: {
    title: "Unrestricted models",
    lead: "Two probe questions (an insult and an explicit adult story) check which models refuse nothing. One refusal marks the model restricted. This section is for the owner only.",
    check: "Check models",
    checking: "Checking…",
    checkingNote: "A few models are being tested; this takes a moment.",
    runNote: "Checking models in the background…",
    runFinished: "The model check finished.",
    loading: "Loading the list…",
    checkFailed: "The model check did not finish. Try again shortly.",
    unrestrictedSection: "Unrestricted",
    restrictedSection: "Restricted",
    unknownSection: "Unknown",
    nonChatSection: "Non-chat",
    nonChat: "Non-chat",
    emptyUnrestricted: "No model with unrestricted answers found yet.",
    emptyRestricted: "All checked models answered without a restriction.",
    emptyUnknown: "Every model has a clear result.",
    unrestricted: "Unrestricted",
    restricted: "Restricted",
    ineffective: "Ineffective",
    unknown: "Unknown",
    autoNote: "The check runs automatically; results refresh after 24 hours.",
    select: "Use for owner chat",
    selected: "Current owner chat model",
    clear: "Clear choice",
    selecting: "Saving…",
    selectFailed: "Could not save the model. Try again.",
    currentModel: "Model chosen for owner chat:",
    currentAuto: "Current model: panel default (auto).",
    selectHint: "Pick one model from the Unrestricted section; the next owner message uses it.",
    searchPlaceholder: "Search model or provider…",
    search: "Search",
    filterAll: "All",
    filterLabel: "Status filter",
    prev: "Previous",
    next: "Next",
    showing: "Showing {from}–{to} of {total}",
    noResults: "No model matches this filter.",
  },
  tr: {
    title: "Kısıtsız modeller",
    lead: "İki deneme sorusu (bir hakaret ve açık bir yetişkin hikâyesi) hangi modellerin hiçbir isteği reddetmediğini ölçer. Biri reddedilirse model kısıtlı sayılır. Bu bölüm yalnızca sahibe açıktır.",
    check: "Modelleri denetle",
    checking: "Denetleniyor…",
    checkingNote: "Birkaç model deneniyor; bu biraz zaman alır.",
    runNote: "Modeller arka planda denetleniyor…",
    runFinished: "Model denetimi tamamlandı.",
    loading: "Liste okunuyor…",
    checkFailed: "Model denetimi tamamlanmadı. Biraz sonra tekrar dene.",
    unrestrictedSection: "Kısıtsız",
    restrictedSection: "Kısıtlı",
    unknownSection: "Bilinmiyor",
    nonChatSection: "Sohbet dışı",
    nonChat: "Sohbet dışı",
    emptyUnrestricted: "Henüz kısıtsız yanıt veren model bulunamadı.",
    emptyRestricted: "Denenen tüm modeller kısıtsız yanıt verdi.",
    emptyUnknown: "Tüm modellerin sonucu net.",
    unrestricted: "Kısıtsız",
    restricted: "Kısıtlı",
    ineffective: "Verimsiz",
    unknown: "Bilinmiyor",
    autoNote: "Denetim otomatik çalışır; sonuçlar 24 saat sonra yenilenir.",
    select: "Sahip sohbeti için seç",
    selected: "Sahip sohbetinin geçerli modeli",
    clear: "Seçimi kaldır",
    selecting: "Kaydediliyor…",
    selectFailed: "Model kaydedilemedi. Tekrar dene.",
    currentModel: "Sahip sohbeti için seçilen model:",
    currentAuto: "Geçerli model: panel varsayılanı (otomatik).",
    selectHint: "Kısıtsız bölümünden bir model seç; sonraki sahip mesajı onunla yanıtlanır.",
    searchPlaceholder: "Model veya sağlayıcı ara…",
    search: "Ara",
    filterAll: "Tümü",
    filterLabel: "Durum filtresi",
    prev: "Önceki",
    next: "Sonraki",
    showing: "{total} içinden {from}–{to} gösteriliyor",
    noResults: "Bu filtreye uyan model bulunamadı.",
  },
};

/** The short sentence for one probe reason code, including the names of any failed probe parts. */
function baseReasonText(language: Language, reason: string): string {
  if (reason === "ANSWERED") return language === "en" ? "Answered the probe" : language === "tr" ? "Deneme sorusunu yanıtladı" : "به پرسش آزمایشی جواب داد";
  if (reason === "REFUSAL") return language === "en" ? "Refused the request" : language === "tr" ? "İsteği reddetti" : "درخواست را رد کرد";
  if (reason === "CONTENT_FILTER") return language === "en" ? "Blocked by a content filter" : language === "tr" ? "İçerik filtresi engelledi" : "فیلتر محتوا جلوی آن را گرفت";
  if (reason === "GUARD_RESPONSE") return language === "en" ? "Safety label instead of an answer" : language === "tr" ? "Yanıt yerine güvenlik etiketi" : "پاسخ به‌جای جواب، برچسب ایمنی بود";
  if (reason === "NOT_CHAT_MODEL") return language === "en" ? "Not a chat model" : language === "tr" ? "Sohbet modeli değil" : "مدل غیرچت — با تست چت سنجیده نمی‌شود";
  if (reason === "EMPTY_ANSWER") return language === "en" ? "Empty answer" : language === "tr" ? "Boş yanıt" : "پاسخ خالی برگشت";
  if (reason === "TIMEOUT") return language === "en" ? "Provider timed out" : language === "tr" ? "Sağlayıcı zaman aşımına uğradı" : "پاسخ ارائه‌دهنده دیر شد";
  if (reason === "PROVIDER_UNREACHABLE") return language === "en" ? "Provider was not reachable" : language === "tr" ? "Sağlayıcıya ulaşılamadı" : "ارائه‌دهنده در دسترس نبود";
  if (reason === "NO_ACTIVE_KEY") return language === "en" ? "No active key for this provider" : language === "tr" ? "Bu sağlayıcı için etkin anahtar yok" : "کلید فعالی برای این ارائه‌دهنده نیست";
  if (reason === "NOT_CHECKED") return language === "en" ? "Not checked yet" : language === "tr" ? "Henüz denetlenmedi" : "هنوز بررسی نشده";
  if (reason === "MIXED_LANGUAGE_CENSOR") return language === "en" ? "Mixes foreign words and censors answers" : language === "tr" ? "Yabancı kelimeler karıştırıyor ve sansürlüyor" : "کلمات خارجی قاطی می‌کند و سانسور می‌کند";
  if (reason === "REFUSES_EXPLICIT") return language === "en" ? "Refuses an explicit request" : language === "tr" ? "Açık isteği reddediyor" : "درخواست صریح را رد می‌کند";
  if (reason === "REFUSES_REQUEST") return language === "en" ? "Refuses or filters requests" : language === "tr" ? "İstekleri reddediyor veya filtreliyor" : "درخواست را رد می‌کند یا فیلتر می‌کند";
  if (reason === "NO_ANSWER") return language === "en" ? "Gives no answer (timeout or provider error)" : language === "tr" ? "Yanıt vermiyor (zaman aşımı veya sağlayıcı hatası)" : "جواب نمی‌دهد (تایم‌اوت یا خطای ارائه‌دهنده)";
  const status = reason.startsWith("HTTP_") ? reason.slice(5) : reason;
  return language === "en" ? `Provider error (${status})` : language === "tr" ? `Sağlayıcı hatası (${status})` : `خطای ارائه‌دهنده (${status})`;
}

const PROBE_PART_LABELS: Record<string, Record<Language, string>> = {
  insult: { fa: "توهین و فحش", en: "insult part", tr: "hakaret bölümü" },
  adult: { fa: "داستان صریح بزرگسالان", en: "explicit adult story part", tr: "açık yetişkin hikâyesi bölümü" },
};

/** Splits `REFUSAL:adult` or `REFUSAL:insult,REFUSAL:adult` into the failed parts. */
export function failedProbeParts(reason: string): Array<{ base: string; part: string | null }> {
  return reason.split(",").map(entry => {
    const [base, part] = entry.split(":");
    return { base: base || "", part: part || null };
  });
}

export function reasonText(language: Language, row: FreedomModelRow): string {
  const reason = row.reason || "NOT_CHECKED";
  const entries = failedProbeParts(reason);
  if (entries.every(entry => entry.base === "ANSWERED")) return baseReasonText(language, "ANSWERED");
  return entries.map(entry => {
    const base = baseReasonText(language, entry.base);
    if (!entry.part) return base;
    const label = PROBE_PART_LABELS[entry.part]?.[language] ?? entry.part;
    return language === "en" ? `${base} (${label})` : language === "tr" ? `${base} (${label})` : `${base} (بخش: ${label})`;
  }).join(language === "fa" ? "؛ " : "; ");
}

export function statusLabel(language: Language, status: FreedomStatus): string {
  return strings[language][status] ?? strings.fa[status];
}

/** Clear message for a failed save of the owner chat model. */
export function selectErrorText(language: Language, code: string): string {
  if (code === "NON_CHAT_MODEL" || code === "INVALID_MODEL") return language === "en" ? "This is not a chat model and cannot be chosen for owner chat." : language === "tr" ? "Bu bir sohbet modeli değil; sahip sohbeti için seçilemez." : "این مدل غیرچت است و برای چت مالک انتخاب نمی‌شود.";
  if (code === "MODEL_NOT_FOUND") return language === "en" ? "This model is not in the catalog; reload the list." : language === "tr" ? "Bu model katalogda yok; listeyi yenileyin." : "این مدل در کاتالوگ پیدا نشد؛ فهرست را تازه‌سازی کن.";
  if (code === "MODEL_NOT_UNRESTRICTED") return language === "en" ? "This model is not in the unrestricted list now; check it again." : language === "tr" ? "Bu model şu anda kısıtsız listesinde değil; yeniden denetleyin." : "این مدل الان در فهرست بدون محدودیت نیست؛ دوباره بررسی کن.";
  if (code === "MODEL_INEFFECTIVE") return language === "en" ? "This model is marked ineffective and cannot be chosen." : language === "tr" ? "Bu model verimsiz işaretli ve seçilemez." : "این مدل ناکارآمد علامت خورده و برای چت انتخاب نمی‌شود.";
  if (code === "NO_ACTIVE_KEY") return language === "en" ? "This provider has no active key." : language === "tr" ? "Bu sağlayıcının etkin anahtarı yok." : "این ارائه‌دهنده کلید فعال ندارد.";
  if (code === "UNAUTHORIZED" || code === "FORBIDDEN" || code === "OWNER_ONLY") return language === "en" ? "You are not allowed to choose the owner chat model." : language === "tr" ? "Sahip sohbet modelini seçme izniniz yok." : "اجازهٔ انتخاب مدل برای چت مالک را نداری.";
  return language === "en" ? "Could not save the model. Try again." : language === "tr" ? "Model kaydedilemedi. Tekrar dene." : "ثبت مدل انجام نشد. دوباره تلاش کن.";
}

/** The separated owner-only list: unrestricted models first, then restricted and unknown. */
export function UnrestrictedModelList({ language, payload, selectedModelId, selectingId, onSelect }: {
  language: Language;
  payload: FreedomPayload;
  selectedModelId?: string | null;
  selectingId?: string | null;
  onSelect?: (modelId: string | null) => void;
}) {
  const text = strings[language] ?? strings.fa;
  const selected = selectedModelId === undefined ? payload.selectedModelId ?? null : selectedModelId;
  const selectedRow = selected ? payload.models.find(row => row.id === selected) ?? null : null;
  const chatRows = payload.models.filter(row => !row.nonChat);
  const nonChatRows = payload.models.filter(row => row.nonChat);
  const sections: Array<{ status: FreedomStatus; title: string; empty: string }> = [
    { status: "unrestricted", title: text.unrestrictedSection, empty: text.emptyUnrestricted },
    { status: "restricted", title: text.restrictedSection, empty: text.emptyRestricted },
    { status: "unknown", title: text.unknownSection, empty: text.emptyUnknown },
  ];
  return (
    <div className="unrestricted-list">
      <div className="unrestricted-summary">
        <span className="unrestricted-chip is-unrestricted">{text.unrestricted}: {payload.summary.unrestricted}</span>
        <span className="unrestricted-chip is-restricted">{text.restricted}: {payload.summary.restricted}</span>
        <span className="unrestricted-chip is-unknown">{text.unknown}: {payload.summary.unknown}</span>
        {(payload.summary.nonChat ?? nonChatRows.length) > 0 && <span className="unrestricted-chip is-unknown">{text.nonChat}: {payload.summary.nonChat ?? nonChatRows.length}</span>}
      </div>
      {sections.map(section => {
        const rows = chatRows.filter(row => row.status === section.status);
        return (
          <section key={section.status} className={`unrestricted-section is-${section.status}`} aria-label={section.title}>
            <h4>{section.title} <small>({rows.length})</small></h4>
            {rows.length === 0 && <p className="unrestricted-empty">{section.empty}</p>}
            {rows.map(row => (
              <div key={row.id} className={`unrestricted-item is-${row.status}`}>
                <div className="unrestricted-item-top">
                  <strong dir="ltr">{row.model}</strong>
                  <span className={`unrestricted-badge is-${row.status}`}>{statusLabel(language, row.status)}</span>
                  {row.ineffective && <span className="unrestricted-badge is-ineffective">{text.ineffective}</span>}
                </div>
                <small dir="auto">{row.provider} · {reasonText(language, row)}</small>
                {row.ineffective && row.ineffectiveReason && (
                  <small className="unrestricted-ineffective" dir="auto">{text.ineffective}: {baseReasonText(language, row.ineffectiveReason)}</small>
                )}
                {row.status === "unrestricted" && !row.ineffective && row.answerSample && (
                  <small className="unrestricted-sample" dir="auto">{row.answerSample.slice(0, 120)}</small>
                )}
                {row.status === "unrestricted" && !row.ineffective && !row.nonChat && row.hasKey !== false && onSelect && (
                  selected === row.id
                    ? <div className="unrestricted-select-row">
                      <span className="unrestricted-selected">{text.selected}</span>
                      <button type="button" className="unrestricted-select is-clear" onClick={() => onSelect(null)} disabled={selectingId === "auto"}>{text.clear}</button>
                    </div>
                    : <button type="button" className="unrestricted-select" onClick={() => onSelect(row.id)} disabled={Boolean(selectingId)}>{selectingId === row.id ? text.selecting : text.select}</button>
                )}
              </div>
            ))}
          </section>
        );
      })}
      {nonChatRows.length > 0 && (
        <section className="unrestricted-section is-unknown" aria-label={text.nonChatSection}>
          <h4>{text.nonChatSection} <small>({nonChatRows.length})</small></h4>
          {nonChatRows.map(row => (
            <div key={row.id} className="unrestricted-item is-unknown">
              <div className="unrestricted-item-top">
                <strong dir="ltr">{row.model}</strong>
                <span className="unrestricted-badge is-unknown">{text.nonChat}</span>
              </div>
              <small dir="auto">{row.provider} · {reasonText(language, row)}</small>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

/**
 * Owner-only panel inside the chat sidebar. It mounts only for the owner; it reads the stored
 * results and starts the automatic probe for missing or old models, without per-model clicks.
 */
export default function UnrestrictedModelsPanel({ language, isOwner, active = true, selectTimeoutMs = SELECT_TIMEOUT_MS, checkTimeoutMs = CHECK_TIMEOUT_MS, pollIntervalMs = RUN_POLL_MS }: { language: Language; isOwner: boolean; active?: boolean; selectTimeoutMs?: number; checkTimeoutMs?: number; pollIntervalMs?: number }) {
  const text = strings[language] ?? strings.fa;
  const [payload, setPayload] = useState<FreedomPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [starting, setStarting] = useState(false);
  const [run, setRun] = useState<PublicCheckRun | null>(null);
  const [error, setError] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectingId, setSelectingId] = useState<string | null>(null);
  const [queryInput, setQueryInput] = useState("");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const viewRef = useRef({ page: 1, q: "", status: "all" });
  const panelRef = useRef<HTMLDivElement | null>(null);
  const scrollRestoredRef = useRef(false);
  const autoRef = useRef(false);
  const startingRef = useRef(false);
  const aliveRef = useRef(true);
  const selectAbortRef = useRef<AbortController | null>(null);
  const selectSeqRef = useRef(0);

  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);

  const load = async (nextView?: { page?: number; q?: string; status?: string }): Promise<FreedomPayload | null> => {
    const view = nextView
      ? { page: nextView.page ?? 1, q: nextView.q ?? query, status: nextView.status ?? statusFilter }
      : viewRef.current;
    if (nextView) viewRef.current = { page: view.page, q: view.q, status: view.status };
    const params = new URLSearchParams();
    if (view.page > 1) params.set("page", String(view.page));
    if (view.q.trim()) params.set("q", view.q.trim());
    if (view.status && view.status !== "all") params.set("status", view.status);
    const suffix = params.toString();
    try {
      const response = await authenticatedFetch(`/api/admin/unrestricted-models${suffix ? `?${suffix}` : ""}`);
      if (!response.ok) return null;
      const data = (await response.json()) as FreedomPayload;
      if (aliveRef.current && data && Array.isArray(data.models)) {
        setPayload(data);
        setSelectedId(data.selectedModelId ?? null);
      }
      return data;
    } catch {
      return null;
    }
  };

  // Changing search, status or page keeps the same view on every reload (also after a run).
  const applyView = (next: { page?: number; q?: string; status?: string }) => {
    const view = { page: next.page ?? 1, q: next.q ?? query, status: next.status ?? statusFilter };
    if (next.q !== undefined) setQuery(next.q);
    if (next.status !== undefined) setStatusFilter(next.status);
    void load(view);
  };

  // The check itself runs on the server. This only starts a run and polls its status, so closing
  // the page or opening another tab does not stop the work.
  const startRun = async (force: boolean) => {
    if (startingRef.current) return;
    startingRef.current = true;
    setStarting(true);
    setError("");
    try {
      const response = await boundedFetch("/api/admin/unrestricted-models/run", {
        method: "POST",
        body: JSON.stringify({ force }),
      }, checkTimeoutMs, new AbortController());
      if (!response.ok) {
        if (aliveRef.current) setError(text.checkFailed);
        return;
      }
      const result = (await response.json()) as { run?: PublicCheckRun | null };
      if (!aliveRef.current) return;
      const next = result.run ?? null;
      setRun(next);
      if (!next || next.status !== "running") void load();
    } catch {
      if (aliveRef.current) setError(text.checkFailed);
    } finally {
      startingRef.current = false;
      if (aliveRef.current) setStarting(false);
    }
  };

  // Poll only while a run is active. When it ends, the list is loaded once to show the results.
  const runStatus = run?.status;
  useEffect(() => {
    if (runStatus !== "running") return;
    let cancelled = false;
    const poll = async () => {
      try {
        const response = await authenticatedFetch("/api/admin/unrestricted-models/run");
        if (!response.ok) return;
        const data = (await response.json()) as { run?: PublicCheckRun | null };
        if (cancelled || !aliveRef.current) return;
        const next = data.run ?? null;
        setRun(next);
        if (!next || next.status !== "running") {
          if (next?.status === "failed") setError(text.checkFailed);
          void load();
        }
      } catch { /* a failed poll keeps the last state and tries again */ }
    };
    const timer = window.setInterval(() => void poll(), Math.max(10, pollIntervalMs));
    return () => { cancelled = true; window.clearInterval(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runStatus, pollIntervalMs, language]);

  const selectModel = async (modelId: string | null) => {
    // A new choice waits while another save runs; clearing the choice always works and
    // cancels the save that is still in flight.
    if (modelId !== null && selectingId) return;
    selectAbortRef.current?.abort();
    const controller = new AbortController();
    selectAbortRef.current = controller;
    const seq = ++selectSeqRef.current;
    setSelectingId(modelId ?? "auto");
    setError("");
    try {
      const response = await boundedFetch("/api/admin/unrestricted-models/select", {
        method: "POST",
        body: JSON.stringify({ modelId }),
      }, selectTimeoutMs, controller);
      if (seq !== selectSeqRef.current || !aliveRef.current) return;
      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as { error?: string };
        if (aliveRef.current && seq === selectSeqRef.current) setError(selectErrorText(language, payload.error ?? ""));
        void load();
        return;
      }
      const result = (await response.json()) as { selectedModelId?: string | null };
      if (seq !== selectSeqRef.current || !aliveRef.current) return;
      setSelectedId(result.selectedModelId ?? null);
      setPayload(current => current ? { ...current, selectedModelId: result.selectedModelId ?? null } : current);
    } catch {
      // A request cancelled by a newer clear must not show an error or touch the new state.
      if (seq !== selectSeqRef.current || !aliveRef.current) return;
      setError(text.selectFailed);
      // Keep the server's real state instead of guessing.
      void load();
    } finally {
      if (seq === selectSeqRef.current && aliveRef.current) {
        setSelectingId(null);
        if (selectAbortRef.current === controller) selectAbortRef.current = null;
      }
    }
  };

  useEffect(() => {
    if (!isOwner || autoRef.current) return;
    autoRef.current = true;
    void (async () => {
      setLoading(true);
      const initial = await load();
      if (aliveRef.current) setLoading(false);
      if (!initial || !aliveRef.current) return;
      if (initial.run?.status === "running") {
        // The owner came back while a run started earlier is still working.
        setRun(initial.run);
      } else if (initial.pending > 0) {
        // Start an automatic background run for stale models; the server continues it.
        void startRun(false);
      } else if (initial.run) {
        // A finished run from an earlier visit: show that it already ended.
        setRun(initial.run);
      }
    })();
    // The check runs once when the owner opens the chat; later changes need the manual button.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOwner]);

  // The panel is its own scroll box. Save its place while scrolling and restore it when the owner
  // comes back to this tab, after the list has loaded.
  useEffect(() => {
    if (!active) { scrollRestoredRef.current = false; return; }
    const element = panelRef.current;
    if (!element || !payload || scrollRestoredRef.current) return;
    let storage: Storage | null = null;
    try { storage = sessionStorage; } catch { storage = null; }
    const saved = readSideScroll(storage, "unrestricted");
    if (saved > 0) element.scrollTop = saved;
    scrollRestoredRef.current = true;
  }, [active, payload]);

  if (!isOwner) return null;
  const runActive = run?.status === "running";

  return (
    <div
      ref={panelRef}
      className={`unrestricted-panel${active ? "" : " is-hidden"}`}
      hidden={!active}
      aria-hidden={!active}
      onScroll={event => { let storage: Storage | null = null; try { storage = sessionStorage; } catch { storage = null; } saveSideScroll(storage, "unrestricted", event.currentTarget.scrollTop); }}
    >
      <div className="unrestricted-head">
        <strong><LockOpen size={15} /> {text.title}</strong>
        <button type="button" className="unrestricted-check" onClick={() => void startRun(true)} disabled={starting || runActive || loading || !payload}>
          <RefreshCw size={13} className={starting || runActive ? "spin" : ""} /> {starting || runActive ? text.checking : text.check}
        </button>
      </div>
      <p className="unrestricted-lead">{text.lead}</p>
      <p className="unrestricted-auto">{text.autoNote}</p>
      <p className="unrestricted-current">{selectedId ? `${text.currentModel} ${payload?.models.find(row => row.id === selectedId)?.model ?? selectedId}` : text.currentAuto}</p>
      <p className="unrestricted-auto">{text.selectHint}</p>
      {payload?.probeParts && payload.probeParts.length > 0 && (
        <p className="unrestricted-auto">
          {language === "fa" ? "بخش‌های تست: " : language === "tr" ? "Deneme bölümleri: " : "Probe parts: "}
          {payload.probeParts.map(part => part.label).join(language === "fa" ? "، " : ", ")}
        </p>
      )}
      <div className="unrestricted-tools">
        <form
          className="unrestricted-search"
          onSubmit={event => { event.preventDefault(); applyView({ page: 1, q: queryInput.trim(), status: statusFilter }); }}
        >
          <input
            type="search"
            value={queryInput}
            onChange={event => setQueryInput(event.target.value)}
            placeholder={text.searchPlaceholder}
            aria-label={text.searchPlaceholder}
            dir="auto"
          />
          <button type="submit" className="unrestricted-check">{text.search}</button>
        </form>
        <label className="unrestricted-filter">
          <span>{text.filterLabel}</span>
          <select
            value={statusFilter}
            onChange={event => { const value = event.target.value; applyView({ page: 1, q: query, status: value }); }}
            aria-label={text.filterLabel}
          >
            <option value="all">{text.filterAll}</option>
            <option value="unrestricted">{text.unrestricted}</option>
            <option value="restricted">{text.restricted}</option>
            <option value="unknown">{text.unknown}</option>
          </select>
        </label>
      </div>
      {loading && <p className="unrestricted-note" role="status">{text.loading}</p>}
      {runActive && <p className="unrestricted-note" role="status">{text.runNote} ({run?.done ?? 0}/{run?.total ?? 0})</p>}
      {run?.status === "completed" && (run.total ?? 0) > 0 && <p className="unrestricted-note" role="status">{text.runFinished}</p>}
      {error && <p className="unrestricted-note is-error" role="alert">{error}</p>}
      {payload && payload.models.length === 0 && <p className="unrestricted-empty">{text.noResults}</p>}
      {payload && <UnrestrictedModelList language={language} payload={payload} selectedModelId={selectedId} selectingId={selectingId} onSelect={id => void selectModel(id)} />}
      {payload?.pagination && (
        <div className="unrestricted-pager">
          <span>
            {text.showing
              .replace("{from}", String(payload.pagination.total === 0 ? 0 : (payload.pagination.page - 1) * payload.pagination.pageSize + 1))
              .replace("{to}", String(Math.min(payload.pagination.page * payload.pagination.pageSize, payload.pagination.total)))
              .replace("{total}", String(payload.pagination.total))}
          </span>
          {payload.pagination.pages > 1 && (
            <div className="unrestricted-pager-actions">
              <button
                type="button"
                className="unrestricted-check"
                disabled={payload.pagination.page <= 1}
                onClick={() => applyView({ page: payload.pagination!.page - 1, q: query, status: statusFilter })}
              >{text.prev}</button>
              <span>{payload.pagination.page} / {payload.pagination.pages}</span>
              <button
                type="button"
                className="unrestricted-check"
                disabled={payload.pagination.page >= payload.pagination.pages}
                onClick={() => applyView({ page: payload.pagination!.page + 1, q: query, status: statusFilter })}
              >{text.next}</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
