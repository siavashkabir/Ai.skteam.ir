import { useEffect, useState } from "react";
import { Plus, RefreshCw, ShieldCheck, Users } from "lucide-react";
import { authenticatedFetch } from "@/lib/api";

type Team = {
  id: string;
  name: string;
  slug: string;
  status: string;
  monthly_credit_limit: number | null;
};

export default function TeamPanel({ language = "fa" }: { language?: "fa" | "en" | "tr" }) {
  const [teams, setTeams] = useState<Team[]>([]);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  const t = (fa: string, en: string, tr: string) => (language === "en" ? en : language === "tr" ? tr : fa);

  async function load() {
    const response = await authenticatedFetch("/api/teams");
    if (!response.ok) return;
    const payload = (await response.json()) as { teams: Team[] };
    setTeams(payload.teams ?? []);
  }

  useEffect(() => {
    void load();
  }, []);

  async function create() {
    if (!name.trim()) return;
    setBusy(true);
    setNotice("");
    try {
      const response = await authenticatedFetch("/api/teams", {
        method: "POST",
        body: JSON.stringify({ name: name.trim() }),
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setNotice(payload.error ?? "TEAM_CREATE_FAILED");
        return;
      }
      setName("");
      await load();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="sk-team-panel">
      <div className="sk-team-head">
        <span>
          <Users size={18} />
          {t("حساب‌های تیمی", "Team accounts", "Takım hesapları")}
        </span>
        <button onClick={() => void load()}>
          <RefreshCw size={13} />
        </button>
      </div>

      <div className="sk-team-create">
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder={t("نام تیم", "Team name", "Takım adı")}
        />
        <button className="sk-primary" disabled={busy || !name.trim()} onClick={() => void create()}>
          {busy ? <RefreshCw size={14} className="spin" /> : <Plus size={14} />}
          {t("ساخت تیم", "Create team", "Takım oluştur")}
        </button>
      </div>

      {notice && <div className="sk-billing-notice">{notice}</div>}

      <div className="sk-team-grid">
        {teams.map((team) => (
          <article key={team.id}>
            <span>
              <ShieldCheck size={17} />
            </span>
            <div>
              <strong>{team.name}</strong>
              <small>{team.slug}</small>
            </div>
            <small>{team.status}</small>
          </article>
        ))}
      </div>
    </section>
  );
}
