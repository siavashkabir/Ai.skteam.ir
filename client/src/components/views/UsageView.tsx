import { useState, useEffect } from "react";
import { Zap, Activity, Clock3, WalletCards, Download, Check, AlertTriangle } from "lucide-react";
import { authenticatedFetch } from "../../lib/api";
import { useUiLanguage } from "../../contexts/LanguageContext";

export default function UsageView() {
  const [balance, setBalance] = useState<number | null>(null);
  const [entries, setEntries] = useState<any[]>([]);
  
  useEffect(() => { void authenticatedFetch("/api/usage").then(async res => { if (res.ok) { const p = await res.json(); setBalance(p.balance); setEntries(p.entries); } }); }, []);

  return (
    <div className="page-view">
      <div className="section-heading"><div><h1>اعتبار و مصرف</h1></div></div>
      <div className="metrics-grid"><div className="metric-card metric-coral"><div className="metric-top"><span>اعتبار</span><Zap size={16} /></div><strong>{balance === null ? "..." : balance}</strong></div></div>
    </div>
  );
}
