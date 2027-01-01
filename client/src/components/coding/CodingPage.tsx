import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Bot, Check, ChevronDown, Download, File, Folder, GitBranch, Keyboard, Play, Save, Square, Terminal, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { authenticatedFetch } from "@/lib/api";
import CodingChat from "./CodingChat";
import BackgroundJobs from "./BackgroundJobs";
import { SHORTCUTS } from "@/lib/codingShortcuts";

type Workspace = { id: string; name: string };
type TreeEntry = { path: string; type: "blob" | "tree" };
type Repo = { fullName: string; private: boolean; defaultBranch: string; pushedAt: string | null; language: string | null; canPush: boolean; htmlUrl: string };
type GithubStatus = { connected: boolean; login: string | null; tokenEnd: string | null; repo: string | null; method: string | null; oauthAvailable: boolean };
type Run = { id: string; status: string; conclusion: string | null; lines: string[]; command: string; startedAt: string | null; durationMs: number | null; changedFiles: Array<{ path: string; status: string }> };
type WorkspaceFileMeta = { path: string; size: number; updated_at: string | null };
type Version = { id: string; version: number; label: string; reason: string; created_at: string; fileCount: number };
type Language = "fa" | "en" | "tr";
type PaneKey = "files" | "editor" | "output" | "agent";
type Layout = Record<PaneKey, boolean>;

const LAYOUT_KEY = "sk-coding-layout";
const TAB_KEY = "sk-coding-tab";
const BAR_KEY = "sk-coding-shortcut-bar";
const DEFAULT_LAYOUT: Layout = { files: true, editor: true, output: true, agent: true };

type BarDock = "left" | "right" | "top" | "bottom" | null;
type BarState = { x: number; y: number; dock: BarDock; closed: boolean };
const DEFAULT_BAR: BarState = { x: 12, y: 104, dock: null, closed: false };

function readBarState(): BarState {
  if (typeof localStorage === "undefined") return DEFAULT_BAR;
  try {
    const raw = localStorage.getItem(BAR_KEY);
    if (!raw) return DEFAULT_BAR;
    const parsed = JSON.parse(raw) as Partial<BarState>;
    const dock = parsed.dock === "left" || parsed.dock === "right" || parsed.dock === "top" || parsed.dock === "bottom" ? parsed.dock : null;
    return {
      x: Number.isFinite(Number(parsed.x)) ? Number(parsed.x) : DEFAULT_BAR.x,
      y: Number.isFinite(Number(parsed.y)) ? Number(parsed.y) : DEFAULT_BAR.y,
      dock,
      closed: parsed.closed === true,
    };
  } catch { return DEFAULT_BAR; }
}

/** A small floating window with the same shortcuts as the keyboard; it can be dragged, docked and closed. */
function FloatingShortcutBar({ t }: { t: (key: string) => string }) {
  const [bar, setBar] = useState<BarState>(readBarState);
  const barRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ pointerId: number; startX: number; startY: number; originX: number; originY: number } | null>(null);

  // The header button reopens the bar after the close button hid it.
  useEffect(() => {
    const toggle = () => setBar(current => ({ ...current, closed: !current.closed }));
    window.addEventListener("sk-coding-shortcut-toggle", toggle);
    return () => window.removeEventListener("sk-coding-shortcut-toggle", toggle);
  }, []);

  // Keep the bar inside the viewport and glued to its docked edge after a resize/rotation.
  useEffect(() => {
    if (bar.closed) return;
    const place = () => {
      setBar(current => {
        const el = barRef.current;
        const w = el?.offsetWidth || 340;
        const h = el?.offsetHeight || 52;
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        let x = current.x;
        let y = current.y;
        if (current.dock === "left") x = 8;
        else if (current.dock === "right") x = Math.max(8, vw - w - 8);
        else if (current.dock === "top") y = 8;
        else if (current.dock === "bottom") y = Math.max(8, vh - h - 8);
        x = Math.min(Math.max(8, x), Math.max(8, vw - w - 8));
        y = Math.min(Math.max(8, y), Math.max(8, vh - h - 8));
        return x === current.x && y === current.y ? current : { ...current, x, y };
      });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("orientationchange", place);
    return () => { window.removeEventListener("resize", place); window.removeEventListener("orientationchange", place); };
  }, [bar.closed]);

  // Remember the position, dock and open/closed state for the next visit.
  useEffect(() => {
    try { localStorage.setItem(BAR_KEY, JSON.stringify(bar)); } catch { /* private mode */ }
  }, [bar]);

  const startDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if ((event.target as HTMLElement).closest("button")) return;
    const el = barRef.current;
    if (!el) return;
    el.setPointerCapture(event.pointerId);
    dragRef.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, originX: bar.x, originY: bar.y };
    event.preventDefault();
  };

  const moveDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const el = barRef.current;
    const w = el?.offsetWidth || 340;
    const h = el?.offsetHeight || 52;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const x = Math.min(Math.max(8, drag.originX + (event.clientX - drag.startX)), Math.max(8, vw - w - 8));
    const y = Math.min(Math.max(8, drag.originY + (event.clientY - drag.startY)), Math.max(8, vh - h - 8));
    setBar(current => ({ ...current, dock: null, x, y }));
  };

  const endDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    try { barRef.current?.releasePointerCapture(event.pointerId); } catch { /* already released */ }
    const el = barRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const edges: Array<[Exclude<BarDock, null>, number]> = [
      ["left", rect.left],
      ["right", vw - rect.right],
      ["top", rect.top],
      ["bottom", vh - rect.bottom],
    ];
    const nearest = edges.reduce((best, edge) => edge[1] < best[1] ? edge : best);
    let dock: BarDock = null;
    let x = rect.left;
    let y = rect.top;
    if (nearest[1] <= 28) {
      dock = nearest[0];
      if (dock === "left") x = 8;
      else if (dock === "right") x = Math.max(8, vw - rect.width - 8);
      else if (dock === "top") y = 8;
      else if (dock === "bottom") y = Math.max(8, vh - rect.height - 8);
    }
    setBar(current => ({ ...current, x, y, dock }));
  };

  if (bar.closed) return null;
  return (
    <div
      ref={barRef}
      className={`coding-shortcut-bar${bar.dock ? ` is-docked is-docked-${bar.dock}` : ""}`}
      style={{ left: bar.x, top: bar.y }}
      role="toolbar"
      aria-label={t("shortcuts")}
      onPointerDown={startDrag}
      onPointerMove={moveDrag}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
    >
      <span className="coding-shortcut-grip" aria-hidden="true" title="بکشید تا جابه‌جا شود">⠿</span>
      <div className="coding-shortcut-items">
        {SHORTCUTS.map(shortcut => (
          <button key={shortcut.action} onClick={() => window.dispatchEvent(new Event(shortcut.event))}>{shortcut.label}</button>
        ))}
      </div>
      <button className="coding-shortcut-close" aria-label={t("close")} title={t("close")} onClick={() => setBar(current => ({ ...current, closed: true }))}>
        <X size={15} />
      </button>
    </div>
  );
}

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
  // Live repository search: a short query, a page number and a "connect first" flag.
  const [repoQuery, setRepoQuery] = useState("");
  const [repoPage, setRepoPage] = useState(1);
  const [repoHasMore, setRepoHasMore] = useState(false);
  const [repoBusy, setRepoBusy] = useState(false);
  const [repoError, setRepoError] = useState("");
  const [needConnect, setNeedConnect] = useState(false);
  const repoMoreRef = useRef<HTMLDivElement | null>(null);
  const [branch, setBranch] = useState("skteam/work");
  const [tree, setTree] = useState<TreeEntry[]>([]);
  const [path, setPath] = useState("");
  const [content, setContent] = useState("");
  const [command, setCommand] = useState("npm test");
  const [run, setRun] = useState<Run | null>(null);
  const [approval, setApproval] = useState<{ id: string; path: string; branch: string; reason: string } | null>(null);
  const [workspaceFiles, setWorkspaceFiles] = useState<WorkspaceFileMeta[]>([]);
  const [versions, setVersions] = useState<Version[]>([]);
  const [newFile, setNewFile] = useState("");
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [layout, setLayout] = useState<Layout>(() => (typeof localStorage === "undefined" ? DEFAULT_LAYOUT : readLayout(localStorage.getItem(LAYOUT_KEY))));
  const [tab, setTab] = useState<PaneKey>(() => {
    if (typeof localStorage === "undefined") return "editor";
    const saved = localStorage.getItem(TAB_KEY);
    return saved === "files" || saved === "editor" || saved === "output" || saved === "agent" ? saved : "editor";
  });
  const poll = useRef<number | null>(null);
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

  // The shortcut bar turns a key combination into one of these events. The coding page owns the
  // panes, so Ctrl+` and Ctrl+Shift+E really open them here.
  useEffect(() => {
    const terminal = () => { setLayout(current => ({ ...current, output: true })); setTab("output"); localStorage.setItem(TAB_KEY, "output"); };
    const files = () => { setLayout(current => ({ ...current, files: true })); setTab("files"); localStorage.setItem(TAB_KEY, "files"); };
    const stop = () => { window.dispatchEvent(new Event("sk-stop-work")); };
    window.addEventListener("sk-toggle-terminal", terminal);
    window.addEventListener("sk-toggle-files", files);
    window.addEventListener("sk-stop-work", stop);
    return () => {
      window.removeEventListener("sk-toggle-terminal", terminal);
      window.removeEventListener("sk-toggle-files", files);
      window.removeEventListener("sk-stop-work", stop);
    };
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
    setWorkspaceFiles([]); setVersions([]);
    void loadWorkspace(workspaceId);
    void loadGithub(workspaceId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId]);

  /** The stored workspace of this member: its files and recent versions. */
  const loadWorkspace = async (id: string) => {
    if (!id) return;
    const response = await authenticatedFetch(`/api/coding/workspace?workspaceId=${encodeURIComponent(id)}`);
    if (!response.ok) return;
    const payload = await response.json().catch(() => ({})) as { files?: WorkspaceFileMeta[]; versions?: Version[] };
    setWorkspaceFiles(payload.files ?? []);
    setVersions(payload.versions ?? []);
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

  /** One page of the real repository list; a new query replaces the list, a scroll adds to it. */
  const searchRepos = async (page = 1, replace = true) => {
    if (!workspaceId) return;
    setRepoBusy(true);
    setRepoError("");
    try {
      const params = new URLSearchParams({ workspaceId, page: String(page) });
      if (repoQuery.trim()) params.set("q", repoQuery.trim());
      const response = await authenticatedFetch(`/api/v1/integrations/github/search?${params.toString()}`);
      const payload = await response.json().catch(() => ({})) as { repos?: Repo[]; hasMore?: boolean; error?: string; detailFa?: string };
      if (response.status === 404 || response.status === 401) {
        setNeedConnect(true);
        setRepoError(payload.detailFa ?? "اتصال گیت‌هاب پیدا نشد. دوباره وصل کن.");
        if (replace) setRepos([]);
        return;
      }
      if (!response.ok || !payload.repos) {
        setRepoError("جستجوی مخزن‌ها انجام نشد. کمی بعد دوباره امتحان کن.");
        return;
      }
      setNeedConnect(false);
      setRepoPage(page);
      setRepoHasMore(payload.hasMore === true);
      setRepos(current => (replace ? payload.repos! : [...current, ...payload.repos!.filter(row => !current.some(old => old.fullName === row.fullName))]));
    } catch {
      setRepoError("ارتباط با گیت‌هاب برقرار نشد.");
    } finally {
      setRepoBusy(false);
    }
  };

  // Typing waits 300 ms; the server also caches for 20 seconds.
  useEffect(() => {
    if (!connected || !workspaceId) return;
    const timer = window.setTimeout(() => { void searchRepos(1, true); }, 300);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repoQuery, connected, workspaceId]);

  // Infinite scroll: the next page loads when the end of the list is on screen.
  useEffect(() => {
    const node = repoMoreRef.current;
    if (!node || !repoHasMore || repoBusy) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) void searchRepos(repoPage + 1, false);
    }, { rootMargin: "120px" });
    observer.observe(node);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repoHasMore, repoBusy, repoPage]);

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
    // The stored workspace comes first; a GitHub-only file still opens for the runner flow.
    const stored = await authenticatedFetch(`/api/coding/workspace/file?workspaceId=${encodeURIComponent(workspaceId)}&path=${encodeURIComponent(filePath)}`);
    if (stored.ok) {
      const payload = await stored.json() as { file: { content: string } };
      setContent(payload.file.content);
      setMessage(`${filePath} باز شد.`);
      return;
    }
    if (!connected) { setContent(""); setError("فایل در ورک‌اسپیس پیدا نشد."); return; }
    const response = await authenticatedFetch(`/api/v1/integrations/github/file?workspaceId=${encodeURIComponent(workspaceId)}&path=${encodeURIComponent(filePath)}&ref=${encodeURIComponent(branch)}`);
    if (response.ok) { setContent((await response.json() as { text: string }).text); setMessage(`${filePath} باز شد.`); }
    else setError("فایل باز نشد.");
  };

  const save = async () => {
    if (!workspaceId || !path) return;
    const response = await authenticatedFetch("/api/coding/workspace/file", {
      method: "PUT",
      body: JSON.stringify({ workspaceId, path, content, label: `ویرایش ${path}` }),
    });
    const payload = await response.json().catch(() => ({})) as { version?: { version?: number }; detailFa?: string; error?: string };
    if (!response.ok) { setError(payload.detailFa ?? "ذخیره نشد."); return; }
    setMessage(`فایل در ورک‌اسپیس ذخیره شد${payload.version?.version ? ` · نسخهٔ ${payload.version.version}` : ""}.`);
    await loadWorkspace(workspaceId);
  };

  /** Restore one saved version of the workspace; the state before the restore is saved too. */
  const restoreVersion = async (versionId: string) => {
    const response = await authenticatedFetch("/api/coding/workspace/restore", {
      method: "POST",
      body: JSON.stringify({ workspaceId, versionId }),
    });
    const payload = await response.json().catch(() => ({})) as { restored?: boolean; detailFa?: string };
    if (!response.ok) { setError(payload.detailFa ?? "برگشت به نسخه انجام نشد."); return; }
    await loadWorkspace(workspaceId);
    if (path) await openFile(path);
    setMessage("ورک‌اسپیس به نسخهٔ قبلی برگشت؛ حالت قبل هم ذخیره شد.");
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
    if (!response.ok) {
      const payload = await response.json().catch(() => ({})) as { detail?: string; error?: string };
      setError(payload.detail ?? payload.error ?? "اجرا راه نیفتاد. ورک‌فلوی skteam-run را بررسی کن.");
      return;
    }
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
          <button className="sk-glass-btn coding-help-btn" onClick={() => window.dispatchEvent(new Event("sk-shortcuts-help"))} aria-label={t("shortcuts")}>
            <Keyboard size={16} /> {t("shortcuts")} <kbd>Ctrl+/</kbd>
          </button>
          <button className="sk-glass-btn coding-shortcut-toggle" onClick={() => window.dispatchEvent(new Event("sk-coding-shortcut-toggle"))} aria-label={t("shortcuts")}>
            <Keyboard size={16} /> {t("shortcuts")}
          </button>

        </div>
      </header>

      {/* The floating window runs the same actions as the keyboard; nothing here is only a hint. */}
      <FloatingShortcutBar t={t} />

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
            {connected && (
              <div className="repo-search">
                <input
                  value={repoQuery}
                  onChange={event => setRepoQuery(event.target.value)}
                  placeholder="جستجوی مخزن…"
                  aria-label="جستجوی مخزن گیت‌هاب"
                  dir="ltr"
                />
                {repoBusy && <span className="repo-search-state">در حال خواندن…</span>}
                {repoError && (
                  <div className="repo-search-error" role="alert">
                    <span>{repoError}</span>
                    {needConnect && <Button size="sm" onClick={() => document.getElementById("github-connect")?.scrollIntoView({ block: "center" })}>اتصال گیت‌هاب</Button>}
                  </div>
                )}
                <div className="repo-list">
                  {repos.map(repo => (
                    <button key={repo.fullName} className={github?.repo === repo.fullName ? "selected" : ""} onClick={() => void chooseRepo(repo.fullName)}>
                      <div className="repo-row-main">
                        <strong dir="ltr">{repo.fullName}</strong>
                        <small>
                          {repo.pushedAt ? new Date(repo.pushedAt).toLocaleDateString("fa-IR", { year: "numeric", month: "short", day: "numeric" }) : "بدون تاریخ"}
                          {" · "}{repo.defaultBranch}{repo.language ? ` · ${repo.language}` : ""}
                        </small>
                      </div>
                      <div className="repo-row-tags">
                        <span>{repo.private ? "خصوصی" : "عمومی"}</span>
                        <span className={repo.canPush ? "is-write" : "is-read"}>{repo.canPush ? "قابل ویرایش" : "فقط خواندن"}</span>
                      </div>
                    </button>
                  ))}
                  {!repoBusy && repos.length === 0 && !repoError && <p className="pane-hint">مخزنی با این نام پیدا نشد.</p>}
                </div>
                <div ref={repoMoreRef} className="repo-more">
                  {repoHasMore && <Button variant="outline" size="sm" disabled={repoBusy} onClick={() => void searchRepos(repoPage + 1, false)}>بیشتر</Button>}
                </div>
              </div>
            )}
            <div className="workspace-files">
              <div className="workspace-files-head">
                <strong>فایل‌های ورک‌اسپیس</strong>
                <button className="sk-glass-btn" onClick={() => void loadWorkspace(workspaceId)} disabled={!workspaceId}>تازه‌سازی</button>
              </div>
              {workspaceFiles.length === 0 && <p className="pane-hint">هنوز فایلی در ورک‌اسپیس نیست؛ عامل یا ادیتور فایل می‌سازد.</p>}
              {workspaceFiles.map(file => (
                <button key={file.path} className={path === file.path ? "selected" : ""} onClick={() => void openFile(file.path)}><File size={13} /> {file.path}</button>
              ))}
              <div className="workspace-new-file">
                <input
                  dir="ltr"
                  value={newFile}
                  placeholder="src/app.ts"
                  aria-label="مسیر فایل جدید"
                  onChange={event => setNewFile(event.target.value)}
                />
                <button
                  className="sk-glass-btn"
                  disabled={!newFile.trim()}
                  onClick={() => { setPath(newFile.trim().replace(/^\.\//, "")); setContent(""); setNewFile(""); chooseTab("editor"); }}
                >فایل جدید</button>
              </div>
              {versions.length > 0 && (
                <div className="workspace-versions">
                  <strong>نسخه‌ها</strong>
                  {versions.map(version => (
                    <div key={version.id} className="workspace-version">
                      <span>نسخهٔ {version.version} · {version.label || "ذخیره"} · {version.fileCount} فایل</span>
                      <button className="sk-glass-btn" onClick={() => void restoreVersion(version.id)}>برگشت به این نسخه</button>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="coding-tree">
              {tree.filter(entry => entry.type === "blob").slice(0, 300).map(entry => (
                <button key={entry.path} className={path === entry.path ? "selected" : ""} onClick={() => void openFile(entry.path)}><File size={13} /> {entry.path}</button>
              ))}
              {tree.filter(entry => entry.type === "tree").slice(0, 40).map(entry => (
                <span key={entry.path} className="tree-folder"><Folder size={13} /> {entry.path}</span>
              ))}
            </div>
            <section id="github-connect" className="glass-card coding-connect-card" aria-label={t("connect")}>
              <h2><GitBranch size={16} /> {t("connect")}</h2>
              {github?.connected ? (
                <>
                  <p className="status-pill ok"><Check size={14} /> متصل به {github.login}</p>
                  <p className="muted">توکن: ••••{github.tokenEnd} · راه: {github.method === "oauth" ? "OAuth" : "توکن"}</p>
                  <div className="row-actions">
                    <Button variant="outline" size="sm" onClick={() => void searchRepos(1, true)}>{repoBusy ? "…" : "جستجوی مخزن‌ها"}</Button>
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
          <div className="sk-pane-body coding-pane-body">
            <CodingChat
              workspaceId={workspaceId}
              branch={branch}
              language={language}
              onNotice={(text, failed) => { if (failed) setError(text); else setMessage(text); }}
              onRunFinished={() => { void loadWorkspace(workspaceId); if (path) void openFile(path); }}
            />
            <BackgroundJobs workspaceId={workspaceId} branch={branch} />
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

    </div>
  );
}
