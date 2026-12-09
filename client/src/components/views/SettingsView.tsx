import { useUiLanguage } from "../../contexts/LanguageContext";
import { Languages, Bot, GitBranch, Check } from "lucide-react";
import { tr } from "../../lib/i18n";

export default function SettingsView({ language, onLanguageChange }: { language: any, onLanguageChange: any }) {
  return (
    <div className="page-view">
      <div className="section-heading"><div><h1>تنظیمات</h1></div></div>
      <div className="settings-panel"><h2>زبان رابط</h2><div className="language-options">
        {(['fa', 'en', 'tr'] as const).map(l => <button key={l} className={language === l ? "selected" : ""} onClick={() => onLanguageChange(l)}>{l === 'fa' ? 'فارسی' : l === 'en' ? 'English' : 'Türkçe'}{language === l && <Check size={15} />}</button>)}
      </div></div>
    </div>
  );
}
