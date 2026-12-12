import { useEffect, useRef, useState } from "react";
import type { MascotMood } from "@/lib/mascotMood";

type Language = "fa" | "en" | "tr";

const LABELS: Record<Language, Record<MascotMood, string>> = {
  fa: {
    idle: "ربات SK، همراه شما",
    greeting: "ربات SK، در حال سلام کردن",
    typing: "ربات SK، در حال تایپ",
    thinking: "ربات SK، در حال فکر کردن",
    ready: "ربات SK، پاسخ آماده است",
    error: "ربات SK، یک خطا رخ داد",
    lowcredit: "ربات SK، اعتبار کم است",
    unknown: "ربات SK، پاسخ را نمی‌داند",
  },
  en: {
    idle: "SK robot, here with you",
    greeting: "SK robot, waving hello",
    typing: "SK robot, typing",
    thinking: "SK robot, thinking",
    ready: "SK robot, answer is ready",
    error: "SK robot, something failed",
    lowcredit: "SK robot, credits are low",
    unknown: "SK robot, does not know",
  },
  tr: {
    idle: "SK robotu, yanınızda",
    greeting: "SK robotu, merhaba diyor",
    typing: "SK robotu, yazıyor",
    thinking: "SK robotu, düşünüyor",
    ready: "SK robotu, yanıt hazır",
    error: "SK robotu, bir hata oldu",
    lowcredit: "SK robotu, kredi az",
    unknown: "SK robotu, bilmiyor",
  },
};

const GREETING_MS = 2600;

/**
 * The SK cube robot: a green cube with a white band, sitting behind a table edge.
 *
 * Everything is inline SVG plus CSS keyframes. There is no video, no image and no animation
 * library. Breathing and blinking run all the time; the mood only changes one part (an arm, the
 * head, the eyes, the mouth). With `prefers-reduced-motion` the drawing stands still.
 */
export default function ChatMascot({
  mood = "idle",
  language = "fa",
  greetKey,
}: {
  mood?: MascotMood;
  language?: Language;
  /** Change this value to make the robot greet again (for example when the chat opens). */
  greetKey?: string | number;
}) {
  const [greeting, setGreeting] = useState(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setGreeting(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setGreeting(false), GREETING_MS);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [greetKey]);

  // A real chat event wins over the short greeting, except while the robot is already waving.
  const state: MascotMood = greeting && mood === "idle" ? "greeting" : mood;

  return (
    <span className={`sk-mascot mood-${state}`} role="img" aria-label={LABELS[language][state]} title={LABELS[language][state]}>
      <svg viewBox="0 0 120 92" aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id="sk-mascot-body" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#5fe0a4" />
            <stop offset="100%" stopColor="#23a06a" />
          </linearGradient>
        </defs>

        {/* table edge: the robot sits behind this line */}
        <g className="sk-mascot-table">
          <path d="M4 74h112" stroke="#2f6f57" strokeWidth="3" strokeLinecap="round" />
          <path d="M4 74h112" stroke="#8ff0bd" strokeWidth="1" strokeLinecap="round" opacity="0.5" transform="translate(0 -2)" />
        </g>

        {/* the cube: breathing and head nod live here */}
        <g className="sk-mascot-body">
          {/* arms: they stay above the table line */}
          <g className="sk-mascot-arm sk-mascot-arm-left">
            <rect x="14" y="46" width="11" height="22" rx="5.5" fill="#2bbd7d" />
            <circle cx="19.5" cy="66" r="6" fill="#8ff0bd" />
          </g>
          <g className="sk-mascot-arm sk-mascot-arm-right">
            <rect x="95" y="46" width="11" height="22" rx="5.5" fill="#2bbd7d" />
            <circle cx="100.5" cy="66" r="6" fill="#8ff0bd" />
          </g>

          <rect x="22" y="14" width="76" height="60" rx="16" fill="url(#sk-mascot-body)" />
          <rect x="22" y="14" width="76" height="60" rx="16" fill="none" stroke="#1c7f56" strokeWidth="2" />

          {/* the white band across the cube */}
          <rect x="22" y="52" width="76" height="13" fill="#ffffff" opacity="0.92" />
          <rect x="22" y="52" width="76" height="13" fill="none" stroke="#cfe9dd" strokeWidth="1" />

          {/* antenna */}
          <path d="M60 14V6" stroke="#1c7f56" strokeWidth="2.4" strokeLinecap="round" />
          <circle className="sk-mascot-bulb" cx="60" cy="4.4" r="3.2" fill="#ffd166" />

          {/* face */}
          <g className="sk-mascot-face">
            <g className="sk-mascot-eyes">
              <g className="sk-mascot-eye">
                <ellipse cx="45" cy="36" rx="6" ry="7" fill="#0d2b20" />
                <circle cx="47" cy="33.4" r="1.9" fill="#ffffff" />
              </g>
              <g className="sk-mascot-eye">
                <ellipse cx="75" cy="36" rx="6" ry="7" fill="#0d2b20" />
                <circle cx="77" cy="33.4" r="1.9" fill="#ffffff" />
              </g>
            </g>
            <g className="sk-mascot-brows">
              <path d="M38 27h13" stroke="#0d2b20" strokeWidth="2.2" strokeLinecap="round" />
              <path d="M69 27h13" stroke="#0d2b20" strokeWidth="2.2" strokeLinecap="round" />
            </g>
            <path className="sk-mascot-mouth" d="M52 44q8 5 16 0" stroke="#0d2b20" strokeWidth="2.4" fill="none" strokeLinecap="round" />
          </g>

          {/* low-credit: a small sleeper mark */}
          <text className="sk-mascot-z" x="96" y="20" fontSize="11" fill="#e7f8ef" textAnchor="middle">z</text>
        </g>
      </svg>
    </span>
  );
}
