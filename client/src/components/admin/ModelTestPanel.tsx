import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Ban, CheckCircle2, Download, Filter, Loader2, Play, RefreshCw, Square, Star, TriangleAlert } from "lucide-react";
import { authenticatedFetch } from "@/lib/api";

type Language = "fa" | "en" | "tr";
type Billing = { kind: "free" | "paid"; reason: string; testable: boolean };
type TestRow = {
  id: string; model_id: string | null; provider_id: string | null; model: string; provider: string | null;
  ok: boolean; http_status: number | null; error_code: string | null; latency_ms: number | null;
  answer_sample: string | null; tested_at: string;
};
export type ModelRow = {
  id: string; model: string; providerId: string; provider: string | null;
  availability: string; enabled: boolean; billing: Billing; last: TestRow | null;
  testable?: boolean; notTestableReason?: "NOT_CHAT_MODEL" | "BATCH_ENDPOINT" | null;
  hasKey?: boolean; hasEndpoint?: boolean;
};
type Failure = { id: string; at: string; code: string | null; trail: Array<{ model?: string; provider?: string; code?: string; status?: number; latencyMs?: number }> };

/** How many tests run at the same time. Small on purpose: a burst would burn the provider quota. */
export const CONCURRENCY = 3;
/** How often the page asks the server for the background run status. */
export const RUN_POLL_MS = 4_000;

export type PublicTestRun = {
  id: string; status: "running" | "completed" | "failed" | "cancelled";
  total: number; done: number; remaining: number;
  startedAt: string; updatedAt: string; finishedAt: string | null; error: string | null;
};
/** Codes from the server that mean "skipped", not "the model failed". */
export const NOT_A_FAILURE_CODES = new Set(["NOT_CHAT_MODEL", "BATCH_ENDPOINT", "NO_ACTIVE_KEY", "NO_ENDPOINT", "KEY_DECRYPT_FAILED"]);

const label = (language: Language, fa: string, en: string, tr: string) => (language === "en" ? en : language === "tr" ? tr : fa);

/** Clear wording for a real test failure or a skipped model, instead of a raw code alone. */
export function testErrorLabel(language: Language, code: string): string {
  if (code === "NO_ACTIVE_KEY") return label(language, "کلید فعال ندارد", "No active key", "Etkin anahtar yok");
  if (code === "KEY_DECRYPT_FAILED") return label(language, "کلید قابل خواندن نیست", "The key cannot be read", "Anahtar okunamıyor");
  if (code === "NOT_CHAT_MODEL") return label(language, "مدل غیرچت — با تست چت سنجیده نمی‌شود", "Not a chat model", "Sohbet modeli değil");
  if (code === "BATCH_ENDPOINT") return label(language, "مدل batch — با تست چت سنجیده نمی‌شود", "Batch model, not chat", "Toplu model, sohbet değil");
  if (code === "NO_ENDPOINT") return label(language, "آدرس ارائه‌دهنده ثبت نشده", "Provider has no endpoint", "Sağlayıcı adresi yok");
  if (code === "EMPTY_ANSWER") return label(language, "پاسخ خالی برگشت", "Empty answer", "Boş yanıt");
  if (code === "TIMEOUT") return label(language, "پاسخ دیر شد", "Timed out", "Zaman aşımı");
  if (code === "REQUEST_FAILED") return label(language, "ارتباط برقرار نشد", "Request failed", "İstek başarısız");
  const http = /^HTTP_(\d{3})$/.exec(code)?.[1];
  if (http === "400") return label(language, "درخواست رد شد (۴۰۰)", "Bad request (400)", "Geçersiz istek (400)");
  if (http === "401" || http === "403") return label(language, `کلید رد شد (${http})`, `Key rejected (${http})`, `Anahtar reddedildi (${http})`);
  if (http === "404") return label(language, "مدل روی این ارائه‌دهنده پیدا نشد (۴۰۴)", "Model not found (404)", "Model bulunamadı (404)");
  if (http === "429") return label(language, "سقف یا محدودیت سرعت (۴۲۹)", "Rate limited (429)", "Hız sınırı (429)");
  if (http && Number(http) >= 500) return label(language, `خطای ارائه‌دهنده (${http})`, `Provider error (${http})`, `Sağlayıcı hatası (${http})`);
  return code || label(language, "خطا", "Error", "Hata");
}

/** The result cell of one model: real result, non-chat label, or "no key" with clear wording. */
export function TestResultCell({ language, model }: { language: Language; model: ModelRow }) {
  if (model.testable === false) {
    return (
      <div className="model-test-result">
        <span className="model-test-status is-skipped">{testErrorLabel(language, model.notTestableReason ?? "NOT_CHAT_MODEL")}</span>
      </div>
    );
  }
  if (model.hasKey === false) {
    return (
      <div className="model-test-result">
        <span className="model-test-status is-skipped">{testErrorLabel(language, "NO_ACTIVE_KEY")}</span>
      </div>
    );
  }
  if (model.hasEndpoint === false) {
    return (
      <div className="model-test-result">
        <span className="model-test-status is-skipped">{testErrorLabel(language, "NO_ENDPOINT")}</span>
      </div>
    );
  }
  if (!model.last) return <div className="model-test-result"><small>{label(language, "تست نشده", "Untested", "Test edilmedi")}</small></div>;
  if (isSkippedResult(model.last)) {
    return (
      <div className="model-test-result">
        <span className="model-test-status is-skipped">{testErrorLabel(language, model.last.error_code ?? "NOT_CHAT_MODEL")}</span>
      </div>
    );
  }
  return (
    <div className="model-test-result">
      <span className={`model-test-status ${model.last.ok ? "is-ok" : "is-error"}`}>
        {model.last.ok ? <CheckCircle2 size={14} /> : <Ban size={14} />}
        {model.last.ok ? label(language, "موفق", "Ok", "Başarılı") : testErrorLabel(language, model.last.error_code ?? "")}
      </span>
      <small>{model.last.http_status ?? 0} · {model.last.latency_ms ?? 0}ms</small>
    </div>
  );
}

/** A result row that means "skipped", not "the model failed". */
export function isSkippedResult(result: Pick<TestRow, "ok" | "error_code"> | null | undefined): boolean {
  return Boolean(result && !result.ok && result.error_code && NOT_A_FAILURE_CODES.has(result.error_code));
}

/** Only a live chat model with an active key and an endpoint can get a chat test. */
export function canTestModel(model: ModelRow): boolean {
  return model.testable !== false && model.hasKey !== false && model.hasEndpoint !== false;
}

/** Applies the search, price, state and sort controls of the panel. */
export function filterModelRows(
  models: ModelRow[],
  controls: { price: "free" | "paid" | "all"; state: "all" | "ok" | "error" | "untested"; search: string; sort: "model" | "latency" | "status" },
): ModelRow[] {
  const term = controls.search.trim().toLowerCase();
  const rows = models.filter(model => {
    if (controls.price !== "all" && model.billing.kind !== controls.price) return false;
    // "Ok" and "failed" are real results of chat models only. A non-chat model or a skipped row
    // is never counted as a success or as a failure.
    if (controls.state === "ok" && !(canTestModel(model) && model.last?.ok === true)) return false;
    if (controls.state === "error" && !(canTestModel(model) && model.last && !model.last.ok && !isSkippedResult(model.last))) return false;
    if (controls.state === "untested" && model.last && !isSkippedResult(model.last)) return false;
    if (!term) return true;
    return model.model.toLowerCase().includes(term) || (model.provider ?? "").toLowerCase().includes(term);
  });
  return rows.sort((a, b) => {
    if (controls.sort === "latency") return (a.last?.latency_ms ?? Number.MAX_SAFE_INTEGER) - (b.last?.latency_ms ?? Number.MAX_SAFE_INTEGER);
    if (controls.sort === "status") return Number(a.last?.ok ?? false) - Number(b.last?.ok ?? false);
    return a.model.localeCompare(b.model);
  });
}

/** Free counts for the header: free chat models that can be tested, and free rows in the catalog. */
export function freeCounts(models: ModelRow[]): { freeTestable: number; freeAll: number } {
  const free = models.filter(model => model.billing.kind === "free");
  return { freeTestable: free.filter(canTestModel).length, freeAll: free.length };
}

/** Runs `task` over `items` with at most `limit` at a time. `stopped()` ends it between items. */
export async function runLimited<T>(items: T[], limit: number, task: (item: T) => Promise<void>, stopped: () => boolean): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (!stopped()) {
      const index = next++;
      if (index >= items.length) return;
      await task(items[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
}

export default function ModelTestPanel({ language = "fa", pollIntervalMs = RUN_POLL_MS }: { language?: Language; pollIntervalMs?: number }) {
  const text = (fa: string, en: string, tr: string) => (language === "en" ? en : language === "tr" ? tr : fa);
  const [models, setModels] = useState<ModelRow[]>([]);
  const [message, setMessage] = useState("");
  const [historyReady, setHistoryReady] = useState(true);
  const [historyNote, setHistoryNote] = useState<string | null>(null);
  const [price, setPrice] = useState<"free" | "paid" | "all">("free");
  const [state, setState] = useState<"all" | "ok" | "error" | "untested">("all");
  const [sort, setSort] = useState<"model" | "latency" | "status">("model");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [starting, setStarting] = useState(false);
  const [run, setRun] = useState<PublicTestRun | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [failures, setFailures] = useState<Failure[]>([]);
  const wasRunning = useRef(false);
  const runActive = run?.status === "running";
  const running = starting || runActive;
  const done = run?.done ?? 0;
  const total = run?.total ?? 0;

  const load = useCallback(async () => {
    const response = await authenticatedFetch("/api/admin/model-tests");
    if (!response.ok) { setError(text("خواندن فهرست مدل‌ها انجام نشد.", "Could not read the model list.", "Model listesi okunamadı.")); return; }
    const payload = (await response.json()) as { models: ModelRow[]; message?: string; historyReady?: boolean; historyNote?: string | null };
    setModels(payload.models);
    setMessage(payload.message ?? "");
    setHistoryReady(payload.historyReady !== false);
    setHistoryNote(payload.historyNote ?? null);
    const failed = await authenticatedFetch("/api/admin/model-failures");
    if (failed.ok) setFailures(((await failed.json()) as { failures: Failure[] }).failures);
  }, [language]);

  const loadRun = useCallback(async () => {
    const response = await authenticatedFetch("/api/admin/model-tests/run");
    if (!response.ok) return;
    const payload = (await response.json().catch(() => ({}))) as { run?: PublicTestRun | null };
    setRun(payload.run ?? null);
  }, []);

  useEffect(() => { void load(); void loadRun(); }, [load, loadRun]);

  // The server owns the run. The page only polls the status and reloads the table when it ends.
  useEffect(() => {
    if (!runActive) return;
    const timer = window.setInterval(() => {
      void authenticatedFetch("/api/admin/model-tests/run").then(async response => {
        if (!response.ok) return;
        const payload = (await response.json().catch(() => ({}))) as { run?: PublicTestRun | null; active?: boolean };
        const next = payload.run ?? null;
        setRun(next);
        if (next?.status === "running") { wasRunning.current = true; return; }
        if (wasRunning.current || next) {
          wasRunning.current = false;
          setNotice(current => current ?? (next?.status === "cancelled"
            ? text("تست متوقف شد.", "The test stopped.", "Test durduruldu.")
            : next?.status === "failed"
              ? text("تست در پس‌زمینه با خطا متوقف شد.", "The background test failed.", "Arka plan testi hata verdi.")
              : text("تست همهٔ مدل‌های این فهرست تمام شد.", "The test finished for this list.", "Bu liste için test bitti.")));
          void load();
        }
      });
    }, Math.max(10, pollIntervalMs));
    return () => window.clearInterval(timer);
  }, [runActive, pollIntervalMs, load, text]);

  const filtered = useMemo(
    () => filterModelRows(models, { price, state, search, sort }),
    [models, price, state, search, sort],
  );

  // Render a short page at a time: the full test list can hold thousands of rows.
  const PAGE_SIZE = 40;
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const paged = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  useEffect(() => { setPage(1); }, [price, state, search, sort]);

  const canTest = canTestModel;

  const start = async (rows: ModelRow[]) => {
    if (running || rows.length === 0) return;
    // Non-chat models and models without a key are labelled clearly and never sent to a chat test.
    const runnable = rows.filter(canTest);
    const skipped = rows.length - runnable.length;
    if (runnable.length === 0) {
      setError(null);
      setNotice(text("در این فهرست مدل قابل تستی نیست؛ مدل‌های غیرچت یا بدون کلید کنار گذاشته شدند.", "No testable model in this list; non-chat or keyless models were skipped.", "Bu listede test edilebilir model yok; sohbet dışı veya anahtarsız modeller atlandı."));
      return;
    }
    setStarting(true);
    setError(null);
    setNotice(null);
    wasRunning.current = true;
    try {
      const response = await authenticatedFetch("/api/admin/model-tests/run", {
        method: "POST",
        body: JSON.stringify({ modelIds: runnable.map(model => model.id) }),
      });
      const payload = (await response.json().catch(() => ({}))) as { run?: PublicTestRun; error?: string };
      if (!response.ok || !payload.run) {
        setError(payload.error === "SERVER_NOT_CONFIGURED"
          ? text("سرور آماده نیست؛ کمی بعد دوباره تلاش کن.", "The server is not ready; try again in a moment.", "Sunucu hazır değil; biraz sonra tekrar deneyin.")
          : text("شروع تست در پس‌زمینه انجام نشد؛ دوباره تلاش کن.", "Could not start the background test; try again.", "Arka plan testi başlatılamadı; tekrar deneyin."));
        wasRunning.current = false;
        return;
      }
      setRun(payload.run);
      setNotice(skipped > 0
        ? text(`تست در پس‌زمینه شروع شد. ${skipped} مدل غیرچت یا بدون کلید کنار گذاشته شد.`, `The background test started. ${skipped} non-chat or keyless models were skipped.`, `Arka plan testi başladı. ${skipped} sohbet dışı veya anahtarsız model atlandı.`)
        : text("تست در پس‌زمینه شروع شد. می‌توانی صفحه را ببندی؛ ادامه پیدا می‌کند.", "The test started in the background. You can close the page; it continues.", "Test arka planda başladı. Sayfayı kapatabilirsiniz; devam eder."));
      if (payload.run.status !== "running") { wasRunning.current = false; void load(); }
    } catch {
      wasRunning.current = false;
      setError(text("ارتباط با سرور برقرار نشد؛ دوباره تلاش کن.", "Could not reach the server; try again.", "Sunucuya ulaşılamadı; tekrar deneyin."));
    } finally {
      setStarting(false);
    }
  };

  const stopRun = async () => {
    const response = await authenticatedFetch("/api/admin/model-tests/run/cancel", { method: "POST" });
    if (!response.ok) return;
    const payload = (await response.json().catch(() => ({}))) as { run?: PublicTestRun | null };
    setRun(payload.run ?? null);
  };

  const retestFailed = () => {
    // Only real failures of testable models: skipped rows are not failures.
    const rows = models.filter(model => canTest(model) && model.last && !model.last.ok && !NOT_A_FAILURE_CODES.has(model.last.error_code ?? ""));
    void start(rows);
  };

  const selectForPanel = async (model: ModelRow) => {
    setError(null);
    setNotice(null);
    if (!canTest(model)) {
      setError(text("این مدل غیرچت یا بدون کلید فعال است و برای پنل چت انتخاب نمی‌شود.", "This model is not a chat model or has no active key, so it cannot be chosen for chat.", "Bu model sohbet modeli değil veya etkin anahtarı yok; sohbet için seçilemez."));
      return;
    }
    try {
      const response = await authenticatedFetch("/api/admin/model-tests/select", { method: "POST", body: JSON.stringify({ modelId: model.id, category: "chat" }) });
      if (response.ok) {
        setNotice(text(`${model.model} برای پنل چت انتخاب شد.`, `${model.model} is chosen for the chat panel.`, `${model.model} sohbet paneli için seçildi.`));
        return;
      }
      const payload = (await response.json().catch(() => ({}))) as { error?: string; detail?: string };
      const code = payload.error ?? "";
      if (code === "NOT_CHAT_MODEL" || code === "BATCH_ENDPOINT" || code === "INVALID_MODEL") {
        setError(text("این مدل مدل چت نیست و برای پنل چت انتخاب نمی‌شود.", "This is not a chat model and cannot be chosen for chat.", "Bu bir sohbet modeli değil; sohbet için seçilemez."));
      } else if (code === "MODEL_NOT_FOUND") {
        setError(text("این مدل در کاتالوگ پیدا نشد؛ فهرست را تازه‌سازی کن.", "This model is not in the catalog; reload the list.", "Bu model katalogda yok; listeyi yenileyin."));
      } else if (code === "UNAUTHORIZED" || code === "FORBIDDEN" || code === "OWNER_ONLY") {
        setError(text("اجازهٔ انتخاب مدل برای پنل را نداری.", "You are not allowed to choose a model for the panel.", "Panel için model seçme izniniz yok."));
      } else {
        setError(text("ذخیرهٔ انتخاب مدل انجام نشد؛ چند لحظه بعد دوباره تلاش کن.", "Could not save the model choice; try again in a moment.", "Model seçimi kaydedilemedi; biraz sonra tekrar deneyin."));
      }
    } catch {
      setError(text("ارتباط با سرور برقرار نشد؛ دوباره تلاش کن.", "Could not reach the server; try again.", "Sunucuya ulaşılamadı; tekrar deneyin."));
    }
  };

  const downloadCsv = async () => {
    const response = await authenticatedFetch("/api/admin/model-tests/csv");
    if (!response.ok) { setError(text("خروجی CSV آماده نشد.", "CSV is not ready.", "CSV hazır değil.")); return; }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "model-tests.csv";
    link.click();
    URL.revokeObjectURL(url);
  };

  const counts = freeCounts(models);
  const progress = total > 0 ? Math.round((done / total) * 100) : 0;

  return (
    <div className="admin-grid single-wide">
      <div className="admin-panel">
        <div className="card-title-row">
          <div>
            <span className="eyebrow">{text("تست مدل‌ها", "Model test", "Model testi")}</span>
            <h2>{text("کدام مدل همین حالا جواب می‌دهد؟", "Which model answers right now?", "Hangi model şu anda yanıt veriyor?")}</h2>
          </div>
          <div className="catalog-toolbar-actions">
            <button className="sk-ghost catalog-btn" onClick={() => void load()} disabled={running}><RefreshCw size={15} />{text("تازه‌سازی", "Reload", "Yenile")}</button>
            <button className="sk-ghost catalog-btn" onClick={() => void downloadCsv()}><Download size={15} />CSV</button>
          </div>
        </div>
        <p className="panel-lead">
          {text("هر مدل چت یک پیام کوتاه فارسی می‌گیرد و نتیجه (موفق یا خطا، کد خطا، تأخیر) ذخیره می‌شود. مدل‌های غیرچت و مدل‌هایی که کلید فعال ندارند تست نمی‌شوند و با برچسب روشن کنار گذاشته می‌شوند. نام مدل فقط در همین صفحهٔ مدیر دیده می‌شود.",
            "Each chat model gets one short Persian message and the result (ok or error, error code, latency) is saved. Non-chat models and models without an active key are skipped with a clear label. Model names stay on this admin page only.",
            "Her sohbet modeli kısa bir Farsça mesaj alır ve sonuç kaydedilir. Sohbet dışı ve etkin anahtarı olmayan modeller açık bir etiketle atlanır. Model adları yalnızca bu yönetici sayfasında kalır.")}
        </p>
        {runActive && <div className="empty-note" role="status"><Loader2 size={15} className="spin" /><span>{text("در حال تست مدل‌ها در پس‌زمینه… می‌توانی صفحه را ببندی؛ ادامه پیدا می‌کند.", "Testing models in the background… You can close the page; it continues.", "Modeller arka planda test ediliyor… Sayfayı kapatabilirsiniz; devam eder.")}</span></div>}
        <p className="catalog-count">
          {text(`پیام تست: «${message}»`, `Test message: “${message}”`, `Test mesajı: “${message}”`)}
          {" · "}
          {counts.freeAll > counts.freeTestable
            ? text(`${counts.freeTestable} مدل چت رایگان قابل تست (از ${counts.freeAll} مدل رایگان کاتالوگ)`, `${counts.freeTestable} free chat models testable (of ${counts.freeAll} free catalog models)`, `Test edilebilir ${counts.freeTestable} ücretsiz sohbet modeli (katalogdaki ${counts.freeAll} ücretsiz modelden)`)
            : text(`${counts.freeTestable} مدل چت رایگان قابل تست`, `${counts.freeTestable} free chat models testable`, `Test edilebilir ${counts.freeTestable} ücretsiz sohbet modeli`)}
        </p>
        {!historyReady && historyNote && <div className="provider-wizard-alert" role="alert"><TriangleAlert size={15} /><span>{historyNote}</span></div>}
        {notice && <div className="empty-note"><CheckCircle2 size={17} /><span>{notice}</span></div>}
        {!running && state === "ok" && filtered.length === 0 && <p className="panel-lead">{text("هنوز هیچ مدل چت قابل تستی نتیجهٔ موفق واقعی ندارد؛ مدل غیرچت و ردیف‌های ردشده در این فیلتر شمرده نمی‌شوند.", "No testable chat model has a real successful result yet; non-chat and skipped rows are not counted here.", "Henüz test edilebilir hiçbir sohbet modelinin gerçek başarılı sonucu yok.")}</p>}
        {error && <div className="provider-wizard-alert" role="alert"><TriangleAlert size={15} /><span>{error}</span></div>}

        <div className="catalog-toolbar">
          <input value={search} onChange={event => setSearch(event.target.value)} placeholder={text("جستجوی مدل یا ارائه‌دهنده", "Search a model or provider", "Model veya sağlayıcı ara")} aria-label={text("جستجو", "Search", "Ara")} />
          <select value={price} onChange={event => setPrice(event.target.value as "free" | "paid" | "all")} aria-label={text("رایگان یا پولی", "Free or paid", "Ücretsiz veya ücretli")}>
            <option value="free">{text("رایگان", "Free", "Ücretsiz")}</option>
            <option value="paid">{text("پولی", "Paid", "Ücretli")}</option>
            <option value="all">{text("همه", "All", "Tümü")}</option>
          </select>
          <select value={state} onChange={event => setState(event.target.value as typeof state)} aria-label={text("وضعیت", "State", "Durum")}>
            <option value="all">{text("همهٔ وضعیت‌ها", "All states", "Tüm durumlar")}</option>
            <option value="ok">{text("موفق", "Ok", "Başarılı")}</option>
            <option value="error">{text("خطادار", "Failed", "Hatalı")}</option>
            <option value="untested">{text("تست‌نشده", "Untested", "Test edilmedi")}</option>
          </select>
          <select value={sort} onChange={event => setSort(event.target.value as typeof sort)} aria-label={text("مرتب‌سازی", "Sort", "Sırala")}>
            <option value="model">{text("نام مدل", "Model name", "Model adı")}</option>
            <option value="latency">{text("کم‌ترین تأخیر", "Fastest", "En hızlı")}</option>
            <option value="status">{text("خطادارها اول", "Failures first", "Önce hatalar")}</option>
          </select>
          <span className="catalog-count"><Filter size={13} /> {filtered.length} {text("مدل", "models", "model")}</span>
        </div>

        <div className="model-test-actions">
          <button className="sk-primary" onClick={() => void start(filtered)} disabled={running || filtered.length === 0}>
            {running ? <Loader2 size={15} className="spin" /> : <Play size={15} />}
            {running ? text("در حال تست…", "Testing…", "Test ediliyor…") : text("تست این فهرست", "Test this list", "Bu listeyi test et")}
          </button>
          <button className="sk-ghost catalog-btn" onClick={retestFailed} disabled={running}><RefreshCw size={15} />{text("تست مجدد خطادارها", "Retest failed", "Hataları yeniden test et")}</button>
          {runActive && <button className="sk-ghost catalog-btn is-danger" onClick={() => void stopRun()}><Square size={14} />{text("توقف", "Stop", "Durdur")}</button>}
          {total > 0 && <span className="catalog-count">{done} / {total}</span>}
        </div>
        {total > 0 && (
          <div className="model-test-progress" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
            <div style={{ width: `${progress}%` }} />
          </div>
        )}

        <div className="catalog-table" role="table" aria-label={text("نتیجهٔ تست مدل‌ها", "Model test results", "Model test sonuçları")}>
          {paged.map(model => (
            <div className="catalog-row model-test-row" role="row" key={model.id}>
              <div className="catalog-row-main">
                <strong>{model.model}</strong>
                <span className={`model-price-tag ${model.billing.kind === "free" ? "is-free" : "is-paid"}`} title={model.billing.reason}>
                  {model.billing.kind === "free" ? text("رایگان", "Free", "Ücretsiz") : text("پولی", "Paid", "Ücretli")}
                  <em>{model.billing.reason}</em>
                </span>
                <small>{model.provider ?? "—"}</small>
              </div>
              <TestResultCell language={language} model={model} />
              <button className="sk-ghost catalog-btn" onClick={() => void selectForPanel(model)} disabled={model.testable === false}><Star size={14} />{text("انتخاب برای پنل", "Use for the panel", "Panel için seç")}</button>
              <button className="sk-ghost catalog-btn" onClick={() => void start([model])} disabled={running || !canTest(model)}><Play size={14} />{text("تست", "Test", "Test")}</button>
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

      <div className="admin-panel">
        <div className="card-title-row"><div><span className="eyebrow">{text("آخرین شکست‌ها", "Latest failures", "Son hatalar")}</span><h2>{text("کدام مدل با چه کدی رد شد", "Which model failed and why", "Hangi model neden reddedildi")}</h2></div></div>
        <p className="panel-lead">{text("این فهرست از نوبت‌هایی می‌آید که هیچ مدلی جواب نداد. هر ردیف مدل، کد و تأخیر همان تلاش را نشان می‌دهد.", "This list comes from turns where no model answered. Each row shows the model, code and latency of that attempt.", "Bu liste hiçbir modelin yanıt vermediği turlardan gelir. Her satır o denemenin modelini, kodunu ve gecikmesini gösterir.")}</p>
        <div className="catalog-table">
          {failures.slice(0, 30).map(failure => (
            <div className="catalog-row" key={failure.id}>
              <div className="catalog-row-main"><strong>{failure.code ?? "—"}</strong><small>{new Date(failure.at).toLocaleString(language === "fa" ? "fa-IR" : "en-US")}</small></div>
              <div className="model-test-trail">
                {failure.trail.slice(0, 6).map((step, index) => <small key={`${failure.id}-${index}`}>{step.model ?? "—"} · {step.code ?? step.status ?? "—"} · {step.latencyMs ?? 0}ms</small>)}
              </div>
            </div>
          ))}
          {failures.length === 0 && <div className="catalog-empty">{text("شکستی ثبت نشده است.", "No failure is recorded.", "Kayıtlı hata yok.")}</div>}
        </div>
      </div>
    </div>
  );
}
