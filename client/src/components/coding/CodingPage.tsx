import { useEffect, useRef, useState } from "react";
import { Bot, Check, ChevronDown, Download, File, Folder, GitBranch, Keyboard, Play, Save, Square, Terminal, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { authenticatedFetch } from "@/lib/api";

type Workspace = { id: string; name: string };
type TreeEntry = { path: string; type: "blob" | "tree" };
type Repo = { fullName: string; private: boolean; defaultBranch: string };
type GithubStatus = { connected: boolean; login: string | null; tokenEnd: string | null; repo: string | null; method: string | null; oauthAvailable: boolean };
type Run = { id: string; status: string; conclusion: string | null; lines: string[]; command: string; startedAt: string | null; durationMs: number | null; changedFiles: Array<{ path: string; status: string }> };
type Step = { key: string; title: string; detail: string; status: "done" | "failed" | "waiting"; at: string };
type DiffLine = { sign: "-" | "+" | " "; text: string };
type AgentRun = { id: string; status: string; reason: string | null; steps: Step[]; edits: Array<{ path: string; diff: DiffLine[] }>; pr_url: string | null };
type Language = "fa" | "en" | "tr";
type PaneKey = "files" | "editor" | "output" | "agent";
type Layout = Record<PaneKey, boolean>;

const agentKey = (workspaceId: string) => `sk-agent-run:${workspaceId}`;
const LAYOUT_KEY = "sk-coding-layout";
const TAB_KEY = "sk-coding-tab";
const DEFAULT_LAYOUT: Layout = { files: true, editor: true, output: true, agent: true };

/** The pane choice belongs to the member and survives a refresh. */
export function readLayout(raw: string | null): Layout {
  if (!raw) return DEFAULT_LAYOUT;
  try {
    const parsed = JSON.parse(raw) as Partial<Layout>;
    return {
      files: parsed.files !== false,
      editor: parsed.editor !== false,
      output: parsed.output !== false,
      agent: parsed.agent !== false,
    };
  } catch { return DEFAULT_LAYOUT; }
}

const strings: Record<Language, Record<string, string>> = {
  fa: {
    title: "کدنویسی", lead: "اتصال گیت‌هاب، مخزن و فایل‌ها، ترمینال و عامل — همه روی مخزن خودت.",
    workspace: "فضای کاری", noWorkspace: "هنوز فضای کاری ساخته نشده", connect: "اتصال گیت‌هاب", repo: "مخزن و فایل‌ها",
    terminal: "گزارش و ترمینال", agent: "عامل", shortcuts: "میان‌برها", close: "بستن", collapse: "بستن این ناحیه", expand: "باز کردن این ناحیه",
    branch: "شاخهٔ کاری", readTree: "خواندن درخت", run: "اجرا", stop: "توقف", save: "ذخیره", deleteFile: "حذف فایل",
    startAgent: "شروع عامل", jump: "پرش به آخرین خط", noRun: "هنوز اجرایی نیست.", noFile: "فایلی انتخاب نشده",
    needConnection: "برای این کار اول گیت‌هاب را وصل کن و یک مخزن انتخاب کن.", needRepo: "اول یک مخزن انتخاب کن.",
    tabs: "ناحیه‌ها", files: "فایل‌ها", editor: "ادیتور", output: "خروجی", agentTab: "عامل",
  },
  en: {
    title: "Coding", lead: "GitHub, the repository and files, the terminal and the agent — all on your own repo.",
    workspace: "Workspace", noWorkspace: "No workspace yet", connect: "GitHub connection", repo: "Repository and files",
    terminal: "Report and terminal", agent: "Agent", shortcuts: "Shortcuts", close: "Close", collapse: "Close this pane", expand: "Open this pane",
    branch: "Working branch", readTree: "Read the tree", run: "Run", stop: "Stop", save: "Save", deleteFile: "Delete file",
    startAgent: "Start the agent", jump: "Jump to the last line", noRun: "No run yet.", noFile: "No file selected",
    needConnection: "Connect GitHub and pick a repository first.", needRepo: "Pick a repository first.",
    tabs: "Panes", files: "Files", editor: "Editor", output: "Output", agentTab: "Agent",
  },
  tr: {
    title: "Kodlama", lead: "GitHub, depo ve dosyalar, terminal ve ajan — hepsi kendi deponuzda.",
    workspace: "Çalışma alanı", noWorkspace: "Henüz çalışma alanı yok", connect: "GitHub bağlantısı", repo: "Depo ve dosyalar",
    terminal: "Rapor ve terminal", agent: "Ajan", shortcuts: "Kısayollar", close: "Kapat", collapse: "Bu bölmeyi kapat", expand: "Bu bölmeyi aç",
    branch: "Çalışma dalı", readTree: "Ağacı oku", run: "Çalıştır", stop: "Durdur", save: "Kaydet", deleteFile: "Dosyayı sil",
    startAgent: "Ajanı başlat", jump: "Son satıra git", noRun: "Henüz çalışma yok.", noFile: "Dosya seçilmedi",
    needConnection: "Önce GitHub'ı bağlayın ve bir depo seçin.", needRepo: "Önce bir depo seçin.",
    tabs: "Bölmeler", files: "Dosyalar", editor: "Düzenleyici", output: "Çıktı", agentTab: "Ajan",
  },
};

/**
 * A Codespaces-style coding page: file sidebar, editor and a fixed output panel at the bottom.
 * Every pane opens and closes, the choice is stored, and the page itself never scrolls on a phone.
 */
export default function CodingPage({ language = "fa" }: { language?: Language }) {
  const t = (key: string) => strings[language][key] ?? strings.fa[key] ?? key;
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [workspaceId, setWorkspaceId] = useState("");
  const [github, setGithub] = useState<GithubStatus | null>(null);
  const [token, setToken] = useState("");
  const [repos, setRepos] = useState<Repo[]>([]);
  const [branch, setBranch] = useState("skteam/work");
  const [tree, setTree] = useState<TreeEntry[]>([]);
  const [path, setPath] = useState("");
  const [content, setContent] = useState("");
  const [command, setCommand] = useState("npm test");
  const [run, setRun] = useState<Run | null>(null);
  const [agent, setAgent] = useState<AgentRun | null>(null);
  const [request, setRequest] = useState("");
  const [approval, setApproval] = useState<{ id: string; path: string; branch: string; reason: string } | null>(null);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [layout, setLayout] = useState<Layout>(() => (typeof localStorage === "undefined" ? DEFAULT_LAYOUT : readLayout(localStorage.getItem(LAYOUT_KEY))));
  const [tab, setTab] = useState<PaneKey>(() => {
    if (typeof localStorage === "undefined") return "editor";
    const saved = localStorage.getItem(TAB_KEY);
    return saved === "files" || saved === "editor" || saved === "output" || saved === "agent" ? saved : "editor";
  });
  const [helpOpen, setHelpOpen] = useState(false);
  const [connectOpen, setConnectOpen] = useState(false);
  const poll = useRef<number | null>(null);
  const agentPoll = useRef<number | null>(null);
  const outputRef = useRef<HTMLPreElement | null>(null);
  const stickToBottom = useRef(true);

  const connected = Boolean(github?.connected);
  const repoChosen = Boolean(github?.repo);
  const canRun = connected && repoChosen;
  const runActive = Boolean(run && !["completed", "cancelled"].includes(run.status));

  const togglePane = (pane: PaneKey) => {
    setLayout(current => {
      const next = { ...current, [pane]: !current[pane] };
      localStorage.setItem(LAYOUT_KEY, JSON.stringify(next));
      return next;
    });
  };

  const chooseTab = (next: PaneKey) => {
    setTab(next);
    localStorage.setItem(TAB_KEY, next);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key === "/") {
        event.preventDefault();
        setHelpOpen(value => !value);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const response = await authenticatedFetch("/api/workspaces");
        if (!response.ok) throw new Error("workspaces");
        const payload = await response.json() as { workspaces?: Workspace[] };
        const list = payload.workspaces ?? [];
        setWorkspaces(list);
        setWorkspaceId(list[0]?.id ?? "");
      } catch { setError("فهرست فضاهای کاری نیامد."); }
    })();
  }, []);

  const loadGithub = async (id: string) => {
    if (!id) return;
    const response = await authenticatedFetch(`/api/v1/integrations/github/status?workspaceId=${encodeURIComponent(id)}`);
    if (response.ok) setGithub(await response.json() as GithubStatus);
    else setError("وضعیت گیت‌هاب خوانده نشد.");
  };

  useEffect(() => {
    if (!workspaceId) return;
    setTree([]); setPath(""); setContent(""); setRun(null); setApproval(null);
    void loadGithub(workspaceId);
    const saved = localStorage.getItem(agentKey(workspaceId));
    if (saved) void restoreAgent(saved);
  }, [workspaceId]);

  const restoreAgent = async (id: string) => {
    const response = await authenticatedFetch(`/api/coding/agent/${id}`);
    if (!response.ok) { localStorage.removeItem(agentKey(workspaceId)); return; }
    const payload = (await response.json() as { run: AgentRun }).run;
    setAgent(payload);
    if (payload.status === "running") setMessage("اجرای قبلی هنوز در جریان است…");
  };

  const connect = async () => {
    setBusy("connect"); setError("");
    try {
      const response = await authenticatedFetch("/api/v1/integrations/github/token", { method: "POST", body: JSON.stringify({ workspaceId, token }) });
      const payload = await response.json().catch(() => ({})) as { login?: string; detail?: string };
      if (!response.ok) { setError(payload.detail ?? "توکن پذیرفته نشد."); return; }
      setToken("");
      await loadGithub(workspaceId);
      setMessage(`به GitHub وصل شد: ${payload.login ?? ""}`);
    } finally { setBusy(""); }
  };

  const disconnect = async () => {
    await authenticatedFetch(`/api/v1/integrations/github?workspaceId=${encodeURIComponent(workspaceId)}`, { method: "DELETE" });
    setTree([]); setRepos([]); setPath(""); setContent("");
    await loadGithub(workspaceId);
    setMessage("اتصال قطع شد.");
  };

  const loadRepos = async () => {
    setBusy("repos");
    try {
      const response = await authenticatedFetch(`/api/v1/integrations/github/repos?workspaceId=${encodeURIComponent(workspaceId)}`);
      if (!response.ok) { setError("فهرست مخزن‌ها نیامد."); return; }
      setRepos((await response.json() as { repos: Repo[] }).repos);
    } finally { setBusy(""); }
  };

  const chooseRepo = async (fullName: string) => {
    await authenticatedFetch("/api/v1/integrations/github/repo", { method: "POST", body: JSON.stringify({ workspaceId, fullName }) });
    await loadGithub(workspaceId);
    await loadTree("main");
    setMessage(`مخزن ${fullName} انتخاب شد.`);
  };

  const loadTree = async (ref: string) => {
    const response = await authenticatedFetch(`/api/v1/integrations/github/tree?workspaceId=${encodeURIComponent(workspaceId)}&ref=${encodeURIComponent(ref)}`);
    if (response.ok) setTree((await response.json() as { entries: TreeEntry[] }).entries);
    else setError("درخت پروژه نیامد. شاخه یا اتصال را بررسی کن.");
  };

  const openFile = async (filePath: string) => {
    setPath(filePath);
    chooseTab("editor");
    const response = await authenticatedFetch(`/api/v1/integrations/github/file?workspaceId=${encodeURIComponent(workspaceId)}&path=${encodeURIComponent(filePath)}&ref=${encodeURIComponent(branch)}`);
    if (response.ok) { setContent((await response.json() as { text: string }).text); setMessage(`${filePath} باز شد.`); }
    else setError("فایل باز نشد.");
  };

  const save = async () => {
    const response = await authenticatedFetch("/api/coding/save", { method: "POST", body: JSON.stringify({ workspaceId, branch, path, content, message: `ویرایش ${path}` }) });
    if (response.status === 428) { await askDeleteApproval(); return; }
    const payload = await response.json().catch(() => ({})) as { saved?: boolean; detail?: string };
    if (!response.ok) { setError(payload.detail ?? "ذخیره نشد."); return; }
    setMessage(payload.saved ? "ذخیره شد و خواندن دوباره همان محتوا را داد." : "ذخیره شد ولی خواندن دوباره فرق داشت.");
  };

  /** The delete button makes its own card, then the delete only runs after approval. */
  const askDeleteApproval = async () => {
    const response = await authenticatedFetch("/api/coding/approvals", {
      method: "POST",
      body: JSON.stringify({ workspaceId, action: "delete-file", path, branch }),
    });
    const payload = await response.json().catch(() => ({})) as { approval?: { id: string; reason: string } };
    if (!response.ok || !payload.approval) { setError("کارت تأیید ساخته نشد."); return; }
    setApproval({ id: payload.approval.id, path, branch, reason: payload.approval.reason });
  };

  const decide = async (decision: "approve" | "reject") => {
    if (!approval) return;
    await authenticatedFetch(`/api/coding/approvals/${approval.id}/decision`, { method: "POST", body: JSON.stringify({ decision }) });
    if (decision === "approve") {
      const response = await authenticatedFetch("/api/coding/file", { method: "DELETE", body: JSON.stringify({ workspaceId, path: approval.path, branch: approval.branch, approvalId: approval.id }) });
      setMessage(response.ok ? `${approval.path} حذف شد.` : "حذف انجام نشد.");
      if (response.ok) { setContent(""); setPath(""); await loadTree(branch); }
    } else setMessage("حذف لغو شد.");
    setApproval(null);
  };

  const startRun = async () => {
    const response = await authenticatedFetch("/api/coding/run", { method: "POST", body: JSON.stringify({ workspaceId, command, branch }) });
    if (!response.ok) { setError("اجرا راه نیفتاد. ورک‌فلوی skteam-run را بررسی کن."); return; }
    const { run: created } = await response.json() as { run: Run };
    setRun(created);
    chooseTab("output");
    setMessage("اجرا شروع شد؛ خروجی هر ۲ ثانیه تازه می‌شود.");
  };

  const stopRun = async () => {
    if (!run) return;
    await authenticatedFetch(`/api/coding/run/${run.id}/stop`, { method: "POST" });
    const again = await authenticatedFetch(`/api/coding/run/${run.id}`);
    if (again.ok) setRun((await again.json() as { run: Run }).run);
  };

  const download = async () => {
    if (!run) return;
    const response = await authenticatedFetch(`/api/coding/run/${run.id}/files.zip`);
    if (!response.ok) { setError("فایلی برای دانلود نبود."); return; }
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement("a");
    link.href = url; link.download = `skteam-${run.id.slice(0, 8)}.zip`; link.click();
    URL.revokeObjectURL(url);
  };

  const startAgent = async () => {
    const response = await authenticatedFetch("/api/coding/agent", { method: "POST", body: JSON.stringify({ workspaceId, request, branch }) });
    if (!response.ok) {
      const payload = await response.json().catch(() => ({})) as { detail?: string; error?: string };
      setError(payload.detail ?? payload.error ?? "عامل شروع نشد.");
      return;
    }
    const { run: created } = await response.json() as { run: { id: string } };
    localStorage.setItem(agentKey(workspaceId), created.id);
    setAgent({ id: created.id, status: "running", reason: null, steps: [], edits: [], pr_url: null });
    chooseTab("agent");
    setMessage("عامل کار می‌کند…");
  };

  useEffect(() => {
    if (!run || ["completed", "cancelled"].includes(run.status)) return;
    poll.current = window.setInterval(async () => {
      const response = await authenticatedFetch(`/api/coding/run/${run.id}`);
      if (!response.ok) return;
      const fresh = (await response.json() as { run: Run }).run;
      setRun(fresh);
      if (["completed", "cancelled"].includes(fresh.status) && poll.current) { window.clearInterval(poll.current); poll.current = null; }
    }, 2000);
    return () => { if (poll.current) window.clearInterval(poll.current); };
  }, [run]);

  useEffect(() => {
    if (!agent || agent.status !== "running") return;
    agentPoll.current = window.setInterval(async () => {
      const response = await authenticatedFetch(`/api/coding/agent/${agent.id}`);
      if (!response.ok) return;
      const fresh = (await response.json() as { run: AgentRun }).run;
      setAgent(fresh);
      if (fresh.status !== "running" && agentPoll.current) { window.clearInterval(agentPoll.current); agentPoll.current = null; }
    }, 3000);
    return () => { if (agentPoll.current) window.clearInterval(agentPoll.current); };
  }, [agent]);

  // The report panel follows new lines, but only while the member is already at the bottom.
  const lines = run?.lines ?? [];
  useEffect(() => {
    const node = outputRef.current;
    if (!node || !stickToBottom.current) return;
    node.scrollTop = node.scrollHeight;
  }, [lines.length]);

  const jumpToEnd = () => {
    const node = outputRef.current;
    if (!node) return;
    stickToBottom.current = true;
    node.scrollTop = node.scrollHeight;
  };

  const columns = `${layout.files ? "250px" : "0px"} minmax(0, 1fr) ${layout.agent ? "290px" : "0px"}`;
  const rows = layout.output ? "minmax(0, 1fr) 230px" : "minmax(0, 1fr)";

  return (
    <div className="coding-page sk-coding">
      <header className="coding-head">
        <div>
          <h1>{t("title")}</h1>
          <p>{t("lead")}</p>
        </div>
        <div className="coding-head-actions">
          <label className="field-label">{t("workspace")}
            <select value={workspaceId} onChange={event => setWorkspaceId(event.target.value)}>
              {workspaces.length === 0 && <option value="">{t("noWorkspace")}</option>}
              {workspaces.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          <button className="sk-glass-btn coding-help-btn" onClick={() => setHelpOpen(true)} aria-label={t("shortcuts")}>
            <Keyboard size={16} /> {t("shortcuts")} <kbd>Ctrl+/</kbd>
          </button>
          <button className="sk-glass-btn coding-connect-btn" aria-expanded={connectOpen} onClick={() => setConnectOpen(value => !value)}>
            <GitBranch size={16} /> {t("connect")}
          </button>
        </div>
      </header>

      {(message || error) && (
        <div className={`coding-notice${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>
          <span dir="auto">{error || message}</span>
          <button aria-label={t("close")} onClick={() => { setError(""); setMessage(""); }}><X size={14} /></button>
        </div>
      )}

      <nav className="coding-tabs" aria-label={t("tabs")}>
        {(["files", "editor", "output", "agent"] as PaneKey[]).map(pane => (
          <button key={pane} className={tab === pane ? "is-active" : ""} onClick={() => chooseTab(pane)}>
            {pane === "files" ? t("files") : pane === "editor" ? t("editor") : pane === "output" ? t("output") : t("agentTab")}
          </button>
        ))}
      </nav>

      <div className="sk-coding-shell" data-tab={tab} style={{ ["--sk-cols" as string]: columns, ["--sk-rows" as string]: rows }}>
        <aside className="sk-pane sk-pane-files" data-pane="files" hidden={!layout.files}>
          <div className="sk-pane-head">
            <h2><File size={15} /> {t("repo")}</h2>
            <button className="sk-pane-toggle" aria-label={t("collapse")} onClick={() => togglePane("files")}><ChevronDown size={15} /></button>
          </div>
          <div className="sk-pane-body">
            <div className="coding-row">
              <label className="field-label">{t("branch")}<input value={branch} onChange={event => setBranch(event.target.value)} /></label>
              <Button variant="outline" size="sm" disabled={!connected} title={connected ? undefined : t("needConnection")} onClick={() => void loadTree(branch)}>{t("readTree")}</Button>
            </div>
            {!connected && <p className="pane-hint">{t("needConnection")}</p>}
            {repos.length > 0 && (
              <div className="repo-list">
                {repos.map(repo => (
                  <button key={repo.fullName} className={github?.repo === repo.fullName ? "selected" : ""} onClick={() => void chooseRepo(repo.fullName)}>
                    <strong>{repo.fullName}</strong><span>{repo.private ? "خصوصی" : "عمومی"}</span>
                  </button>
                ))}
              </div>
            )}
            <div className="coding-tree">
              {tree.filter(entry => entry.type === "blob").slice(0, 300).map(entry => (
                <button key={entry.path} className={path === entry.path ? "selected" : ""} onClick={() => void openFile(entry.path)}><File size={13} /> {entry.path}</button>
              ))}
              {tree.filter(entry => entry.type === "tree").slice(0, 40).map(entry => (
                <span key={entry.path} className="tree-folder"><Folder size={13} /> {entry.path}</span>
              ))}
            </div>
          </div>
        </aside>

        <section className="sk-pane sk-pane-editor" data-pane="editor" hidden={!layout.editor}>
          <div className="sk-pane-head">
            <h2><Terminal size={15} /> {t("editor")} · <code>{path || t("noFile")}</code></h2>
            <button className="sk-pane-toggle" aria-label={t("collapse")} onClick={() => togglePane("editor")}><ChevronDown size={15} /></button>
          </div>
          <div className="sk-pane-body">
            <textarea value={content} dir="ltr" spellCheck={false} onChange={event => setContent(event.target.value)} placeholder={t("noFile")} />
            <div className="row-actions">
              <Button size="sm" disabled={!path} onClick={() => void save()}><Save size={14} /> {t("save")}</Button>
              <Button variant="outline" size="sm" disabled={!path} onClick={() => void askDeleteApproval()}><Trash2 size={14} /> {t("deleteFile")}</Button>
            </div>
          </div>
        </section>

        <section className="sk-pane sk-pane-agent" data-pane="agent" hidden={!layout.agent}>
          <div className="sk-pane-head">
            <h2><Bot size={15} /> {t("agent")}</h2>
            <button className="sk-pane-toggle" aria-label={t("collapse")} onClick={() => togglePane("agent")}><ChevronDown size={15} /></button>
          </div>
          <div className="sk-pane-body">
            <div className="coding-row">
              <input className="terminal-input" value={request} placeholder="مثلاً: تست ورودی خالی را اضافه کن" onChange={event => setRequest(event.target.value)} />
              <Button size="sm" disabled={!request.trim() || !workspaceId || agent?.status === "running"} onClick={() => void startAgent()}><Play size={14} /> {t("startAgent")}</Button>
            </div>
            {agent && (
              <>
                <ol className="agent-steps">
                  {agent.steps.map((step, index) => (
                    <li key={`${step.key}-${index}`} className={step.status}>
                      <span className="agent-step-title">{step.title}</span>
                      <span className="agent-step-detail">{step.detail}</span>
                      <time>{new Date(step.at).toLocaleTimeString("fa-IR")}</time>
                    </li>
                  ))}
                  {agent.status === "running" && <li className="waiting"><span className="agent-step-title">در حال کار…</span></li>}
                </ol>
                {agent.edits.length > 0 && (
                  <div className="agent-diffs">
                    {agent.edits.map(edit => (
                      <div key={edit.path} className="agent-diff">
                        <strong>{edit.path}</strong>
                        <pre dir="ltr">{edit.diff.map((line, index) => (
                          <span key={index} className={line.sign === "+" ? "diff-add" : line.sign === "-" ? "diff-del" : "diff-same"}>{line.sign}{line.text}{"\n"}</span>
                        ))}</pre>
                      </div>
                    ))}
                  </div>
                )}
                {agent.pr_url && <p className="muted">PR: <a href={agent.pr_url} target="_blank" rel="noreferrer">{agent.pr_url}</a></p>}
                {agent.status !== "running" && <p className="muted">پایان: {agent.status}{agent.reason ? ` · ${agent.reason}` : ""}</p>}
              </>
            )}
          </div>
        </section>

        <section className="sk-pane sk-pane-output" data-pane="output" hidden={!layout.output}>
          <div className="sk-pane-head">
            <h2><Terminal size={15} /> {t("terminal")}</h2>
            <div className="sk-pane-tools">
              <button className="sk-glass-btn" onClick={jumpToEnd}><ChevronDown size={14} /> {t("jump")}</button>
              <button className="sk-pane-toggle" aria-label={t("collapse")} onClick={() => togglePane("output")}><ChevronDown size={15} /></button>
            </div>
          </div>
          <div className="sk-pane-body">
            <div className="coding-row">
              <input className="terminal-input" value={command} dir="ltr" onChange={event => setCommand(event.target.value)} />
              <Button size="sm" disabled={!canRun} title={canRun ? undefined : t("needConnection")} onClick={() => void startRun()}><Play size={14} /> {t("run")}</Button>
              <Button variant="outline" size="sm" disabled={!runActive} onClick={() => void stopRun()}><Square size={14} /> {t("stop")}</Button>
              <Button variant="ghost" size="sm" disabled={!run} onClick={() => void download()}><Download size={14} /> zip</Button>
            </div>
            {!canRun && <p className="pane-hint">{t("needConnection")}</p>}
            {run && (
              <p className="muted">
                وضعیت: {run.status}{run.conclusion ? ` · کد پایان: ${run.conclusion}` : ""}
                {run.startedAt ? ` · شروع: ${new Date(run.startedAt).toLocaleTimeString("fa-IR")}` : ""}
                {run.durationMs ? ` · مدت: ${Math.round(run.durationMs / 1000)} ثانیه` : ""}
              </p>
            )}
            <pre
              className="terminal-output"
              dir="ltr"
              ref={outputRef}
              onScroll={event => {
                const node = event.currentTarget;
                stickToBottom.current = node.scrollHeight - node.scrollTop - node.clientHeight < 24;
              }}
            >{run ? lines.join("\n") || "—" : t("noRun")}</pre>
            {run && run.changedFiles.length > 0 && (
              <ul className="tree-list changed-files">{run.changedFiles.map(file => <li key={file.path}>{file.path} · {file.status}</li>)}</ul>
            )}
          </div>
        </section>
      </div>

      <section className={`glass-card coding-connect-card${connectOpen ? " is-open" : ""}`} aria-label={t("connect")}>
        <h2><GitBranch size={16} /> {t("connect")}</h2>
        {github?.connected ? (
          <>
            <p className="status-pill ok"><Check size={14} /> متصل به {github.login}</p>
            <p className="muted">توکن: ••••{github.tokenEnd} · راه: {github.method === "oauth" ? "OAuth" : "توکن"}</p>
            <div className="row-actions">
              <Button variant="outline" size="sm" onClick={() => void loadRepos()}>{busy === "repos" ? "…" : "فهرست مخزن‌ها"}</Button>
              <Button variant="ghost" size="sm" onClick={() => void disconnect()}><Trash2 size={14} /> قطع اتصال</Button>
            </div>
          </>
        ) : (
          <div className="coding-connect">
            <input type="password" value={token} placeholder="github_pat_… یا ghp_…" autoComplete="off" onChange={event => setToken(event.target.value)} />
            <Button size="sm" disabled={!workspaceId || token.trim().length < 20 || busy === "connect"} onClick={() => void connect()}>{busy === "connect" ? "در حال اتصال…" : "اتصال با توکن"}</Button>
            {github?.oauthAvailable && <Button variant="outline" size="sm" onClick={() => void (async () => {
              const response = await authenticatedFetch(`/api/v1/integrations/github/oauth/start?workspaceId=${encodeURIComponent(workspaceId)}`);
              const payload = await response.json().catch(() => ({})) as { url?: string };
              if (payload.url) window.location.href = payload.url;
            })()}>OAuth</Button>}
          </div>
        )}
      </section>

      {approval && (
        <div className="approval-card" role="dialog" aria-label="کارت تأیید">
          <h3>تأیید لازم است</h3>
          <p>کار: <strong>{approval.reason === "DELETE" ? "حذف فایل" : approval.reason}</strong></p>
          <p>فایل: <code>{approval.path}</code> · شاخه: <code>{approval.branch}</code></p>
          <div className="row-actions">
            <Button size="sm" onClick={() => void decide("approve")}>تأیید</Button>
            <Button variant="outline" size="sm" onClick={() => void decide("reject")}>لغو</Button>
          </div>
        </div>
      )}

      {helpOpen && (
        <div className="shortcut-help" role="dialog" aria-label={t("shortcuts")} onClick={() => setHelpOpen(false)}>
          <div onClick={event => event.stopPropagation()}>
            <h3>{t("shortcuts")}</h3>
            <ul>
              <li><kbd>Ctrl+/</kbd> باز و بسته کردن همین راهنما</li>
              <li><kbd>Ctrl+`</kbd> رفتن به ناحیهٔ گزارش</li>
              <li><kbd>Ctrl+B</kbd> بستن و باز کردن منوی کنار</li>
              <li><kbd>Ctrl+K</kbd> جست‌وجو</li>
            </ul>
            <p>هر ناحیه با دکمهٔ فلش در تیترش بسته و باز می‌شود و انتخاب تو ذخیره می‌ماند.</p>
            <Button size="sm" onClick={() => setHelpOpen(false)}>{t("close")}</Button>
          </div>
        </div>
      )}
    </div>
  );
}
