import type { MascotMood } from "@/lib/mascotMood";

type Language = "fa" | "en" | "tr";

const LABELS: Record<Language, Record<MascotMood, string>> = {
  fa: { idle: "همراه شما", curious: "در حال فکر کردن", happy: "پاسخ آماده شد", sad: "یک خطا رخ داد", surprised: "درخواست کوتاه یا نامفهوم" },
  en: { idle: "Here with you", curious: "Thinking", happy: "Answer is ready", sad: "Something failed", surprised: "Short or unclear request" },
  tr: { idle: "Yanınızda", curious: "Düşünüyor", happy: "Yanıt hazır", sad: "Bir hata oldu", surprised: "Kısa veya belirsiz istek" },
};

/**
 * A small SVG mascot above the chat. One inline drawing, no images and no animation loop, so it
 * stays light on a phone. The face changes only when a real chat event changes the mood.
 */
export default function ChatMascot({ mood = "idle", language = "fa" }: { mood?: MascotMood; language?: Language }) {
  const eyes = mood === "sad"
    ? <><path d="M22 30l8 4" /><path d="M46 30l-8 4" /></>
    : mood === "happy"
      ? <><path d="M22 30q4-5 8 0" /><path d="M38 30q4-5 8 0" /></>
      : mood === "surprised"
        ? <><circle cx="26" cy="31" r="3.4" /><circle cx="42" cy="31" r="3.4" /></>
        : <><circle cx="26" cy="31" r="2.6" /><circle cx="42" cy="31" r="2.6" /></>;
  const mouth = mood === "happy"
    ? <path d="M26 42q8 7 16 0" />
    : mood === "sad"
      ? <path d="M26 45q8-6 16 0" />
      : mood === "surprised"
        ? <circle cx="34" cy="44" r="3.2" />
        : mood === "curious"
          ? <path d="M28 44q6 3 12-1" />
          : <path d="M28 44q6 3 12 0" />;
  return (
    <span className={`skc-mascot mood-${mood}`} role="img" aria-label={LABELS[language][mood]} title={LABELS[language][mood]}>
      <svg viewBox="0 0 68 60" width="44" height="39" aria-hidden="true">
        <ellipse cx="34" cy="58" rx="17" ry="2.4" fill="currentColor" opacity="0.14" />
        <path d="M15 22c0-9 8.6-16 19-16s19 7 19 16v10c0 9-8.6 15-19 15s-19-6-19-15z" fill="currentColor" opacity="0.16" />
        <path d="M15 22c0-9 8.6-16 19-16s19 7 19 16v10c0 9-8.6 15-19 15s-19-6-19-15z" fill="none" stroke="currentColor" strokeWidth="2.2" />
        <path d="M34 6v-3" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
        <circle cx="34" cy="2" r="2" fill="currentColor" />
        <g fill="currentColor" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" fillOpacity="1">
          {eyes}
        </g>
        <g fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">{mouth}</g>
      </svg>
    </span>
  );
}
