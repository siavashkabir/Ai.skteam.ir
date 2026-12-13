import { useEffect, useRef, useState } from "react";
import { Download, File, Folder, Play, Save, Square, Terminal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { authenticatedFetch } from "@/lib/api";
import AgentRun from "@/components/coding/AgentRun";

type Workspace = { id: string; name: string };
type TreeEntry = { path: string; type: "blob" | "tree" };
type Run = {
  id: string;
  status: string;
  conclusion: string | null;
  lines: string[];
  command: string;
  branch: string;
  startedAt: string | null;
  finishedAt: string | null;
  durationMs: number | null;
  changedFiles: Array<{ path: string; status: string }>;
};
type Approval = { id: string; action: string; path: string | null; branch: string | null; reason: string; status: string };

const reasonLabel: Record<string, string> = { DELETE: "حذف فایل", ENV: "تغییر فایل .env", DEPLOY: "دیپلوی", MAIN: "کامیت روی main" };

/** Editor, run terminal and approval cards, all on the member's own repo and token. */
export default function CodingWorkspace() {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [workspaceId, setWorkspaceId] = useState("");
  const [branch, setBranch] = useState("skteam/work");
  const [tree, setTree] = useState<TreeEntry[]>([]);
  const [path, setPath] = useState("");
  const [content, setContent] = useState("");
  const [message, setMessage] = useState("");
  const [command, setCommand] = useState("npm test");
  const [run, setRun] = useState<Run | null>(null);
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [pendingCard, setPendingCard] = useState<{ id: string; reason: string; path: string; branch: string } | null>(null);
  const poll = useRef<number | null>(null);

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

  const loadTree = async (ref: string) => {
    if (!workspaceId) return;
    const response = await authenticatedFetch(`/api/v1/integrations/github/tree?workspaceId=${encodeURIComponent(workspaceId)}&ref=${encodeURIComponent(ref)}`);
    if (response.ok) setTree((await response.json() as { entries: TreeEntry[] }).entries);
    else setMessage("درخت پروژه نیامد. اتصال گیت‌هاب را در تنظیمات بررسی کن.");
  };

  const loadApprovals = async () => {
    if (!workspaceId) return;
    const response = await authenticatedFetch(`/api/coding/approvals?workspaceId=${encodeURIComponent(workspaceId)}`);
    if (response.ok) setApprovals((await response.json() as { approvals: Approval[] }).approvals);
  };

  const openFile = async (filePath: string) => {
    setPath(filePath);
    const response = await authenticatedFetch(`/api/v1/integrations/github/file?workspaceId=${encodeURIComponent(workspaceId)}&path=${encodeURIComponent(filePath)}&ref=${encodeURIComponent(branch)}`);
    if (response.ok) {
      setContent((await response.json() as { text: string }).text);
      setMessage(`فایل ${filePath} باز شد.`);
    } else setMessage("فایل باز نشد.");
  };

  const save = async (approvalId?: string) => {
    const response = await authenticatedFetch("/api/coding/save", {
      method: "POST",
      body: JSON.stringify({ workspaceId, branch, path, content, message: `ویرایش ${path}`, approvalId }),
    });
    if (response.status === 428) {
      const created = await authenticatedFetch("/api/coding/approvals", {
        method: "POST",
        body: JSON.stringify({ workspaceId, action: /^\.env(\.|$)/i.test(path) ? "edit-env" : "commit-main", path, branch }),
      });
      if (created.ok) {
        const payload = await created.json() as { approval?: { id: string; reason: string } };
        if (payload.approval) setPendingCard({ id: payload.approval.id, reason: payload.approval.reason, path, branch });
      }
      return;
    }
    const payload = await response.json().catch(() => ({})) as { saved?: boolean; detail?: string };
    if (!response.ok) { setMessage(payload.detail ?? "ذخیره نشد."); return; }
    setMessage(payload.saved ? "ذخیره شد و بعد از خواندن دوباره همان محتوا برگشت." : "ذخیره شد ولی خواندن دوباره فرق داشت.");
  };

  const runCommand = async () => {
    const response = await authenticatedFetch("/api/coding/run", {
      method: "POST",
      body: JSON.stringify({ workspaceId, command, branch }),
    });
    if (!response.ok) { setMessage("اجرا راه نیفتاد. ورک‌فلوی skteam-run را بررسی کن."); return; }
    const { run: created } = await response.json() as { run: Run };
    setRun(created);
    setMessage("اجرا شروع شد. هر ۲ ثانیه وضعیت خوانده می‌شود.");
  };

  const stop = async () => {
    if (!run) return;
    await authenticatedFetch(`/api/coding/run/${run.id}/stop`, { method: "POST" });
    const again = await authenticatedFetch(`/api/coding/run/${run.id}`);
    if (again.ok) setRun((await again.json() as { run: Run }).run);
  };

  const decide = async (id: string, decision: "approve" | "reject") => {
    await authenticatedFetch(`/api/coding/approvals/${id}/decision`, { method: "POST", body: JSON.stringify({ decision }) });
    setPendingCard(null);
    await loadApprovals();
    setMessage(decision === "approve" ? "تأیید شد." : "لغو شد.");
  };

  const downloadZip = async () => {
    if (!run) return;
    const response = await authenticatedFetch(`/api/coding/run/${run.id}/files.zip`);
    if (!response.ok) { setMessage("فایل تغییرکرده‌ای برای دانلود نبود."); return; }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `skteam-${run.id.slice(0, 8)}.zip`;
    link.click();
    URL.revokeObjectURL(url);
  };

  // Poll the run every 2 seconds until it finishes.
  useEffect(() => {
    if (!run || ["completed", "cancelled"].includes(run.status)) return;
    poll.current = window.setInterval(async () => {
      const response = await authenticatedFetch(`/api/coding/run/${run.id}`);
      if (!response.ok) return;
      const fresh = (await response.json() as { run: Run }).run;
      setRun(fresh);
      if (["completed", "cancelled"].includes(fresh.status) && poll.current) {
        window.clearInterval(poll.current);
        poll.current = null;
      }
    }, 2000);
    return () => { if (poll.current) window.clearInterval(poll.current); };
  }, [run]);

  return (
    <div className="settings-panel wide coding-workspace">
      <div className="panel-icon violet"><Terminal size={18} /></div>
      <div className="settings-panel-body">
        <h2>کدنویسی</h2>
        <p>اجرا با GitHub Actions انجام می‌شود، نه با سرور اضافه. ادیتور روی شاخهٔ کاری ذخیره می‌کند و عملیات حساس بدون کارت تأیید انجام نمی‌شود.</p>

        <div className="coding-row">
          <label className="field-label">فضای کاری
            <select value={workspaceId} onChange={event => { setWorkspaceId(event.target.value); setTree([]); }}>
              {workspaces.length === 0 && <option value="">—</option>}
              {workspaces.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          <label className="field-label">شاخهٔ کاری
            <input value={branch} onChange={event => setBranch(event.target.value)} />
          </label>
          <Button variant="outline" size="sm" onClick={() => void loadTree(branch)}>خواندن درخت</Button>
          <Button variant="outline" size="sm" onClick={() => void loadApprovals()}>کارت‌های باز</Button>
        </div>

        <div className="coding-editor">
          <div className="coding-tree">
            {tree.filter(entry => entry.type === "blob").slice(0, 300).map(entry => (
              <button key={entry.path} className={path === entry.path ? "selected" : ""} onClick={() => void openFile(entry.path)}>
                <File size={13} /> {entry.path}
              </button>
            ))}
            {tree.filter(entry => entry.type === "tree").slice(0, 40).map(entry => (
              <span key={entry.path} className="tree-folder"><Folder size={13} /> {entry.path}</span>
            ))}
          </div>
          <div className="coding-file">
            <div className="coding-file-head"><span>{path || "فایلی انتخاب نشده"}</span><Button size="sm" disabled={!path} onClick={() => void save()}><Save size={14} /> ذخیره</Button></div>
            <textarea value={content} dir="ltr" spellCheck={false} onChange={event => setContent(event.target.value)} placeholder="فایل را از درخت انتخاب کن…" />
          </div>
        </div>

        <AgentRun workspaceId={workspaceId} branch={branch} />

        {pendingCard && (
          <div className="approval-card">
            <h3>تأیید لازم است</h3>
            <p>کار: <strong>{reasonLabel[pendingCard.reason] ?? pendingCard.reason}</strong></p>
            <p>فایل: <code>{pendingCard.path}</code> · شاخه: <code>{pendingCard.branch}</code></p>
            <div className="row-actions">
              <Button size="sm" onClick={() => void decide(pendingCard.id, "approve")}>تأیید</Button>
              <Button variant="outline" size="sm" onClick={() => void decide(pendingCard.id, "reject")}>لغو</Button>
            </div>
          </div>
        )}

        {approvals.length > 0 && (
          <div className="approval-list">
            {approvals.map(item => (
              <div key={item.id} className="approval-card">
                <p>{reasonLabel[item.reason] ?? item.reason} · <code>{item.path ?? item.branch}</code></p>
                <div className="row-actions">
                  <Button size="sm" onClick={() => void decide(item.id, "approve")}>تأیید</Button>
                  <Button variant="outline" size="sm" onClick={() => void decide(item.id, "reject")}>لغو</Button>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="coding-terminal">
          <div className="coding-row">
            <input className="terminal-input" value={command} dir="ltr" onChange={event => setCommand(event.target.value)} />
            <Button size="sm" onClick={() => void runCommand()}><Play size={14} /> اجرا</Button>
            <Button variant="outline" size="sm" disabled={!run || ["completed", "cancelled"].includes(run.status)} onClick={() => void stop()}><Square size={14} /> توقف اجرا</Button>
            <Button variant="ghost" size="sm" disabled={!run} onClick={() => void downloadZip()}><Download size={14} /> zip</Button>
          </div>
          {run && (
            <p className="muted">
              وضعیت: {run.status}{run.conclusion ? ` · نتیجه: ${run.conclusion}` : ""}
              {run.startedAt ? ` · شروع: ${new Date(run.startedAt).toLocaleTimeString("fa-IR")}` : ""}
              {run.durationMs ? ` · مدت: ${Math.round(run.durationMs / 1000)} ثانیه` : ""}
            </p>
          )}
          <pre className="terminal-output" dir="ltr">{run ? run.lines.join("\n") || "—" : "هنوز اجرایی نیست."}</pre>
          {run && run.changedFiles.length > 0 && (
            <ul className="tree-list changed-files">
              {run.changedFiles.map(file => <li key={file.path}>{file.path} · {file.status}</li>)}
            </ul>
          )}
        </div>

        {message && <p className="settings-message">{message}</p>}
      </div>
    </div>
  );
}
