import { useState } from "react";
import { LayoutDashboard, ServerCog, Database, SlidersHorizontal, ShieldCheck, Bot, Wand2, Music2, Users } from "lucide-react";
import { useUiLanguage } from "../../contexts/LanguageContext";

export default function AdminView() {
  const language = useUiLanguage();
  const [tab, setTab] = useState("overview");
  const tabs = [{ id: "overview", icon: LayoutDashboard, label: "نمای کلی" }, { id: "models", icon: ServerCog, label: "مدل‌ها" }, { id: "catalog", icon: Database, label: "کاتالوگ" }];

  return (
    <div className="page-view admin-view">
      <div className="section-heading"><div><h1>پنل مدیریت</h1></div></div>
      <div className="admin-tabs">{tabs.map(t => <button className={tab === t.id ? "active" : ""} onClick={() => setTab(t.id)} key={t.id}><t.icon size={16} />{t.label}</button>)}</div>
      <div className="admin-panel" style={{ padding: 20 }}>
        <h2>پنل مدیریت در حال بازسازی...</h2>
        <p>کدهای کامل پنل در سند بعدی Fable اعمال خواهد شد.</p>
      </div>
    </div>
  );
}
