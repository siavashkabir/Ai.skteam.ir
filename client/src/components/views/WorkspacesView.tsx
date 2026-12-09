import { useState, useEffect } from "react";
import { FolderKanban, Plus, Files, GitBranch, ArrowUpRight, ShieldCheck, MoreHorizontal } from "lucide-react";
import { authenticatedFetch } from "../../lib/api";
import { useUiLanguage } from "../../contexts/LanguageContext";
import { tr } from "../../lib/i18n";

export default function WorkspacesView() {
  const language = useUiLanguage();
  const [workspaces, setWorkspaces] = useState<any[]>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  
  const load = async () => { const res = await authenticatedFetch("/api/workspaces"); if (res.ok) setWorkspaces((await res.json()).workspaces); };
  useEffect(() => { void load(); }, []);
  
  const create = async () => { if (!name.trim()) return; const res = await authenticatedFetch("/api/workspaces", { method: "POST", body: JSON.stringify({ name, slug: name, description }) }); if (res.ok) { setName(""); setDescription(""); setShowCreate(false); await load(); } };
  
  return (
    <div className="page-view">
      <div className="section-heading"><div><div className="eyebrow">فضای شخصی</div><h1>workspaceها</h1></div><button className="sk-primary" onClick={() => setShowCreate(!showCreate)}><Plus size={16} /> {tr("newWorkspace", language)}</button></div>
      {showCreate && <div className="settings-panel"><div className="auth-form"><input placeholder="نام" value={name} onChange={e => setName(e.target.value)} /><input placeholder="توضیح" value={description} onChange={e => setDescription(e.target.value)} /><button className="sk-primary" onClick={create}>{tr("createWorkspace", language)}</button></div></div>}
      <div className="workspace-grid">{workspaces.map((w, i) => <div className="workspace-card" key={w.id}><div className={`workspace-cover ${["coral", "mint", "gold", "violet"][i % 4]}`}><div className="cover-grid" /><div className="workspace-cover-top"><span className="workspace-tag">PRIVATE</span></div><div className="cover-icon"><FolderKanban size={22} /></div></div><div className="workspace-card-body"><div className="workspace-card-title"><div><h3>{w.name}</h3><span>{w.slug}</span></div></div><p>{w.description || "بدون توضیح"}</p><div className="workspace-card-foot"><span className="text-link">باز کردن <ArrowUpRight size={14} /></span><span>مالک</span></div></div></div>)}</div>
    </div>
  );
}
