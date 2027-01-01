import { useEffect, useRef, useState } from "react";
import { ChevronDown, Mic, Plus, Send, Square } from "lucide-react";
import { authenticatedFetch } from "@/lib/api";
import {
  canStart, canStop, clearDraft, groupSteps, isGroupOpen, readDraft, readMode, stepsFromRun, toggleOpen, writeDraft,
  type CodingMode, type Language, type ToolGroup, type ToolStep,
} from "@/lib/codingChat";
import { canClaimFixed, EMPTY_PREVIEW, previewMessage, previewReportFromMessage, type PreviewReport } from "@/lib/previewCheck";

type StoredStep = { key: string; title: string; detail: string; status: "done" | "failed" | "waiting"; at: string; command?: string };
type Run = {
  id: string;
  status: string;
  reason: string | null;
  detailFa?: string | null;
  summary?: string | null;
  model?: string | null;
  steps: StoredStep[];
  edits: Array<{ path: string; diff: Array<{ sign: "-" | "+" | " "; text: string }> }>;
  preview?: { id?: string; path?: string | null; entry?: string | null; at?: string } | null;
  pr_url: string | null;
};

const TEXT: Record<Language, Record<string, string>> = {
  fa: {
    modes: "حالت کار", solo: "فقط کاربر", pair: "کاربر با مدل", auto: "مدل خودکار",
    stop: "توقف", preview: "پیش‌نمایش زنده", openPreview: "باز کردن پیش‌نمایش", checkConsole: "بررسی خطای کنسول",
    placeholder: "پیام بنویس؛ با ارسال، مدل کار را شروع می‌کند…", send: "ارسال", attach: "پیوست", mic: "میکروفون",
    thinking: "در حال فکر کردن", thinkingHint: "دستورها و نتیجه‌ها زیر همین بخش می‌آیند.",
    request: "دستور", response: "خروجی", noSteps: "هنوز کاری شروع نشده است. پیام بنویس.",
    needRepo: "اول مخزن را انتخاب کن.", soloHint: "در حالت فقط کاربر، مدل کاری نمی‌کند.",
    console: "خطای کنسول", noConsole: "خطایی ثبت نشده", fixClaim: "ادعای درستی",
    agent: "عامل", seconds: "ثانیه", stopReached: "متوقف شد", failed: "خطا",
    done: "کار تمام شد", model: "مدل", previewLoading: "پیش‌نمایش در حال باز شدن است…",
    runningNow: "عامل کار می‌کند…", previewFrame: "پیش‌نمایش زندهٔ ورک‌اسپیس",
  },
  en: {
    modes: "Work mode", solo: "User only", pair: "User with model", auto: "Model on its own",
    stop: "Stop", preview: "Live preview", openPreview: "Open preview", checkConsole: "Check console errors",
    placeholder: "Write a message; sending starts the model…", send: "Send", attach: "Attach", mic: "Microphone",
    thinking: "Thinking", thinkingHint: "Commands and results appear under this part.",
    request: "Command", response: "Output", noSteps: "No work yet. Write a message.",
    needRepo: "Pick a repository first.", soloHint: "In user-only mode the model does nothing.",
    console: "Console errors", noConsole: "Nothing recorded", fixClaim: "Claim that it works",
    agent: "Agent", seconds: "s", stopReached: "Stopped", failed: "Error",
    done: "Work is done", model: "Model", previewLoading: "Opening the preview…",
    runningNow: "The agent is working…", previewFrame: "Live workspace preview",
  },
  tr: {
    modes: "Çalışma modu", solo: "Yalnızca kullanıcı", pair: "Kullanıcı ve model", auto: "Model kendi başına",
    stop: "Durdur", preview: "Canlı önizleme", openPreview: "Önizlemeyi aç", checkConsole: "Konsol hatalarını kontrol et",
    placeholder: "Bir mesaj yazın; gönderince model çalışmaya başlar…", send: "Gönder", attach: "Ekle", mic: "Mikrofon",
    thinking: "Düşünüyor", thinkingHint: "Komutlar ve sonuçlar bunun altında görünür.",
    request: "Komut", response: "Çıktı", noSteps: "Henüz çalışma yok. Bir mesaj yazın.", needRepo: "Önce bir depo seçin.",
    soloHint: "Yalnızca kullanıcı modunda model çalışmaz.",
    console: "Konsol hataları", noConsole: "Kayıt yok", fixClaim: "Çalıştığı iddiası",
    agent: "Ajan", seconds: "sn", stopReached: "Durduruldu", failed: "Hata",
    done: "Çalışma bitti", model: "Model", previewLoading: "Önizleme açılıyor…",
    runningNow: "Ajan çalışıyor…", previewFrame: "Canlı çalışma alanı önizlemesi",
  },
};

function safeSessionStorage(): Storage | null {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch { return null; }
}

/**
 * The coding chat: the same page, grouped steps, a separate folded "thinking" part, a fixed
 * composer at the bottom, and one stop button above the chat. The model starts only when the
 * member sends a message. The unsent message is stored per workspace, so switching sections
 * or a refresh never loses the half-written text.
 */
export default function CodingChat({ workspaceId, branch, language = "fa", onNotice, onRunFinished, initialRun, initialOpenKeys = [] }: {
  workspaceId: string;
  branch: string;
  language?: Language;
  onNotice?: (text: string, failed?: boolean) => void;
  /** Called when a run finishes, so the page can refresh the workspace files. */
  onRunFinished?: () => void;
  /** A saved run, read back after a refresh. */
  initialRun?: Run | null;
  /** Groups the member had open. */
  initialOpenKeys?: string[];
}) {
  const t = (key: string) => TEXT[language][key] ?? TEXT.fa[key] ?? key;
  const [mode, setMode] = useState<CodingMode>(() => (typeof localStorage === "undefined" ? "pair" : readMode(localStorage.getItem("sk-coding-mode"))));
  const [message, setMessage] = useState(() => readDraft(safeSessionStorage(), workspaceId));
  const [run, setRun] = useState<Run | null>(initialRun ?? null);
  const [openKeys, setOpenKeys] = useState<string[]>(initialOpenKeys);
  const [thinkingOpen, setThinkingOpen] = useState(true);
  const [preview, setPreview] = useState<PreviewReport>(EMPTY_PREVIEW);
  const [previewHtml, setPreviewHtml] = useState("");
  const [previewEntry, setPreviewEntry] = useState("");
  const [previewError, setPreviewError] = useState("");
  const [previewLoading, setPreviewLoading] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const runRef = useRef<Run | null>(run);
  runRef.current = run;
  const noticeRef = useRef(onNotice);
  noticeRef.current = onNotice;
  const finishedRef = useRef(onRunFinished);
  finishedRef.current = onRunFinished;
  const requestedPreviewId = useRef("");
  const lastWorkspace = useRef(workspaceId);

  const chooseMode = (next: CodingMode) => {
    setMode(next);
    localStorage.setItem("sk-coding-mode", next);
  };

  // A different workspace has its own saved draft, its own run and its own preview.
  useEffect(() => {
    if (lastWorkspace.current === workspaceId) return;
    lastWorkspace.current = workspaceId;
    setMessage(readDraft(safeSessionStorage(), workspaceId));
    setRun(null);
    setOpenKeys([]);
    setPreview(EMPTY_PREVIEW);
    setPreviewHtml("");
    setPreviewEntry("");
    setPreviewError("");
    requestedPreviewId.current = "";
  }, [workspaceId]);

  // The latest run of this workspace comes back after a refresh, with all its steps.
  const runMissing = run === null;
  useEffect(() => {
    if (!workspaceId || !runMissing) return;
    let alive = true;
    void (async () => {
      try {
        const list = await authenticatedFetch(`/api/coding/agent?workspaceId=${encodeURIComponent(workspaceId)}`);
        if (!list.ok || !alive || runRef.current) return;
        const payload = await list.json() as { runs?: Array<{ id: string }> };
        const latest = payload.runs?.[0];
        if (!latest) return;
        const detail = await authenticatedFetch(`/api/coding/agent/${latest.id}`);
        if (!detail.ok || !alive || runRef.current) return;
        const fresh = (await detail.json() as { run: Run }).run;
        if (alive) setRun(fresh);
      } catch { /* the chat still works without the saved run */ }
    })();
    return () => { alive = false; };
  }, [workspaceId, runMissing]);

  // Every keystroke updates the saved draft, so the text survives a section switch or refresh.
  useEffect(() => {
    if (workspaceId) writeDraft(safeSessionStorage(), workspaceId, message);
  }, [message, workspaceId]);

  const steps: ToolStep[] = run ? stepsFromRun(run.steps) : [];
  const thinking = steps.filter(step => step.kind === "think");
  const groups: ToolGroup[] = groupSteps(steps.filter(step => step.kind !== "think"), language);
  const running = run?.status === "running";

  const loadPreview = async (path?: string, reportId?: string, announce = false) => {
    if (!workspaceId) return;
    setPreviewLoading(true);
    setPreviewError("");
    setPreviewHtml("");
    setPreview(EMPTY_PREVIEW);
    try {
      const params = new URLSearchParams({ workspaceId });
      if (path) params.set("path", path);
      if (reportId) params.set("reportId", reportId);
      const response = await authenticatedFetch(`/api/coding/workspace/preview?${params.toString()}`);
      const payload = await response.json().catch(() => ({})) as { entry?: string; html?: string; detailFa?: string; error?: string };
      if (!response.ok || !payload.html) {
        const detail = payload.detailFa ?? "پیش‌نمایش ساخته نشد. یک فایل index.html در ورک‌اسپیس بساز.";
        setPreviewError(detail);
        if (announce || reportId) onNotice?.(detail, true);
        return;
      }
      requestedPreviewId.current = reportId ?? "";
      setPreviewEntry(payload.entry ?? "");
      setPreviewHtml(payload.html);
      if (announce) onNotice?.(`پیش‌نمایش ${payload.entry ?? ""} باز شد.`);
    } catch {
      setPreviewError("ارتباط با سرور برقرار نشد؛ پیش‌نمایش باز نشد.");
    } finally {
      setPreviewLoading(false);
    }
  };

  const stop = async () => {
    if (!run) return;
    await authenticatedFetch(`/api/coding/agent/${run.id}/stop`, { method: "POST" });
    setRun(current => (current ? { ...current, status: "cancelled" } : current));
    onNotice?.(t("stopReached"));
  };

  const send = async () => {
    if (running) return;
    if (!canStart(mode, message, workspaceId)) {
      onNotice?.(workspaceId ? t("soloHint") : t("needRepo"), true);
      return;
    }
    const text = message.trim();
    setMessage("");
    setThinkingOpen(true);
    setOpenKeys([]);
    requestedPreviewId.current = "";
    const response = await authenticatedFetch("/api/coding/agent", { method: "POST", body: JSON.stringify({ workspaceId, request: text, branch }) });
    if (!response.ok) {
      const payload = await response.json().catch(() => ({})) as { detail?: string; detailFa?: string; error?: string };
      // The request did not start: give the text back so it is not lost.
      setMessage(text);
      onNotice?.(payload.detailFa ?? payload.detail ?? payload.error ?? t("failed"), true);
      return;
    }
    clearDraft(safeSessionStorage(), workspaceId);
    const { run: created } = await response.json() as { run: { id: string } };
    setRun({ id: created.id, status: "running", reason: null, steps: [], edits: [], pr_url: null });
  };

  // Poll a running agent until it stops. The interval is not rebuilt on every poll result
  // or on a parent re-render; the callbacks are read through refs.
  const runId = run?.id ?? "";
  useEffect(() => {
    if (!runId || !running) return;
    const timer = window.setInterval(async () => {
      const response = await authenticatedFetch(`/api/coding/agent/${runId}`);
      if (!response.ok) return;
      const fresh = (await response.json() as { run: Run }).run;
      setRun(fresh);
      if (fresh.status !== "running") {
        window.clearInterval(timer);
        if (fresh.detailFa) noticeRef.current?.(fresh.detailFa, fresh.status !== "green" && fresh.status !== "cancelled");
        finishedRef.current?.();
      }
    }, 2000);
    return () => window.clearInterval(timer);
  }, [runId, running]);

  // The agent asked for a preview: open it here and send what it really saw back.
  const previewRequestId = run?.preview?.id ?? "";
  useEffect(() => {
    if (!previewRequestId || previewRequestId === requestedPreviewId.current) return;
    void loadPreview(runRef.current?.preview?.path ?? undefined, previewRequestId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewRequestId, workspaceId]);

  // The preview iframe reports its console errors, title and visible text with postMessage.
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const frame = iframeRef.current?.contentWindow;
      if (frame && event.source && event.source !== frame) return;
      const parsed = previewReportFromMessage(event.data, requestedPreviewId.current || undefined);
      if (!parsed) return;
      setPreview(parsed.report);
      const current = runRef.current;
      if (parsed.reportId && current?.id && current.status === "running") {
        void authenticatedFetch(`/api/coding/agent/${current.id}/preview-report`, {
          method: "POST",
          body: JSON.stringify({
            reportId: parsed.reportId,
            opened: parsed.report.opened,
            consoleErrors: parsed.report.consoleErrors,
            title: parsed.report.title ?? "",
            text: parsed.report.text ?? "",
          }),
        });
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  return (
    <div className="coding-chat">
      <div className="coding-chat-bar">
        <div className="coding-mode" role="tablist" aria-label={t("modes")}>
          {(["solo", "pair", "auto"] as CodingMode[]).map(item => (
            <button key={item} role="tab" aria-selected={mode === item} className={mode === item ? "is-active" : ""} onClick={() => chooseMode(item)}>
              {t(item)}
            </button>
          ))}
        </div>
        <button className="coding-stop" onClick={() => void stop()} disabled={!canStop(Boolean(running))} aria-label={t("stop")}>
          <Square size={14} /> {t("stop")}
        </button>
      </div>

      <div className="coding-chat-log" aria-live="polite">
        {steps.length === 0 && <p className="pane-hint">{running ? t("runningNow") : t("noSteps")}</p>}

        {thinking.length > 0 && (
          <section className={`coding-think${thinkingOpen ? " is-open" : ""}`}>
            <button className="coding-thinking-head" aria-expanded={thinkingOpen} onClick={() => setThinkingOpen(value => !value)}>
              <ChevronDown size={14} className="coding-chevron" />
              <span className="coding-spin-dots" aria-hidden="true"><i /><i /><i /></span>
              {t("thinking")}
            </button>
            {thinkingOpen && (
              <div className="coding-think-body">
                {thinking.map(step => (
                  <p key={step.id}>{step.title}{step.detail ? ` · ${step.detail}` : ""}</p>
                ))}
              </div>
            )}
          </section>
        )}

        {groups.map(group => {
          const open = isGroupOpen(group, openKeys);
          const work = group.steps.some(step => step.status === "running");
          return (
            <section key={group.key} className={`coding-group${open ? " is-open" : ""}${group.finished ? " is-done" : ""}`}>
              <button className="coding-group-head" aria-expanded={open} onClick={() => setOpenKeys(keys => toggleOpen(keys, group.key))}>
                <ChevronDown size={14} className="coding-chevron" />
                {work && <span className="coding-spin-dots" aria-hidden="true"><i /><i /><i /></span>}
                <span className="coding-group-title">{group.title}</span>
                {group.seconds > 0 && <time>{group.seconds}{t("seconds")}</time>}
              </button>
              {open && (
                <div className="coding-group-body">
                  {group.steps.map(step => (
                    <div key={step.id} className={`coding-step is-${step.status}`}>
                      <p className="coding-step-title">{step.title}<time>{new Date(step.at).toLocaleTimeString(language === "fa" ? "fa-IR" : "en-US")}</time></p>
                      <div className="coding-two">
                        <div><span>{t("request")}</span><pre dir="ltr">{step.command ?? step.title}</pre></div>
                        <div><span>{t("response")}</span><pre dir="ltr">{step.output ?? step.detail ?? "—"}</pre></div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          );
        })}

        {run && run.status !== "running" && (
          <p className={`coding-run-end is-${run.status}`}>
            {run.status === "green" ? (run.summary || t("done")) : (run.detailFa || (run.status === "cancelled" ? t("stopReached") : t("failed")))}
            {run.model ? ` · ${t("model")}: ${run.model}` : ""}
          </p>
        )}
      </div>

      <section className="coding-preview">
        <div className="coding-preview-head">
          <strong>{t("preview")}</strong>
          <button className="sk-glass-btn" onClick={() => void loadPreview(undefined, undefined, true)} disabled={!workspaceId}>{t("openPreview")}</button>
        </div>
        {previewError && <p className="is-warn" role="alert">{previewError}</p>}
        {previewHtml && (
          <iframe
            ref={iframeRef}
            className="coding-preview-frame"
            title={t("previewFrame")}
            sandbox="allow-scripts"
            srcDoc={previewHtml}
          />
        )}
        <p className={canClaimFixed(preview) ? "is-ok" : preview.opened && preview.consoleErrors.length === 0 ? "is-ok" : "is-warn"}>
          {previewLoading ? t("previewLoading") : previewHtml && !preview.opened ? t("previewLoading") : previewMessage(preview, language)}
        </p>
        {previewEntry && <p className="muted" dir="ltr">{previewEntry}</p>}
        <p className="muted">{t("console")}: {preview.consoleErrors.length ? preview.consoleErrors.join(" · ") : t("noConsole")}</p>
      </section>

      <div className="coding-composer">
        <button className="skc-icon" aria-label={t("attach")}><Plus size={17} /></button>
        <input
          value={message}
          placeholder={t("placeholder")}
          aria-label={t("placeholder")}
          onChange={event => setMessage(event.target.value)}
          onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(); } }}
        />
        <button className="skc-icon" aria-label={t("mic")}><Mic size={17} /></button>
        <button className="skc-send" aria-label={t("send")} disabled={!canStart(mode, message, workspaceId) || running} onClick={() => void send()}><Send size={16} /></button>
      </div>
    </div>
  );
}
