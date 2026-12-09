import { useState, useEffect } from "react";
import { Inbox, ShieldCheck, Bot, LockKeyhole, Send } from "lucide-react";
import { authenticatedFetch } from "../../lib/api";
import { useUiLanguage } from "../../contexts/LanguageContext";

export default function InboxView() {
  const [inbox, setInbox] = useState<any[]>([]);
  const [selected, setSelected] = useState<string>();
  
  useEffect(() => { void authenticatedFetch("/api/inbox").then(async res => { if (res.ok) { const p = await res.json(); setInbox(p.messages); setSelected(p.messages[0]?.id); } }); }, []);
  const current = inbox.find(i => i.id === selected) || inbox[0];

  return (
    <div className="page-view">
      <div className="section-heading"><div><h1>صندوق پیام</h1></div></div>
      {!current ? <div className="empty-note"><Inbox size={18} /><div><strong>صندوق خالی است</strong></div></div> : <div className="inbox-layout"><div className="inbox-list">{inbox.map(i => <button className={`inbox-item ${selected === i.id ? "selected" : ""}`} onClick={() => setSelected(i.id)} key={i.id}><strong>{i.title}</strong><p>{i.body}</p></button>)}</div><div className="inbox-detail"><h2>{current.title}</h2><p>{current.body}</p></div></div>}
    </div>
  );
}
