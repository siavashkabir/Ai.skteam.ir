import { useEffect, useState } from "react";
import { Check, Keyboard } from "lucide-react";
import { authenticatedFetch } from "@/lib/api";
import { Button } from "@/components/ui/button";

type Workspace = { id: string; name: string };
type Repo = { fullName: string; private: boolean; defaultBranch: string };
type TreeEntry = { path: string; type: "blob" | "tree" };

type Status = {
  connected: boolean;
  stored: boolean;
  login: string | null;
  tokenEnd: string | null;
  method: "token" | "oauth" | null;
  repo: string | null;
  oauthAvailable: boolean;
};

/**
 * GitHub for one member. A token works today; OAuth appears when the two server
 * secrets are set. The token never leaves the server again: only its last four characters show.
 */
export default function GithubConnection() {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [workspaceId, setWorkspaceId] = useState("");
  const [status, setStatus] = useState<Status | null>(null);
  const [token, setToken] = useState("");
  const [repos, setRepos] = useState<Repo[]>([]);
  const [tree, setTree] = useState<TreeEntry[]>([]);
  const [branch, setBranch] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState("");

  useEffect(() => {
    void (async () => {
      const response = await authenticatedFetch("/api/workspaces");
      if (!response.ok) return;
      const payload = await response.json() as { workspaces?: Workspace[] };
      const list = payload.workspaces ?? [];
      setWorkspaces(list);
      setWorkspaceId(list[0]?.id ?? "");
    })();
  }, []);

  const loadStatus = async (id: string) => {
    if (!id) return;
    const response = await authenticatedFetch(`/api/v1/integrations/github/status?workspaceId=${encodeURIComponent(id)}`);
    if (response.ok) setStatus(await response.json() as Status);
  };

  useEffect(() => { void loadStatus(workspaceId); }, [workspaceId]);

  const did = async (label: string, run: () => Promise<string>) => {
    setBusy(label);
    try { setMessage(await run()); } catch { setMessage("خطای شبکه؛ دوباره تلاش کن."); }
    finally { setBusy(""); }
  };

  const connect = () => did("connect", async () => {
    const response = await authenticatedFetch("/api/v1/integrations/github/token", {
      method: "POST",
      body: JSON.stringify({ workspaceId, token }),
    });
    const payload = await response.json().catch(() => ({})) as { login?: string; detail?: string };
    if (!response.ok) return payload.detail ?? "توکن پذیرفته نشد.";
    setToken("");
    await loadStatus(workspaceId);
    return `به GitHub وصل شد: ${payload.login ?? ""}`;
  });

  const loadRepos = () => did("repos", async () => {
    const response = await authenticatedFetch(`/api/v1/integrations/github/repos?workspaceId=${encodeURIComponent(workspaceId)}`);
    if (!response.ok) return "فهرست مخزن‌ها نیامد.";
    const payload = await response.json() as { repos: Repo[] };
    setRepos(payload.repos);
    return `${payload.repos.length} مخزن پیدا شد.`;
  });

  const chooseRepo = (fullName: string) => did("repo", async () => {
    const response = await authenticatedFetch("/api/v1/integrations/github/repo", {
      method: "POST",
      body: JSON.stringify({ workspaceId, fullName }),
    });
    if (!response.ok) return "مخزن انتخاب نشد.";
    await loadStatus(workspaceId);
    const treeResponse = await authenticatedFetch(`/api/v1/integrations/github/tree?workspaceId=${encodeURIComponent(workspaceId)}&ref=main`);
    if (treeResponse.ok) setTree((await treeResponse.json() as { entries: TreeEntry[] }).entries);
    return `مخزن ${fullName} انتخاب شد.`;
  });

  const createBranch = () => did("branch", async () => {
    const response = await authenticatedFetch("/api/v1/integrations/github/branch", {
      method: "POST",
      body: JSON.stringify({ workspaceId, name: branch, from: "main" }),
    });
    const payload = await response.json().catch(() => ({})) as { message?: string };
    if (!response.ok) return payload.message ?? "شاخه ساخته نشد.";
    return `شاخه ${branch} از main ساخته شد.`;
  });

  const disconnect = () => did("disconnect", async () => {
    const response = await authenticatedFetch(`/api/v1/integrations/github?workspaceId=${encodeURIComponent(workspaceId)}`, { method: "DELETE" });
    if (!response.ok) return "قطع اتصال انجام نشد.";
    setRepos([]); setTree([]);
    await loadStatus(workspaceId);
    return "اتصال گیت‌هاب قطع شد.";
  });

  const startOAuth = () => did("oauth", async () => {
    const response = await authenticatedFetch(`/api/v1/integrations/github/oauth/start?workspaceId=${encodeURIComponent(workspaceId)}`);
    const payload = await response.json().catch(() => ({})) as { url?: string; detail?: string };
    if (!response.ok || !payload.url) return payload.detail ?? "OAuth آماده نیست.";
    window.location.href = payload.url;
    return "به GitHub می‌رویم…";
  });

  return (
    <div className="settings-panel wide">
      <div className="panel-icon gold"><Keyboard size={18} /></div>
      <div className="settings-panel-body">
        <h2>اتصال GitHub</h2>
        <p>هر عضو توکن خودش را می‌آورد. توکن رمزگذاری‌شده می‌ماند و فقط چهار رقم آخرش دیده می‌شود. مخزن‌های SK Team هرگز به این حساب نشان داده نمی‌شوند.</p>

        <label className="field-label">فضای کاری
          <select value={workspaceId} onChange={event => setWorkspaceId(event.target.value)}>
            {workspaces.length === 0 && <option value="">—</option>}
            {workspaces.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>

        {status?.connected ? (
          <div className="github-state">
            <span className="status-pill ok"><Check size={14} /> متصل به {status.login}</span>
            <span className="muted">توکن: ••••{status.tokenEnd} · راه: {status.method === "oauth" ? "OAuth" : "توکن"}</span>
            {status.repo && <span className="muted">مخزن: {status.repo}</span>}
            <div className="row-actions">
              <Button variant="outline" size="sm" onClick={() => void did("test", async () => {
                const response = await authenticatedFetch("/api/v1/integrations/github/test", { method: "POST", body: JSON.stringify({ workspaceId }) });
                return response.ok ? "اتصال سالم است." : "اتصال پاسخ نداد.";
              })}>تست اتصال</Button>
              <Button variant="outline" size="sm" onClick={() => void loadRepos()}>فهرست مخزن‌ها</Button>
              <Button variant="ghost" size="sm" onClick={() => void disconnect()}>قطع اتصال</Button>
            </div>
          </div>
        ) : (
          <div className="github-connect">
            <input
              type="password"
              value={token}
              placeholder="github_pat_… یا ghp_…"
              onChange={event => setToken(event.target.value)}
              autoComplete="off"
            />
            <Button size="sm" disabled={!workspaceId || token.trim().length < 20 || busy === "connect"} onClick={() => void connect()}>اتصال با توکن</Button>
            {status?.oauthAvailable && <Button variant="outline" size="sm" onClick={() => void startOAuth()}>اتصال با GitHub (OAuth)</Button>}
          </div>
        )}

        {status?.stored && !status.connected && <p className="muted">توکن ذخیره شده ولی آخرین تست ناموفق بود. تست اتصال را بزن یا توکن تازه وارد کن.</p>}

        {repos.length > 0 && (
          <div className="repo-picker">
            <h3>انتخاب مخزن</h3>
            <div className="repo-list">
              {repos.map(repo => (
                <button key={repo.fullName} className={status?.repo === repo.fullName ? "selected" : ""} onClick={() => void chooseRepo(repo.fullName)}>
                  <strong>{repo.fullName}</strong>
                  <span>{repo.private ? "خصوصی" : "عمومی"} · {repo.defaultBranch}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {status?.repo && (
          <div className="branch-box">
            <label className="field-label">شاخه از main
              <input value={branch} placeholder="feature/my-work" onChange={event => setBranch(event.target.value)} />
            </label>
            <Button size="sm" disabled={!branch.trim() || busy === "branch"} onClick={() => void createBranch()}>ساخت شاخه</Button>
            {tree.length > 0 && (
              <details>
                <summary>{tree.length} فایل و پوشه در درخت پروژه</summary>
                <ul className="tree-list">
                  {tree.slice(0, 200).map(entry => <li key={entry.path}>{entry.type === "tree" ? "📁" : "📄"} {entry.path}</li>)}
                </ul>
              </details>
            )}
          </div>
        )}

        {message && <p className="settings-message">{busy ? "در حال انجام…" : message}</p>}
      </div>
    </div>
  );
}
