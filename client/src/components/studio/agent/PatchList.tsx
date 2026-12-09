import { useCallback, useEffect, useState } from "react";
import { FileDiff, RefreshCw } from "lucide-react";
import { authenticatedFetch } from "@/lib/api";
import PatchCard, { type AgentPatch } from "./PatchCard";

export default function PatchList({
  runId,
  language = "fa",
}: {
  runId: string | null;
  language?: "fa" | "en" | "tr";
}) {
  const [patches, setPatches] = useState<AgentPatch[]>([]);
  const [loading, setLoading] = useState(false);

  const t = (fa: string, en: string, tr: string) => (language === "en" ? en : language === "tr" ? tr : fa);

  const load = useCallback(async () => {
    if (!runId) {
      setPatches([]);
      return;
    }
    setLoading(true);
    try {
      const response = await authenticatedFetch(`/api/runs/${runId}/patches`);
      if (!response.ok) return;
      const payload = (await response.json()) as { patches: AgentPatch[] };
      setPatches(payload.patches ?? []);
    } finally {
      setLoading(false);
    }
  }, [runId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!runId) return null;

  return (
    <section className="sk-patch-list">
      <div className="sk-patch-list-title">
        <span>
          <FileDiff size={16} />
          {t("Patchهای پیشنهادی", "Proposed patches", "Önerilen yamalar")}
        </span>
        <button onClick={() => void load()} disabled={loading}>
          <RefreshCw size={13} className={loading ? "spin" : ""} />
        </button>
      </div>

      {!loading && patches.length === 0 && (
        <div className="sk-empty">
          <span>
            {t(
              "هنوز Patch پیشنهادی ساخته نشده است.",
              "No patch has been proposed yet.",
              "Henüz bir yama önerilmedi.",
            )}
          </span>
        </div>
      )}

      {patches.map((patch) => (
        <PatchCard key={patch.id} patch={patch} language={language} onChanged={() => void load()} />
      ))}
    </section>
  );
}
