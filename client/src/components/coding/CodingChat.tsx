import { useEffect, useRef, useState } from "react";
import { ChevronDown, Mic, Plus, Send, Square } from "lucide-react";
import { authenticatedFetch } from "@/lib/api";
import {
  canStart, canStop, groupSteps, isGroupOpen, readMode, stepsFromRun, toggleOpen,
  type CodingMode, type Language, type ToolGroup, type ToolStep,
} from "@/lib/codingChat";
import { canClaimFixed, EMPTY_PREVIEW, previewMessage, type PreviewReport } from "@/lib/previewCheck";

type StoredStep = { key: string; title: string; detail: string; status: "done" | "failed" | "waiting"; at: string };
type Run = { id: string; status: string; reason: string | null; detailFa?: string | null; steps: StoredStep[]; edits: Array<{ path: string; diff: Array<{ sign: "-" | "+" | " "; text: string }> }>; pr_url: string | null };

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
  },
  tr: {
    modes: "Çalışma modu", solo: "Yalnızca kullanıcı", pair: "Kullanıcı ve model", auto: "Model kendi başına",
    stop: "Durdur", preview: "Canlı önizleme", openPreview: "Önizlemeyi aç", checkConsole: "Konsol hatalarını kontrol et",
    placeholder: "Bir mesaj yazın; gönderince model çalışmaya başlar…", send: "Gönder", attach: "Ekle", mic: "Mikrofon",
    thinking: "Düşünüyor", thinkingHint: "Komutlar ve sonuçlar bunun altında görünür.",
    request: "Komut", response: "Çıktı", noSteps: "Henüz çalışma yok. Bir mesaj yazın.",
    needRepo: "Önce bir depo seçin.", soloHint: "Yalnızca kullanıcı modunda model çalışmaz.",
    console: "Konsol hataları", noConsole: "Kayıt yok", fixClaim: "Çalıştığı iddiası",
    agent: "Ajan", seconds: "sn", stopReached: "Durduruldu", failed: "Hata",
  },
};

/**
 * The coding chat: the same page, grouped steps, a separate folded "thinking" part, a fixed
 * composer at the bottom, and one stop button above the chat. The model starts only when the
 * member sends a message.
 */
export default function CodingChat({ workspaceId, branch, language = "fa", onNotice, initialRun, initialOpenKeys = [] }: {
  workspaceId: string;
  branch: string;
  language?: Language;
  onNotice?: (text: string, failed?: boolean) => void;
  /** A saved run, read back after a refresh. */
  initialRun?: Run | null;
  /** Groups the member had open. */
  initialOpenKeys?: string[];
}) {
  const t = (key: string) => TEXT[language][key] ?? TEXT.fa[key] ?? key;
  const [mode, setMode] = useState<CodingMode>(() => (typeof localStorage === "undefined" ? "pair" : readMode(localStorage.getItem("sk-coding-mode"))));
  const [message, setMessage] = useState("");
  const [run, setRun] = useState<Run | null>(initialRun ?? null);
  const [openKeys, setOpenKeys] = useState<string[]>(initialOpenKeys);
  const [thinkingOpen, setThinkingOpen] = useState(true);
  const [preview, setPreview] = useState<PreviewReport>(EMPTY_PREVIEW);
  const poll = useRef<number | null>(null);

  const chooseMode = (next: CodingMode) => {
    setMode(next);
    localStorage.setItem("sk-coding-mode", next);
  };

  const steps: ToolStep[] = run ? stepsFromRun(run.steps) : [];
  const thinking = steps.filter(step => step.kind === "think");
  const groups: ToolGroup[] = groupSteps(steps.filter(step => step.kind !== "think"), language);
  const running = run?.status === "running";

  const stop = async () => {
    if (!run) return;
    if (poll.current) { window.clearInterval(poll.current); poll.current = null; }
    await authenticatedFetch(`/api/coding/agent/${run.id}/stop`, { method: "POST" });
    setRun(current => (current ? { ...current, status: "cancelled" } : current));
    onNotice?.(t("stopReached"));
  };

  const send = async () => {
    if (!canStart(mode, message, workspaceId)) {
      onNotice?.(workspaceId ? t("soloHint") : t("needRepo"), true);
      return;
    }
    const text = message.trim();
    setMessage("");
    setThinkingOpen(true);
    setOpenKeys([]);
    const response = await authenticatedFetch("/api/coding/agent", { method: "POST", body: JSON.stringify({ workspaceId, request: text, branch }) });
    if (!response.ok) {
      const payload = await response.json().catch(() => ({})) as { detail?: string; error?: string };
      onNotice?.(payload.detail ?? payload.error ?? t("failed"), true);
      return;
    }
    const { run: created } = await response.json() as { run: { id: string } };
    setRun({ id: created.id, status: "running", reason: null, steps: [], edits: [], pr_url: null });
  };

  useEffect(() => {
    if (!run || run.status !== "running") return;
    poll.current = window.setInterval(async () => {
      const response = await authenticatedFetch(`/api/coding/agent/${run.id}`);
      if (!response.ok) return;
      const fresh = (await response.json() as { run: Run }).run;
      setRun(fresh);
      if (fresh.status !== "running" && poll.current) {
        window.clearInterval(poll.current);
        poll.current = null;
        if (fresh.detailFa) onNotice?.(fresh.detailFa, fresh.status !== "green");
      }
    }, 3000);
    return () => { if (poll.current) window.clearInterval(poll.current); };
  }, [run]);

  const openPreview = () => {
    const url = typeof window === "undefined" ? null : `${window.location.origin}/#studio`;
    if (typeof window !== "undefined" && url) window.open(url, "_blank", "noopener");
    setPreview(current => ({ ...current, opened: true, url }));
    onNotice?.(previewMessage({ ...preview, opened: true }, language));
  };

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
        {steps.length === 0 && <p className="pane-hint">{t("noSteps")}</p>}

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
      </div>

      <section className="coding-preview">
        <div className="coding-preview-head">
          <strong>{t("preview")}</strong>
          <button className="sk-glass-btn" onClick={openPreview}>{t("openPreview")}</button>
        </div>
        <p className={canClaimFixed(preview) ? "is-ok" : "is-warn"}>{previewMessage(preview, language)}</p>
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
        <button className="skc-send" aria-label={t("send")} disabled={!canStart(mode, message, workspaceId)} onClick={() => void send()}><Send size={16} /></button>
      </div>
    </div>
  );
}
