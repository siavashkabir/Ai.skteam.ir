import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, CheckCircle2, Loader2, Music2, Plus, RefreshCw, Save, Star, TriangleAlert } from "lucide-react";
import { authenticatedFetch } from "@/lib/api";
import { useScrollMemory, useSessionState } from "@/lib/persistentState";
import { canTranscribe } from "@/lib/voiceTranscription";

type Language = "fa" | "en" | "tr";
type Category = "chat" | "coding" | "image" | "video" | "music" | "voice";
type FixedUnit = "none" | "image" | "video_second" | "music_track" | "audio_minute";

type ModelRow = {
  id: string;
  catalogKey: string;
  providerId: string;
  providerName: string | null;
  providerLabel: string | null;
  endpoint: string | null;
  enabled: boolean;
  visibleToMember: boolean;
  availability: string;
  /** Marked as a real photo editor (image-to-image). */
  supportsImageEdit?: boolean;
  ineffective?: boolean;
  ineffectiveReason?: string | null;
  categories: Array<{ category: Category; sortOrder: number; enabled: boolean; isDefault: boolean }>;
  keyCount: number;
  keyHint: string | null;
  pricing: { costPer1kTokens: number; fixedUnit: FixedUnit; fixedUnitCost: number; freeDailyUnits: number };
  freeRemaining: number;
  today: { units: number; requests: number; credits: number };
  /** Free or paid right now, with a short reason. The server decides, the panel only shows it. */
  billing?: { kind: "free" | "paid"; reason: string; testable: boolean };
};

type UsageRow = { day: string; model: string | null; requests: number; tokens: number; credits: number; failures: number };
type TodayRow = { modelId: string; catalogKey: string | null; provider: string | null; units: number; requests: number; credits: number };
type MusicRow = {
  id: string; catalogKey: string; providerName: string | null; enabled: boolean; availability: string;
  inMusicCategory: boolean; pricing: { fixedUnit: FixedUnit; fixedUnitCost: number; freeDailyUnits: number };
};

const CATEGORY_LABELS: Record<Category, [string, string, string]> = {
  chat: ["چت", "Chat", "Sohbet"],
  coding: ["کدنویسی", "Coding", "Kodlama"],
  image: ["تصویر", "Image", "Görüntü"],
  video: ["ویدیو", "Video", "Video"],
  music: ["موسیقی", "Music", "Müzik"],
  voice: ["صدا", "Voice", "Ses"],
};

const UNIT_LABELS: Record<FixedUnit, [string, string, string]> = {
  none: ["هزینه ثابت ندارد", "No fixed price", "Sabit fiyat yok"],
  image: ["برای هر تصویر", "Per image", "Görüntü başına"],
  video_second: ["برای هر ثانیه ویدیو", "Per video second", "Video saniyesi başına"],
  music_track: ["برای هر قطعه موسیقی", "Per music track", "Müzik parçası başına"],
  audio_minute: ["برای هر دقیقه صدا", "Per audio minute", "Ses dakikası başına"],
};

const CATEGORIES = Object.keys(CATEGORY_LABELS) as Category[];
const UNITS = Object.keys(UNIT_LABELS) as FixedUnit[];

export default function ModelCatalogPanel({ language = "fa" }: { language?: Language }) {
  const text = (fa: string, en: string, tr: string) => (language === "en" ? en : language === "tr" ? tr : fa);
  const [models, setModels] = useState<ModelRow[]>([]);
  const [usage, setUsage] = useState<{ configured: boolean; rows: UsageRow[]; today: TodayRow[] }>({ configured: false, rows: [], today: [] });
  const [music, setMusic] = useState<{ music: MusicRow[]; unsupported: Array<{ name: string; note: string; docsUrl: string }> }>({ music: [], unsupported: [] });
  const [search, setSearch] = useSessionState<string>("sk-model-catalog-search", "");
  const [filter, setFilter] = useSessionState<Category | "all">("sk-model-catalog-filter", "all");
  const [price, setPrice] = useSessionState<"free" | "paid" | "all">("sk-model-catalog-price", "free");
  const catalogScrollRef = useScrollMemory<HTMLDivElement>("admin-model-catalog");
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);

  const load = useCallback(async () => {
    const [catalog, usageResponse, musicResponse] = await Promise.all([
      authenticatedFetch("/api/admin/catalog/models"),
      authenticatedFetch("/api/admin/catalog/usage?days=7"),
      authenticatedFetch("/api/admin/catalog/music"),
    ]);
    if (catalog.ok) setModels(((await catalog.json()) as { models: ModelRow[] }).models);
    else setError(text("خواندن کاتالوگ انجام نشد.", "Could not read the catalog.", "Katalog okunamadı."));
    if (usageResponse.ok) setUsage((await usageResponse.json()) as typeof usage);
    if (musicResponse.ok) setMusic((await musicResponse.json()) as typeof music);
  }, [language]);

  useEffect(() => { void load(); }, [load]);

  const discover = async () => {
    setBusy("discover");
    setNotice(null);
    const response = await authenticatedFetch("/api/admin/models/discover", { method: "POST" });
    const payload = (await response.json().catch(() => ({}))) as { discovered?: number };
    setNotice(response.ok
      ? text(`${payload.discovered ?? 0} مدل از ارائه‌دهنده‌ها خوانده شد.`, `${payload.discovered ?? 0} models were read from providers.`, `${payload.discovered ?? 0} model sağlayıcılardan okundu.`)
      : text("خواندن مدل‌ها انجام نشد؛ کلید و آدرس را بررسی کنید.", "Discovery failed; check the key and endpoint.", "Keşif başarısız; anahtarı ve uç noktayı kontrol edin."));
    await load();
    setBusy(null);
  };

  const saveModel = async (model: ModelRow, patch: Record<string, unknown>, tag: string) => {
    setBusy(`${tag}:${model.id}`);
    setError(null);
    setNotice(null);
    const response = await authenticatedFetch(`/api/admin/catalog/models/${model.id}`, { method: "PATCH", body: JSON.stringify(patch) });
    if (response.ok) {
      setNotice(text("ذخیره شد.", "Saved.", "Kaydedildi."));
      await load();
    } else {
      setError(text("ذخیره انجام نشد.", "Save failed.", "Kaydetme başarısız."));
    }
    setBusy(null);
  };

  const toggleCategory = (model: ModelRow, category: Category) => {
    const current = model.categories.map(item => item.category);
    const next = current.includes(category) ? current.filter(item => item !== category) : [...current, category];
    if (next.length === 0) {
      setError(text("هر مدل باید حداقل در یک دسته باشد.", "A model needs at least one category.", "Bir modelin en az bir kategorisi olmalı."));
      return;
    }
    void saveModel(model, { categories: next }, "category");
  };

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return models.filter(model => {
      if (filter !== "all" && !model.categories.some(item => item.category === filter)) return false;
      if (price !== "all" && (model.billing?.kind ?? "paid") !== price) return false;
      if (!term) return true;
      return model.catalogKey.toLowerCase().includes(term)
        || (model.providerLabel ?? "").toLowerCase().includes(term)
        || (model.providerName ?? "").toLowerCase().includes(term);
    });
  }, [models, filter, price, search]);

  // Large catalogs render one short page at a time so the tab stays light and responsive.
  const PAGE_SIZE = 40;
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const paged = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  useEffect(() => { setPage(1); }, [search, filter, price]);

  return (
    <div className="admin-grid single-wide">
      <div className="admin-panel">
        <div className="card-title-row">
          <div>
            <span className="eyebrow">{text("کاتالوگ مدل‌ها", "Model catalog", "Model kataloğu")}</span>
            <h2>{text("همهٔ مدل‌ها، دسته‌ها و کلیدها در یک جا", "Every model, category and key in one place", "Tüm modeller, kategoriler ve anahtarlar tek yerde")}</h2>
          </div>
          <button className="sk-ghost catalog-btn" onClick={() => void discover()} disabled={busy !== null}>
            <RefreshCw size={15} /> {busy === "discover" ? text("در حال خواندن…", "Reading…", "Okunuyor…") : text("خواندن مدل‌ها از ارائه‌دهنده‌ها", "Read models from providers", "Modelleri sağlayıcılardan oku")}
          </button>
        </div>
        <p className="panel-lead">
          {text("دسته هر مدل را تغییر بده و مدل را فعال یا غیرفعال کن. یک مدل می‌تواند در چند دسته باشد. نام مدل هرگز به عضو نمایش داده نمی‌شود.",
            "Change a model's categories and turn it on or off. One model may be in several categories. Model names never reach a member.",
            "Bir modelin kategorilerini değiştirin ve açıp kapatın. Bir model birden çok kategoride olabilir. Model adları üyeye gösterilmez.")}
        </p>
        {notice && <div className="empty-note"><CheckCircle2 size={17} /><span>{notice}</span></div>}
        {error && <div className="provider-wizard-alert" role="alert"><TriangleAlert size={15} /><span>{error}</span></div>}

        <div className="catalog-toolbar">
          <input
            value={search}
            onChange={event => setSearch(event.target.value)}
            placeholder={text("جستجوی نام مدل یا ارائه‌دهنده", "Search a model or provider", "Model veya sağlayıcı ara")}
            aria-label={text("جستجو", "Search", "Ara")}
          />
          <select value={filter} onChange={event => setFilter(event.target.value as Category | "all")} aria-label={text("دسته", "Category", "Kategori")}>
            <option value="all">{text("همهٔ دسته‌ها", "All categories", "Tüm kategoriler")}</option>
            {CATEGORIES.map(category => <option key={category} value={category}>{text(...CATEGORY_LABELS[category])}</option>)}
          </select>
          <select value={price} onChange={event => setPrice(event.target.value as "free" | "paid" | "all")} aria-label={text("رایگان یا پولی", "Free or paid", "Ücretsiz veya ücretli")}>
            <option value="free">{text("رایگان", "Free", "Ücretsiz")}</option>
            <option value="paid">{text("پولی", "Paid", "Ücretli")}</option>
            <option value="all">{text("همه", "All", "Tümü")}</option>
          </select>
          <span className="catalog-count">{filtered.length} {text("مدل", "models", "model")}</span>
        </div>

        <div className="catalog-category-summary">
          {CATEGORIES.map(category => {
            const rows = models.filter(model => model.categories.some(item => item.category === category));
            const on = rows.filter(model => model.enabled && model.categories.some(item => item.category === category && item.enabled));
            const withKey = on.filter(model => model.keyCount > 0);
            const reason = rows.length === 0
              ? (models.some(model => model.keyCount > 0)
                ? text("مدلی برای این دسته پیدا نشد؛ کلید ارائه‌دهندهٔ این دسته را اضافه کن یا مدل را دستی اضافه کن.",
                    "No model was found for this category. Add a key for a provider of this category, or add a model by hand.",
                    "Bu kategori için model bulunamadı. Bu kategorinin sağlayıcısı için anahtar ekleyin veya modeli elle ekleyin.")
                : text("هیچ ارائه‌دهنده‌ای با کلید فعال نیست؛ اول در تب ارائه‌دهنده‌ها یک کلید اضافه کن.",
                    "No provider has an active key. Add a key in the Providers tab first.",
                    "Etkin anahtarı olan sağlayıcı yok. Önce Sağlayıcılar sekmesinde anahtar ekleyin."))
              : on.length === 0
                ? text("مدل هست ولی همه غیرفعال‌اند؛ یکی را فعال کن.", "Models exist but all are off. Turn one on.", "Modeller var ama hepsi kapalı. Birini açın.")
                : withKey.length === 0
                  ? text("مدل فعال هست ولی کلید فعال ندارد؛ کلید ارائه‌دهنده را بررسی کن.", "A model is on but has no active key. Check the provider key.", "Model açık ama etkin anahtarı yok. Sağlayıcı anahtarını kontrol edin.")
                  : text("آماده.", "Ready.", "Hazır.");
            return (
              <div className={`catalog-category-card${rows.length === 0 ? " is-empty" : ""}`} key={category}>
                <strong>{text(...CATEGORY_LABELS[category])} · {rows.length.toLocaleString("fa-IR")}</strong>
                <small>{reason}</small>
                {category === "voice" && <small className="catalog-voice-flag">{(() => {
                  const transcribers = on.filter(model => canTranscribe(model.catalogKey));
                  if (transcribers.length === 0) {
                    return text("هیچ مدل فعالی رونویسی صدا نمی‌کند؛ صدای عضو به مدل چت نمی‌رود و پیام «رونویسی فعال نیست» می‌بیند.",
                      "No enabled model transcribes audio. Member voice is not sent to the chat model; the member is told transcription is off.",
                      "Etkin hiçbir model sesi metne çevirmiyor. Üye sesi sohbet modeline gitmez; üyeye çevirinin kapalı olduğu söylenir.");
                  }
                  return text(`${transcribers.length} مدل رونویسی می‌کند: ${transcribers.map(model => model.catalogKey).join("، ")}`,
                    `${transcribers.length} model transcribes audio: ${transcribers.map(model => model.catalogKey).join(", ")}`,
                    `${transcribers.length} model sesi metne çevirir: ${transcribers.map(model => model.catalogKey).join(", ")}`);
                })()}</small>}
              </div>
            );
          })}
        </div>

        <div className="catalog-table" role="table" aria-label={text("کاتالوگ مدل‌ها", "Model catalog", "Model kataloğu")} ref={catalogScrollRef}>
          {paged.map(model => (
            <div className="catalog-row" role="row" key={model.id}>
              <div className="catalog-row-main">
                <strong>{model.catalogKey}</strong>
                <span
                  className={`model-price-tag ${model.billing?.kind === "free" ? "is-free" : "is-paid"}`}
                  title={model.billing?.reason ?? ""}
                >
                  {model.billing?.kind === "free" ? text("رایگان", "Free", "Ücretsiz") : text("پولی", "Paid", "Ücretli")}
                  <em>{model.billing?.reason ?? ""}</em>
                </span>
                <small>
                  {model.providerLabel ?? model.providerName ?? "—"}
                  {" · "}
                  {model.keyCount > 0
                    ? text(`${model.keyCount} کلید فعال${model.keyHint ? ` (${model.keyHint})` : ""}`, `${model.keyCount} active key${model.keyHint ? ` (${model.keyHint})` : ""}`, `${model.keyCount} etkin anahtar${model.keyHint ? ` (${model.keyHint})` : ""}`)
                    : text("بدون کلید فعال", "no active key", "etkin anahtar yok")}
                  {model.categories.some(item => item.category === "voice") && (
                    <span className={`catalog-voice-flag${canTranscribe(model.catalogKey) ? " can" : ""}`}>
                      {" · "}
                      {canTranscribe(model.catalogKey)
                        ? text("رونویسی صدا", "transcribes audio", "sesi metne çevirir")
                        : text("رونویسی نمی‌کند", "no transcription", "çeviri yapmaz")}
                    </span>
                  )}
                  {model.supportsImageEdit && (
                    <span className="catalog-voice-flag can">
                      {" · "}
                      {text("قابل ویرایش عکس", "photo editing", "fotoğraf düzenleme")}
                    </span>
                  )}
                  {model.ineffective && (
                    <span className="catalog-voice-flag">
                      {" · "}
                      {text("ناکارآمد", "ineffective", "etkisiz")}
                      {model.ineffectiveReason ? `: ${model.ineffectiveReason}` : ""}
                    </span>
                  )}
                </small>
              </div>

              <div className="catalog-row-categories">
                {CATEGORIES.map(category => {
                  const active = model.categories.some(item => item.category === category);
                  const isDefault = model.categories.some(item => item.category === category && item.isDefault);
                  return (
                    <button
                      key={category}
                      type="button"
                      className={`catalog-chip${active ? " on" : ""}`}
                      onClick={() => toggleCategory(model, category)}
                      disabled={busy !== null}
                      aria-pressed={active}
                    >
                      {isDefault && <Star size={11} />}
                      {text(...CATEGORY_LABELS[category])}
                    </button>
                  );
                })}
              </div>

              <div className="catalog-row-state">
                <label className="switch-line">
                  <input
                    type="checkbox"
                    checked={model.enabled}
                    disabled={busy !== null}
                    onChange={event => void saveModel(model, { enabled: event.target.checked }, "enabled")}
                  />
                  {model.enabled ? text("فعال", "On", "Açık") : text("غیرفعال", "Off", "Kapalı")}
                </label>
                <small>
                  {model.pricing.freeDailyUnits > 0
                    ? text(`رایگان امروز: ${model.freeRemaining} از ${model.pricing.freeDailyUnits}`, `Free today: ${model.freeRemaining} of ${model.pricing.freeDailyUnits}`, `Bugün ücretsiz: ${model.freeRemaining} / ${model.pricing.freeDailyUnits}`)
                    : text("سهمیهٔ رایگان ندارد", "no free quota", "ücretsiz kota yok")}
                </small>
              </div>

              <PricingEditor
                model={model}
                language={language}
                busy={busy !== null}
                onSave={pricing => void saveModel(model, { pricing }, "price")}
              />
            </div>
          ))}
          {filtered.length === 0 && <div className="catalog-empty">{text("مدلی با این فیلتر پیدا نشد.", "No model matches this filter.", "Bu filtreye uyan model yok.")}</div>}
        </div>
        {filtered.length > PAGE_SIZE && (
          <div className="catalog-pager">
            <button className="sk-ghost catalog-btn" onClick={() => setPage(Math.max(1, currentPage - 1))} disabled={currentPage <= 1}>{text("قبلی", "Previous", "Önceki")}</button>
            <span>{currentPage} / {pageCount} · {filtered.length.toLocaleString("fa-IR")} {text("مدل", "models", "model")}</span>
            <button className="sk-ghost catalog-btn" onClick={() => setPage(Math.min(pageCount, currentPage + 1))} disabled={currentPage >= pageCount}>{text("بعدی", "Next", "Sonraki")}</button>
          </div>
        )}
      </div>

      <OrderEditor models={models} language={language} busy={busy !== null} setBusy={setBusy} setNotice={setNotice} setError={setError} reload={load} />

      <div className="admin-panel">
        <div className="card-title-row">
          <div>
            <span className="eyebrow">{text("مصرف و هزینه", "Usage and cost", "Kullanım ve maliyet")}</span>
            <h2>{text("مصرف و هزینهٔ هر مدل", "Usage and cost per model", "Model başına kullanım ve maliyet")}</h2>
          </div>
        </div>
        <p className="panel-lead">
          {text("این جدول فقط برای مدیر است. نام مدل و کد خطا در اینجا دیده می‌شود و به عضو نمی‌رسد. همهٔ شکست‌ها بی‌صدا به مدل بعدی می‌روند.",
            "This table is admin only. Model names and error codes stay here and never reach a member. Every failure moves silently to the next model.",
            "Bu tablo yalnızca yönetici içindir. Model adı ve hata kodu burada kalır, üyeye gitmez. Her hata sessizce sonraki modele geçer.")}
        </p>
        <div className="catalog-table">
          {usage.today.map(row => (
            <div className="catalog-row usage-row" key={row.modelId}>
              <div className="catalog-row-main">
                <strong>{row.catalogKey ?? "—"}</strong>
                <small>{row.provider ?? "—"}</small>
              </div>
              <span>{row.units.toLocaleString("fa-IR")} {text("واحد", "units", "birim")}</span>
              <span>{row.requests.toLocaleString("fa-IR")} {text("درخواست", "requests", "istek")}</span>
              <span>{row.credits.toLocaleString("fa-IR")} {text("اعتبار", "credits", "kredi")}</span>
            </div>
          ))}
          {usage.today.length === 0 && <div className="catalog-empty">{text("امروز مصرفی ثبت نشده است.", "No usage today.", "Bugün kullanım yok.")}</div>}
        </div>
        {usage.rows.length > 0 && (
          <div className="usage-days">
            {usage.rows.slice(0, 30).map(row => (
              <div className="usage-day-row" key={`${row.day}-${row.model}-${row.requests}`}>
                <span>{row.day}</span>
                <strong>{row.model ?? "—"}</strong>
                <span>{row.requests.toLocaleString("fa-IR")} {text("درخواست", "req", "istek")}</span>
                <span>{row.tokens.toLocaleString("fa-IR")} {text("توکن", "tokens", "token")}</span>
                <span>{row.credits.toLocaleString("fa-IR")} {text("اعتبار", "credits", "kredi")}</span>
                {row.failures > 0 && <span className="text-coral">{row.failures.toLocaleString("fa-IR")} {text("خطا", "failed", "hata")}</span>}
              </div>
            ))}
          </div>
        )}
        {!usage.configured && <p className="panel-lead">{text("لاگ مصرف (Turso) تنظیم نشده است؛ عدد واقعی در دسترس نیست و عدد ساختگی نشان نمی‌دهیم.", "The usage log (Turso) is not configured; real numbers are unavailable and we show none.", "Kullanım günlüğü (Turso) ayarlı değil; gerçek sayı yok, uydurma sayı göstermiyoruz.")}</p>}
      </div>

      <div className="admin-panel">
        <div className="card-title-row">
          <div>
            <span className="eyebrow">{text("موسیقی", "Music", "Müzik")}</span>
            <h2>{text("مدل‌های موسیقی و آنچه پشتیبانی نمی‌شود", "Music models and what is not supported", "Müzik modelleri ve desteklenmeyenler")}</h2>
          </div>
          <Music2 size={19} />
        </div>
        <p className="panel-lead">
          {text("مدل‌های موسیقی از همان کلیدهای پنل جستجو می‌شوند. مدلی که ارائه‌دهنده ندارد پنهان نمی‌شود؛ با دلیل نشان داده می‌شود.",
            "Music models are found through the keys already in the panel. A model that no provider offers is not hidden; it is shown with the reason.",
            "Müzik modelleri paneldeki anahtarlarla bulunur. Sağlayıcısı olmayan model gizlenmez; nedeniyle gösterilir.")}
        </p>
        <div className="catalog-table">
          {music.music.map(row => (
            <div className="catalog-row" key={row.id}>
              <div className="catalog-row-main">
                <strong>{row.catalogKey}</strong>
                <small>{row.providerName ?? "—"}</small>
              </div>
              <span className={`status-pill ${row.inMusicCategory ? "status-ready" : "status-disabled"}`}>
                {row.inMusicCategory ? text("در دستهٔ موسیقی", "in music", "müzikte") : text("فقط نامش شبیه موسیقی است", "only the name looks like music", "yalnızca adı müzik gibi")}
              </span>
              {!row.inMusicCategory && (
                <button className="sk-ghost catalog-btn" onClick={() => {
                  const model = models.find(item => item.id === row.id);
                  if (!model) return;
                  void saveModel(model, { categories: [...model.categories.map(item => item.category), "music"] }, "music");
                }} disabled={busy !== null}>
                  <Plus size={13} /> {text("افزودن به موسیقی", "Add to music", "Müziğe ekle")}
                </button>
              )}
            </div>
          ))}
          {music.music.length === 0 && <div className="catalog-empty">{text("با کلیدهای فعلی مدل موسیقی پیدا نشد.", "No music model found with the current keys.", "Mevcut anahtarlarla müzik modeli bulunamadı.")}</div>}
        </div>
        <div className="unsupported-music">
          {music.unsupported.map(item => (
            <div className="unsupported-music-card" key={item.name}>
              <strong>{item.name}</strong>
              <span className="status-pill status-disabled">{text("پشتیبانی نمی‌شود", "Not supported", "Desteklenmiyor")}</span>
              <small>{item.note}</small>
            </div>
          ))}
        </div>
        <ManualMusicForm models={models} language={language} onSaved={load} />
      </div>
    </div>
  );
}

function PricingEditor({ model, language, busy, onSave }: { model: ModelRow; language: Language; busy: boolean; onSave: (pricing: Record<string, unknown>) => void }) {
  const text = (fa: string, en: string, tr: string) => (language === "en" ? en : language === "tr" ? tr : fa);
  const [cost, setCost] = useState(String(model.pricing.costPer1kTokens));
  const [unit, setUnit] = useState<FixedUnit>(model.pricing.fixedUnit);
  const [unitCost, setUnitCost] = useState(String(model.pricing.fixedUnitCost));
  const [free, setFree] = useState(String(model.pricing.freeDailyUnits));

  useEffect(() => {
    setCost(String(model.pricing.costPer1kTokens));
    setUnit(model.pricing.fixedUnit);
    setUnitCost(String(model.pricing.fixedUnitCost));
    setFree(String(model.pricing.freeDailyUnits));
  }, [model.pricing]);

  return (
    <div className="catalog-row-pricing">
      <label>
        <span>{text("اعتبار هر ۱۰۰۰ توکن", "Credits per 1000 tokens", "1000 token başına kredi")}</span>
        <input type="number" min={0} step="0.01" value={cost} onChange={event => setCost(event.target.value)} disabled={busy} />
      </label>
      <label>
        <span>{text("هزینهٔ ثابت", "Fixed price", "Sabit fiyat")}</span>
        <select value={unit} onChange={event => setUnit(event.target.value as FixedUnit)} disabled={busy}>
          {UNITS.map(item => <option key={item} value={item}>{text(...UNIT_LABELS[item])}</option>)}
        </select>
      </label>
      {unit !== "none" && (
        <label>
          <span>{text("مبلغ هر واحد", "Credits per unit", "Birim başına kredi")}</span>
          <input type="number" min={0} step="0.01" value={unitCost} onChange={event => setUnitCost(event.target.value)} disabled={busy} />
        </label>
      )}
      <label>
        <span>{text("سهمیهٔ رایگان روزانه", "Free daily quota", "Günlük ücretsiz kota")}</span>
        <input type="number" min={0} step="1" value={free} onChange={event => setFree(event.target.value)} disabled={busy} />
      </label>
      <button
        className="sk-ghost catalog-btn"
        disabled={busy}
        onClick={() => onSave({ costPer1kTokens: Number(cost), fixedUnit: unit, fixedUnitCost: Number(unitCost), freeDailyUnits: Number(free) })}
      >
        <Save size={13} /> {text("ذخیرهٔ قیمت", "Save price", "Fiyatı kaydet")}
      </button>
    </div>
  );
}

function OrderEditor({ models, language, busy, setBusy, setNotice, setError, reload }: {
  models: ModelRow[];
  language: Language;
  busy: boolean;
  setBusy: (value: string | null) => void;
  setNotice: (value: string | null) => void;
  setError: (value: string | null) => void;
  reload: () => Promise<void>;
}) {
  const text = (fa: string, en: string, tr: string) => (language === "en" ? en : language === "tr" ? tr : fa);
  const [category, setCategory] = useState<Category>("chat");
  const inCategory = useMemo(
    () => models
      .filter(model => model.categories.some(item => item.category === category))
      .sort((a, b) => {
        const orderA = a.categories.find(item => item.category === category)?.sortOrder ?? 100;
        const orderB = b.categories.find(item => item.category === category)?.sortOrder ?? 100;
        return orderA - orderB;
      }),
    [models, category],
  );
  const [order, setOrder] = useState<ModelRow[]>([]);
  useEffect(() => { setOrder(inCategory); }, [inCategory]);

  const defaultId = order.find(model => model.categories.some(item => item.category === category && item.isDefault))?.id ?? order[0]?.id ?? null;
  const [defaultModel, setDefaultModel] = useState<string | null>(defaultId);
  useEffect(() => { setDefaultModel(defaultId); }, [defaultId, category]);

  const move = (index: number, delta: number) => {
    const next = [...order];
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    setOrder(next);
  };

  const save = async () => {
    setBusy("order");
    setNotice(null);
    setError(null);
    const response = await authenticatedFetch("/api/admin/catalog/order", {
      method: "PUT",
      body: JSON.stringify({ category, modelIds: order.map(model => model.id), defaultModelId: defaultModel }),
    });
    if (response.ok) {
      setNotice(text("ترتیب ذخیره شد؛ سرور همین ترتیب را دنبال می‌کند.", "Order saved; the server now follows it.", "Sıra kaydedildi; sunucu artık bunu izler."));
      await reload();
    } else {
      setError(text("ذخیرهٔ ترتیب انجام نشد.", "Saving the order failed.", "Sıra kaydedilemedi."));
    }
    setBusy(null);
  };

  return (
    <div className="admin-panel">
      <div className="card-title-row">
        <div>
          <span className="eyebrow">{text("ترتیب جانشینی", "Fallback order", "Yedek sırası")}</span>
          <h2>{text("ترتیب مدل‌ها در هر دسته", "Model order inside each category", "Her kategoride model sırası")}</h2>
        </div>
        <button className="sk-ghost catalog-btn" onClick={() => void save()} disabled={busy || order.length === 0}>
          {busy ? <Loader2 size={14} className="spin" /> : <Save size={14} />} {text("ذخیرهٔ ترتیب", "Save order", "Sırayı kaydet")}
        </button>
      </div>
      <p className="panel-lead">
        {text("مدل بالا اول امتحان می‌شود. اگر جواب نداد، بی‌صدا به مدل بعدی می‌رود. ستاره یعنی مدل پیش‌فرض این دسته.",
          "The first model is tried first. If it fails, the next one runs silently. The star marks the default model of the category.",
          "İlk model önce denenir. Başarısız olursa sessizce sonrakine geçilir. Yıldız, kategorinin varsayılan modelidir.")}
      </p>
      <div className="catalog-toolbar">
        <select value={category} onChange={event => setCategory(event.target.value as Category)} aria-label={text("دسته", "Category", "Kategori")}>
          {CATEGORIES.map(item => <option key={item} value={item}>{text(...CATEGORY_LABELS[item])}</option>)}
        </select>
        <span className="catalog-count">{order.length} {text("مدل", "models", "model")}</span>
      </div>
      <div className="order-list">
        {order.map((model, index) => (
          <div className="order-row" key={model.id}>
            <span className="order-index">{index + 1}</span>
            <div className="order-name"><strong>{model.catalogKey}</strong><small>{model.providerLabel ?? model.providerName ?? "—"}</small></div>
            <button type="button" className={`order-star${defaultModel === model.id ? " on" : ""}`} onClick={() => setDefaultModel(model.id)} aria-label={text("مدل پیش‌فرض", "Default model", "Varsayılan model")}>
              <Star size={15} />
            </button>
            <button type="button" className="order-move" onClick={() => move(index, -1)} disabled={index === 0} aria-label={text("بالا", "Move up", "Yukarı")}><ArrowUp size={15} /></button>
            <button type="button" className="order-move" onClick={() => move(index, 1)} disabled={index === order.length - 1} aria-label={text("پایین", "Move down", "Aşağı")}><ArrowDown size={15} /></button>
          </div>
        ))}
        {order.length === 0 && <div className="catalog-empty">{text("در این دسته مدلی نیست. از جدول بالا دسته را اضافه کن.", "No model in this category. Add one in the table above.", "Bu kategoride model yok. Yukarıdaki tablodan ekleyin.")}</div>}
      </div>
    </div>
  );
}

function ManualMusicForm({ models, language, onSaved }: { models: ModelRow[]; language: Language; onSaved: () => Promise<void> }) {
  const text = (fa: string, en: string, tr: string) => (language === "en" ? en : language === "tr" ? tr : fa);
  const providers = useMemo(() => {
    const map = new Map<string, string>();
    for (const model of models) if (model.providerId) map.set(model.providerId, model.providerLabel ?? model.providerName ?? model.providerId);
    return [...map.entries()];
  }, [models]);
  const [providerId, setProviderId] = useState("");
  const [catalogKey, setCatalogKey] = useState("");
  const [unitCost, setUnitCost] = useState("0");
  const [free, setFree] = useState("0");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  const add = async () => {
    setBusy(true);
    setMessage(null);
    const response = await authenticatedFetch("/api/admin/catalog/models", {
      method: "POST",
      body: JSON.stringify({
        providerId,
        catalogKey: catalogKey.trim(),
        categories: ["music"],
        enabled: false,
        pricing: { fixedUnit: "music_track", fixedUnitCost: Number(unitCost), freeDailyUnits: Number(free) },
      }),
    });
    setFailed(!response.ok);
    setMessage(response.ok
      ? text("مدل موسیقی اضافه شد و در جدول بالا آمد. برای استفاده، آن را فعال کن.", "The music model was added and appears above. Turn it on to use it.", "Müzik modeli eklendi ve yukarıda göründü. Kullanmak için açın.")
      : text("افزودن مدل انجام نشد. اول ارائه‌دهنده و کلید آن را بساز.", "Adding the model failed. Create the provider and its key first.", "Model eklenemedi. Önce sağlayıcıyı ve anahtarını oluşturun."));
    if (response.ok) { setCatalogKey(""); await onSaved(); }
    setBusy(false);
  };

  return (
    <div className="manual-music">
      <div className="card-title-row"><h3>{text("افزودن دستی مدل موسیقی پولی", "Add a paid music model by hand", "Ücretli müzik modelini elle ekle")}</h3></div>
      <p className="panel-lead">
        {text("کلید را اول در تب «ارائه‌دهنده‌ها و کلیدها» اضافه کن؛ اینجا فقط مدل به آن ارائه‌دهنده وصل می‌شود. کلید اینجا نوشته یا نمایش داده نمی‌شود.",
          "Add the key first in the Providers and keys tab; here the model is only linked to that provider. No key is typed or shown here.",
          "Anahtarı önce Sağlayıcılar ve anahtarlar sekmesinde ekleyin; burada model yalnızca o sağlayıcıya bağlanır. Anahtar burada yazılmaz veya gösterilmez.")}
      </p>
      <div className="provider-wizard-grid">
        <label className="provider-wizard-field">
          <span>{text("ارائه‌دهنده", "Provider", "Sağlayıcı")}</span>
          <select value={providerId} onChange={event => setProviderId(event.target.value)} disabled={busy}>
            <option value="">{text("— انتخاب —", "— choose —", "— seç —")}</option>
            {providers.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        <label className="provider-wizard-field">
          <span>{text("نام مدل", "Model name", "Model adı")}</span>
          <input value={catalogKey} onChange={event => setCatalogKey(event.target.value)} placeholder="music-model-1" disabled={busy} />
        </label>
        <label className="provider-wizard-field">
          <span>{text("اعتبار برای هر قطعه", "Credits per track", "Parça başına kredi")}</span>
          <input type="number" min={0} step="0.01" value={unitCost} onChange={event => setUnitCost(event.target.value)} disabled={busy} />
        </label>
        <label className="provider-wizard-field">
          <span>{text("سهمیهٔ رایگان روزانه", "Free daily quota", "Günlük ücretsiz kota")}</span>
          <input type="number" min={0} step="1" value={free} onChange={event => setFree(event.target.value)} disabled={busy} />
        </label>
      </div>
      <div className="provider-wizard-actions">
        <button className="sk-primary catalog-btn" onClick={() => void add()} disabled={busy || !providerId || !catalogKey.trim()}>
          {busy ? <Loader2 size={14} className="spin" /> : <Plus size={14} />} {text("افزودن مدل", "Add model", "Model ekle")}
        </button>
      </div>
      {message && <div className={failed ? "provider-wizard-alert" : "provider-wizard-ok"} role="status">{message}</div>}
    </div>
  );
}
