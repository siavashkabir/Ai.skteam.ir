import { useState } from "react";
import { Sparkles } from "lucide-react";
import type { JobState } from "@/types/studio";

export interface MediaField {
  name: string;
  label: string;
  type: "text" | "textarea" | "number" | "select";
  options?: Array<{ value: string; label: string }>;
  placeholder?: string;
}

interface Props {
  title: string;
  intro: string;
  fields: MediaField[];
  submitLabel: string;
  endpoint: string;
  disabledNote: string;
}

export function MediaModeBase({ title, intro, fields, submitLabel, endpoint, disabledNote }: Props) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [state, setState] = useState<JobState>("idle");
  const [note, setNote] = useState("");

  const submit = async () => {
    setState("queued");
    setNote("");
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
        credentials: "include",
      });
      if (res.status === 501 || res.status === 503) {
        setState("idle");
        setNote(disabledNote);
        return;
      }
      setState(res.ok ? "running" : "failed");
    } catch {
      setState("failed");
    }
  };

  return (
    <div style={{ padding: "8px 0" }}>
      <div style={{ marginBottom: 20 }}>
        <strong style={{ color: "var(--sk-text)", fontSize: 16 }}>{title}</strong>
        <p style={{ color: "var(--sk-text-dim)", fontSize: 13, marginTop: 6 }}>{intro}</p>
      </div>
      <div style={{ display: "grid", gap: 12, maxWidth: 560 }}>
        {fields.map((f) => (
          <div className="sk-studio-field" key={f.name}>
            <label>{f.label}</label>
            {f.type === "textarea" ? (
              <textarea rows={3} placeholder={f.placeholder ?? ""} value={values[f.name] ?? ""}
                onChange={(e) => setValues({ ...values, [f.name]: e.target.value })} />
            ) : f.type === "select" ? (
              <select value={values[f.name] ?? ""}
                onChange={(e) => setValues({ ...values, [f.name]: e.target.value })}>
                <option value="">—</option>
                {f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            ) : (
              <input type={f.type} placeholder={f.placeholder ?? ""} value={values[f.name] ?? ""}
                onChange={(e) => setValues({ ...values, [f.name]: e.target.value })} />
            )}
          </div>
        ))}
        <button className="sk-primary" data-sk-primary style={{ padding: "10px 20px", width: "fit-content" }}
          onClick={() => void submit()}>
          <Sparkles size={15} style={{ verticalAlign: "-2px", marginInlineEnd: 6 }} />
          {submitLabel}
        </button>
        {state !== "idle" && (
          <div className="sk-job-row">
            <span style={{ fontSize: 13 }}>وضعیت: {state}</span>
          </div>
        )}
        {note && <div className="sk-badge-pending">{note}</div>}
      </div>
    </div>
  );
}
