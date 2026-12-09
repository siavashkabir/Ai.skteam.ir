import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Clock3, RefreshCw, Sparkles, XCircle } from "lucide-react";
import { authenticatedFetch } from "@/lib/api";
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

type MediaJob = {
  id: string;
  status: string;
  progress: number;
  error: string | null;
};

export function MediaModeBase({
  title,
  intro,
  fields,
  submitLabel,
  endpoint,
  disabledNote,
}: Props) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [state, setState] = useState<JobState>("idle");
  const [note, setNote] = useState("");
  const [job, setJob] = useState<MediaJob | null>(null);

  const refresh = useCallback(async () => {
    if (!job?.id) return;
    const response = await authenticatedFetch(`/api/media/jobs/${job.id}`);
    if (!response.ok) return;
    const payload = (await response.json()) as { job: MediaJob };
    setJob(payload.job);

    if (payload.job.status === "succeeded") {
      setState("succeeded");
    } else if (["failed", "cancelled"].includes(payload.job.status)) {
      setState("failed");
      setNote(payload.job.error ?? payload.job.status);
    } else if (payload.job.status === "running") {
      setState("running");
    } else {
      setState("queued");
    }
  }, [job?.id]);

  useEffect(() => {
    if (!job?.id) return;
    if (["succeeded", "failed", "cancelled"].includes(job.status)) return;
    const timer = window.setInterval(() => void refresh(), 2500);
    return () => window.clearInterval(timer);
  }, [job?.id, job?.status, refresh]);

  const submit = async () => {
    setState("queued");
    setNote("");
    try {
      const response = await authenticatedFetch(endpoint, {
        method: "POST",
        body: JSON.stringify({ ...values, idempotencyKey: crypto.randomUUID() }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        job?: MediaJob;
        error?: string;
      };

      if (response.status === 501 || response.status === 503) {
        setState("idle");
        setNote(disabledNote);
        return;
      }
      if (!response.ok || !payload.job) {
        setState("failed");
        setNote(payload.error ?? "MEDIA_JOB_CREATE_FAILED");
        return;
      }

      setJob(payload.job);
      setState("queued");
    } catch {
      setState("failed");
      setNote("NETWORK_ERROR");
    }
  };

  const StateIcon =
    state === "succeeded" ? CheckCircle2 : state === "failed" ? XCircle : state === "running" ? RefreshCw : Clock3;

  return (
    <div className="sk-media-mode">
      <div className="sk-media-mode-head">
        <strong>{title}</strong>
        <p>{intro}</p>
      </div>

      <div className="sk-media-mode-form">
        {fields.map((field) => (
          <div className="sk-studio-field" key={field.name}>
            <label>{field.label}</label>
            {field.type === "textarea" ? (
              <textarea
                rows={4}
                placeholder={field.placeholder ?? ""}
                value={values[field.name] ?? ""}
                onChange={(event) => setValues({ ...values, [field.name]: event.target.value })}
              />
            ) : field.type === "select" ? (
              <select
                value={values[field.name] ?? ""}
                onChange={(event) => setValues({ ...values, [field.name]: event.target.value })}
              >
                <option value="">—</option>
                {field.options?.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type={field.type}
                placeholder={field.placeholder ?? ""}
                value={values[field.name] ?? ""}
                onChange={(event) => setValues({ ...values, [field.name]: event.target.value })}
              />
            )}
          </div>
        ))}

        <button
          className="sk-primary"
          disabled={state === "queued" || state === "running"}
          onClick={() => void submit()}
        >
          <Sparkles size={15} />
          {submitLabel}
        </button>

        {state !== "idle" && (
          <div className={`sk-media-progress is-${state}`}>
            <StateIcon size={15} className={state === "running" ? "spin" : ""} />
            <span>{state}</span>
            <progress max={100} value={job?.progress ?? 0} />
            {job && (
              <button onClick={() => void refresh()}>
                <RefreshCw size={13} />
              </button>
            )}
          </div>
        )}

        {note && <div className="sk-badge-pending">{note}</div>}
      </div>
    </div>
  );
}
