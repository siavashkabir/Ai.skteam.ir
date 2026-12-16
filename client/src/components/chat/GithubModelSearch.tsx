import { useState } from "react";
import { Github, Loader2, Plus, Search } from "lucide-react";
import { authenticatedFetch } from "@/lib/api";
import { saveCustomModel } from "@/lib/localModels";
import { useSessionState } from "@/lib/persistentState";

type Repo = {
  fullName: string;
  label: string;
  description: string;
  stars: number;
  htmlUrl: string;
  defaultBranch: string;
  modelId: string;
  downloadMb: number;
  ramGb: number;
  isMlc: boolean;
};

const TEXT = {
  fa: {
    title: "جستجوی مدل سبک در گیت‌هاب",
    hint: "مخزن‌های MLC / WebLLM و مدل‌های کوچک را پیدا می‌کند. مخزن باید mlc-chat-config.json داشته باشد؛ اگر wasm در مخزن نبود، کتابخانهٔ آمادهٔ WebLLM با همان نام مدل استفاده می‌شود.",
    placeholder: "مثلاً Qwen MLC یا webllm",
    search: "جستجو",
    add: "افزودن به مدل روی دستگاه",
    adding: "در حال بررسی…",
    empty: "مخزنی پیدا نشد.",
    failed: "جستجوی گیت‌هاب انجام نشد؛ کمی بعد دوباره امتحان کن.",
    notMlc: "این مخزن فایل mlc-chat-config.json ندارد و اضافه نشد.",
    added: "به «مدل روی دستگاه» اضافه شد.",
  },
  en: {
    title: "Search light models on GitHub",
    hint: "Finds MLC / WebLLM repositories and small models. The repository needs mlc-chat-config.json; when it has no wasm, a prebuilt WebLLM library with the same model id is used.",
    placeholder: "e.g. Qwen MLC or webllm",
    search: "Search",
    add: "Add to model on this device",
    adding: "Checking…",
    empty: "No repository found.",
    failed: "GitHub search failed; try again shortly.",
    notMlc: "This repository has no mlc-chat-config.json and was not added.",
    added: "Added to “Model on this device”.",
  },
  tr: {
    title: "GitHub'da hafif model ara",
    hint: "MLC / WebLLM depolarını ve küçük modelleri bulur. Depoda mlc-chat-config.json olmalı; wasm yoksa aynı model kimliğine sahip hazır WebLLM kitaplığı kullanılır.",
    placeholder: "örn. Qwen MLC veya webllm",
    search: "Ara",
    add: "Cihazdaki modele ekle",
    adding: "Kontrol ediliyor…",
    empty: "Depo bulunamadı.",
    failed: "GitHub araması başarısız; biraz sonra tekrar dene.",
    notMlc: "Bu depoda mlc-chat-config.json yok; eklenmedi.",
    added: "“Cihazdaki model” bölümüne eklendi.",
  },
} as const;

export default function GithubModelSearch({ language = "fa" }: { language?: "fa" | "en" | "tr" }) {
  const t = TEXT[language];
  const [query, setQuery] = useSessionState<string>("sk-github-model-query", "");
  const [rows, setRows] = useSessionState<Repo[] | null>("sk-github-model-results", null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const search = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const response = await authenticatedFetch(`/api/local-models/github-search?q=${encodeURIComponent(query.trim())}`);
      if (!response.ok) { setError(t.failed); setRows(null); return; }
      const payload = (await response.json()) as { models?: Repo[] };
      setRows(payload.models ?? []);
    } catch {
      setError(t.failed);
      setRows(null);
    } finally {
      setBusy(false);
    }
  };

  const add = async (repo: Repo) => {
    setAdding(repo.fullName);
    setError(null);
    setNotice(null);
    try {
      const response = await authenticatedFetch(`/api/local-models/github-inspect?repo=${encodeURIComponent(repo.fullName)}&branch=${encodeURIComponent(repo.defaultBranch)}`);
      const payload = (await response.json().catch(() => ({}))) as { model?: { id?: string; sourceBase?: string; modelLib?: string }; detail?: string };
      if (!response.ok || !payload.model?.sourceBase) {
        setError(payload.detail === "NOT_MLC_MODEL" ? t.notMlc : t.failed);
        return;
      }
      saveCustomModel({
        id: payload.model.id || repo.modelId,
        label: `${repo.label} · GitHub`,
        downloadMb: repo.downloadMb,
        ramGb: repo.ramGb,
        sourceBase: payload.model.sourceBase,
        modelLib: payload.model.modelLib || undefined,
        custom: true,
      });
      setNotice(t.added);
    } catch {
      setError(t.failed);
    } finally {
      setAdding(null);
    }
  };

  return (
    <div className="github-model-search">
      <div className="card-title-row">
        <div><span className="eyebrow">GitHub</span><strong><Github size={14} /> {t.title}</strong></div>
      </div>
      <p className="local-model-size">{t.hint}</p>
      <div className="local-model-composer">
        <input value={query} onChange={event => setQuery(event.target.value)} placeholder={t.placeholder} aria-label={t.title} onKeyDown={event => { if (event.key === "Enter") void search(); }} />
        <button type="button" disabled={busy} onClick={() => void search()}>
          {busy ? <Loader2 size={14} className="spin" /> : <Search size={14} />} {t.search}
        </button>
      </div>
      {error && <p className="local-model-error" role="alert">{error}</p>}
      {notice && <p className="settings-message" role="status">{notice}</p>}
      {rows && rows.length === 0 && <p className="local-model-size">{t.empty}</p>}
      {rows && rows.length > 0 && (
        <div className="github-model-rows">
          {rows.map(repo => (
            <div className="github-model-row" key={repo.fullName}>
              <div>
                <strong dir="ltr">{repo.fullName}</strong>
                <small>{repo.description || "—"}</small>
                <small>{repo.stars.toLocaleString()} ★ · {repo.downloadMb} MB · {repo.isMlc ? "MLC" : "repo"}</small>
              </div>
              <button type="button" className="local-model-start" disabled={adding !== null} onClick={() => void add(repo)}>
                {adding === repo.fullName ? <Loader2 size={13} className="spin" /> : <Plus size={13} />} {adding === repo.fullName ? t.adding : t.add}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
