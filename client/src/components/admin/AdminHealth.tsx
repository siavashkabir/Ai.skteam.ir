import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Copy, RefreshCw, ShieldCheck } from "lucide-react";
import { authenticatedFetch } from "@/lib/api";

type Status = "ok" | "warn" | "fail";
type Check = { name: string; status: Status; detail: string; code?: number | string };
type Group = { key: string; label: string; status: Status; checks: Check[] };
type SmokeResult = { name: string; ok: boolean; reason: string; persisted?: boolean; skipped?: boolean };
type SmokeRun = { id: string; started_at: string; finished_at: string | null; target: string; passed: number; failed: number; results: SmokeResult[] };
type Report = {
  percent: number;
  totals: { ok: number; warn: number; fail: number; routes: number };
  groups: Group[];
  durationMs: number;
  checkedAt: string;
};

const STATUS_TEXT: Record<Status, string> = { ok: "سالم", warn: "هشدار", fail: "خراب" };
type Tab = "issues" | "fail" | "all";

/** One page that tests the panel for the owner: routes, tables, reads, keys and numbers. */
export default function AdminHealth() {
  const [report, setReport] = useState<Report | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("issues");
  const [copied, setCopied] = useState(false);
  const [smoke, setSmoke] = useState<SmokeRun | null>(null);

  const run = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const response = await authenticatedFetch("/api/admin/health");
      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as { error?: string; detail?: string };
        setError(payload.detail ?? payload.error ?? `HTTP ${response.status}`);
        return;
      }
      setReport((await response.json()) as Report);
      const smokeResponse = await authenticatedFetch("/api/admin/smoke/latest");
      if (smokeResponse.ok) {
        const payload = (await smokeResponse.json()) as { runs: SmokeRun[] };
        setSmoke(payload.runs?.[0] ?? null);
      }
    } catch (cause) {
      setError(String((cause as Error).message ?? cause));
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => { void run(); }, [run]);

  const tone = report === null ? "warn" : report.percent >= 90 ? "ok" : report.percent >= 60 ? "warn" : "fail";

  const counts = useMemo(() => {
    const all = (report?.groups ?? []).flatMap(group => group.checks);
    return {
      all: all.length,
      issues: all.filter(check => check.status !== "ok").length,
      fail: all.filter(check => check.status === "fail").length,
    };
  }, [report]);

  // One filter for the whole page: a broken item is never hidden between 180 healthy rows.
  const groups = useMemo(() => {
    if (!report) return [];
    const keep = (check: Check) => (tab === "all" ? true : tab === "fail" ? check.status === "fail" : check.status !== "ok");
    return report.groups
      .map(group => ({ ...group, checks: group.checks.filter(keep) }))
      .filter(group => group.checks.length > 0);
  }, [report, tab]);

  const copyReport = useCallback(async () => {
    if (!report) return;
    const lines = [
      `SK Team · سلامت پنل · ${report.percent}%`,
      `سالم ${report.totals.ok} · هشدار ${report.totals.warn} · خراب ${report.totals.fail} · مسیر ${report.totals.routes}`,
      `آخرین تست: ${new Date(report.checkedAt).toLocaleString("fa-IR")}`,
      "",
      ...report.groups.flatMap(group => [
        `## ${group.label}`,
        ...group.checks.map(check => `- [${STATUS_TEXT[check.status]}] ${check.name}${check.code !== undefined ? ` (${String(check.code)})` : ""}: ${check.detail}`),
        "",
      ]),
    ];
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("کپی گزارش در این مرورگر ممکن نشد.");
    }
  }, [report]);

  return (
    <div className="admin-grid single-wide health-view">
      <div className="admin-panel health-head">
        <div className="card-title-row">
          <div><span className="eyebrow">SK Team</span><h2>سلامت پنل</h2></div>
          <ShieldCheck size={19} />
        </div>
        <p className="panel-lead">همهٔ مسیرها، جدول‌ها، خواندن داده، کلیدها و اعداد یک‌جا تست می‌شوند. هیچ دادهٔ واقعی تغییر نمی‌کند.</p>
        <div className={`health-score is-${tone}`}>
          <strong>{report === null ? "…" : `${report.percent}%`}</strong>
          <div>
            <span>سلامت کلی</span>
            <small>
              {report === null
                ? "در حال تست…"
                : `${report.totals.ok} سالم · ${report.totals.warn} هشدار · ${report.totals.fail} خراب · ${report.totals.routes} مسیر · ${(report.durationMs / 1000).toFixed(1)} ثانیه`}
            </small>
          </div>
          <button className="sk-primary" onClick={() => void run()} disabled={busy}>
            <RefreshCw size={15} className={busy ? "spin" : ""} />{busy ? "در حال تست…" : "تست دوباره"}
          </button>
          <button className="sk-ghost" onClick={() => void copyReport()} disabled={!report}>
            {copied ? <Check size={15} /> : <Copy size={15} />}{copied ? "کپی شد" : "کپی گزارش"}
          </button>
        </div>
        {error && <div className="provider-wizard-alert" role="alert" dir="auto">تست انجام نشد: {error}</div>}
        {report && <p className="health-stamp">آخرین تست: {new Date(report.checkedAt).toLocaleString("fa-IR")}</p>}
      </div>

      <div className="admin-panel health-tabs-panel">
        <div className="health-tabs" role="tablist" aria-label="فیلتر نتیجهٔ سلامت">
          <button role="tab" aria-selected={tab === "all"} className={tab === "all" ? "is-active" : ""} onClick={() => setTab("all")}>
            همه <span>{counts.all}</span>
          </button>
          <button role="tab" aria-selected={tab === "issues"} className={tab === "issues" ? "is-active" : ""} onClick={() => setTab("issues")}>
            هشدار و خراب <span className="is-warn">{counts.issues}</span>
          </button>
          <button role="tab" aria-selected={tab === "fail"} className={tab === "fail" ? "is-active" : ""} onClick={() => setTab("fail")}>
            خراب <span className="is-fail">{counts.fail}</span>
          </button>
        </div>
        <p className="health-stamp">
          {report === null
            ? "در حال خواندن نتیجه…"
            : counts.issues === 0
              ? "هیچ هشدار یا خرابی‌ای نیست."
              : `${counts.issues} مورد نیاز به بررسی دارد.`}
        </p>
      </div>

      <div className="admin-panel smoke-panel">
        <div className="card-title-row">
          <div>
            <span className="eyebrow">اسموک تست دکمه‌ها</span>
            <h2>دکمه — نتیجه — دلیل</h2>
          </div>
          {smoke && (
            <span className="smoke-summary">
              <strong className="is-ok">{smoke.passed} سبز</strong>
              <strong className={smoke.failed > 0 ? "is-fail" : "is-ok"}>{smoke.failed} قرمز</strong>
              <small>{new Date(smoke.finished_at ?? smoke.started_at).toLocaleString("fa-IR")}</small>
            </span>
          )}
        </div>
        <p className="panel-lead">
          این جدول از آخرین اجرای اسموک تست پس از دیپلوی می‌آید: هر دکمه زده شده و مقدارش بعد از خواندن دوباره سنجیده شده است.
          برای اجرای دوباره: <code dir="ltr">node scripts/smoke.mjs</code>
        </p>
        {!smoke && <div className="sk-empty">هنوز نتیجه‌ای ثبت نشده است.</div>}
        {smoke && (
          <div className="smoke-table" role="table" aria-label="نتیجهٔ اسموک تست">
            <div className="smoke-row smoke-head" role="row">
              <span role="columnheader">دکمه / قابلیت</span>
              <span role="columnheader">نتیجه</span>
              <span role="columnheader">دلیل</span>
              <span role="columnheader">ماندن داده</span>
            </div>
            {smoke.results.map((row, index) => (
              <div className={`smoke-row ${row.skipped ? "is-skip" : row.ok ? "is-ok" : "is-fail"}`} role="row" key={`${row.name}-${index}`}>
                <span role="cell" dir="auto">{row.name}</span>
                <span role="cell" className="smoke-mark">{row.skipped ? "—" : row.ok ? "سبز" : "قرمز"}</span>
                <span role="cell" dir="auto">{row.reason}</span>
                <span role="cell">{row.skipped ? "—" : row.persisted ? "بله" : "—"}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {report && groups.length === 0 && (
        <div className="admin-panel"><div className="sk-empty">{tab === "all" ? "موردی برای نمایش نیست." : "در این فیلتر موردی نیست."}</div></div>
      )}

      {groups.map(group => (
        <div className="admin-panel health-group" key={group.key}>
          <div className="card-title-row">
            <div><span className="eyebrow">{group.checks.length} مورد</span><h2>{group.label}</h2></div>
            <span className={`status-pill status-${group.status === "ok" ? "ready" : "disabled"}`}>{STATUS_TEXT[group.status]}</span>
          </div>
          <div className="health-list">
            {group.checks.map((check, index) => (
              <div className={`health-item is-${check.status}`} key={`${check.name}-${index}`}>
                <span className="health-dot" aria-hidden="true" />
                <div>
                  <strong dir="auto">{check.name}</strong>
                  <small dir="auto">{check.detail}</small>
                  {check.code !== undefined && <em>{String(check.code)}</em>}
                </div>
                <span className={`status-pill status-${check.status === "ok" ? "ready" : "disabled"}`}>{STATUS_TEXT[check.status]}</span>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
