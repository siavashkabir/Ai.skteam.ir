import { useEffect, useRef, useState } from "react";
import type { MascotMood } from "@/lib/mascotMood";

type Language = "fa" | "en" | "tr";

const LABELS: Record<Language, Record<MascotMood, string>> = {
  fa: {
    idle: "ربات Ai.Skteam، همراه شما", greeting: "ربات Ai.Skteam، سلام می‌کند", typing: "ربات Ai.Skteam، صدای تایپ",
    thinking: "ربات Ai.Skteam، در حال فکر کردن", ready: "ربات Ai.Skteam، پاسخ آماده است",
    laugh: "ربات Ai.Skteam، می‌خندد", love: "ربات Ai.Skteam، ذوق کرده", shy: "ربات Ai.Skteam، خجالت می‌کشد",
    refuse: "ربات Ai.Skteam، این درخواست را قبول نمی‌کند", hush: "ربات Ai.Skteam، می‌گوید مؤدب باشیم",
    wow: "ربات Ai.Skteam، تعجب کرده", cry: "ربات Ai.Skteam، خطا خورد",
    sleepy: "ربات Ai.Skteam، خواب‌آلود است", unknown: "ربات Ai.Skteam، پاسخ را نمی‌داند",
    awkward: "ربات Ai.Skteam، خندهٔ معذب", error: "ربات Ai.Skteam، خطا", lowcredit: "ربات Ai.Skteam، اعتبار کم",
  },
  en: {
    idle: "Ai.Skteam robot, here with you", greeting: "Ai.Skteam robot, waving hello", typing: "Ai.Skteam robot, typing",
    thinking: "Ai.Skteam robot, thinking", ready: "Ai.Skteam robot, answer is ready",
    laugh: "Ai.Skteam robot, laughing", love: "Ai.Skteam robot, delighted", shy: "Ai.Skteam robot, shy",
    refuse: "Ai.Skteam robot, refusing this request", hush: "Ai.Skteam robot, asking for nice words",
    wow: "Ai.Skteam robot, surprised", cry: "Ai.Skteam robot, an error happened",
    sleepy: "Ai.Skteam robot, sleepy", unknown: "Ai.Skteam robot, does not know",
    awkward: "Ai.Skteam robot, awkward laugh", error: "Ai.Skteam robot, error", lowcredit: "Ai.Skteam robot, low credits",
  },
  tr: {
    idle: "Ai.Skteam robotu, yanınızda", greeting: "Ai.Skteam robotu, merhaba diyor", typing: "Ai.Skteam robotu, yazıyor",
    thinking: "Ai.Skteam robotu, düşünüyor", ready: "Ai.Skteam robotu, yanıt hazır",
    laugh: "Ai.Skteam robotu, gülüyor", love: "Ai.Skteam robotu, çok sevindi", shy: "Ai.Skteam robotu, utandı",
    refuse: "Ai.Skteam robotu, bu isteği kabul etmiyor", hush: "Ai.Skteam robotu, kibar olalım diyor",
    wow: "Ai.Skteam robotu, şaşırdı", cry: "Ai.Skteam robotu, hata oldu",
    sleepy: "Ai.Skteam robotu, uykulu", unknown: "Ai.Skteam robotu, bilmiyor",
    awkward: "Ai.Skteam robotu, mahcup gülüş", error: "Ai.Skteam robotu, hata", lowcredit: "Ai.Skteam robotu, kredi az",
  },
};

const GREETING_MS = 2600;

/** One familiar face for each mood. The bubble is the emoji the panel already uses in text. */
export const MOOD_EMOJI: Record<MascotMood, string> = {
  idle: "🙂", greeting: "👋", typing: "✍️", thinking: "🤔", ready: "😄",
  laugh: "😂", love: "😍", shy: "😳", refuse: "🙅", hush: "🤫", wow: "😮",
  cry: "😢", sleepy: "😴", unknown: "🤷", awkward: "😅", error: "😞", lowcredit: "😴",
};

/**
 * The Ai.Skteam cube robot: a green cube with a white band, sitting behind a table edge.
 * Inline SVG plus CSS keyframes only. Breathing and blinking never stop; one mood changes one
 * part of the drawing. With `prefers-reduced-motion` the drawing stands still.
 */
export default function ChatMascot({
  mood = "idle",
  language = "fa",
  greetKey,
  serverMood,
}: {
  mood?: MascotMood;
  language?: Language;
  /** Change this value to make the robot greet again (when the chat opens). */
  greetKey?: string | number;
  /** An optional mood from the server for a sensitive answer. It wins over local guesses. */
  serverMood?: MascotMood | null;
}) {
  const [greeting, setGreeting] = useState(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setGreeting(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setGreeting(false), GREETING_MS);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [greetKey]);

  const state: MascotMood = serverMood ?? (greeting && mood === "idle" ? "greeting" : mood);
  // A wait longer than a few seconds turns into a yawn and a stretch, then a sleepy face.
  const [longWait, setLongWait] = useState(false);
  useEffect(() => {
    if (state !== "thinking") { setLongWait(false); return; }
    const wait = setTimeout(() => setLongWait(true), 6000);
    return () => clearTimeout(wait);
  }, [state]);

  return (
    <span className={`sk-mascot mood-${state}${longWait ? " is-long" : ""}`} role="img" aria-label={LABELS[language][state]} title={LABELS[language][state]}>
      <span className="sk-mascot-bubble" aria-hidden="true">{MOOD_EMOJI[state]}</span>
      <svg viewBox="0 0 120 92" aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id="sk-mascot-body" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#5fe0a4" />
            <stop offset="100%" stopColor="#23a06a" />
          </linearGradient>
          <clipPath id="sk-mascot-frame"><rect x="22" y="14" width="76" height="60" rx="16" /></clipPath>
        </defs>

        {/* table edge: the robot sits behind this line */}
        <g className="sk-mascot-table">
          <path d="M4 74h112" stroke="#2f6f57" strokeWidth="3" strokeLinecap="round" />
          <path d="M4 74h112" stroke="#8ff0bd" strokeWidth="1" strokeLinecap="round" opacity="0.5" transform="translate(0 -2)" />
        </g>

        <g className="sk-mascot-body">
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

          <g clipPath="url(#sk-mascot-frame)">
            <circle className="sk-mascot-blush" cx="34" cy="45" r="6" fill="#ff9aa8" />
            <circle className="sk-mascot-blush" cx="86" cy="45" r="6" fill="#ff9aa8" />
          </g>

          <rect x="22" y="52" width="76" height="13" fill="#ffffff" opacity="0.92" />
          <rect x="22" y="52" width="76" height="13" fill="none" stroke="#cfe9dd" strokeWidth="1" />

          <path d="M60 14V6" stroke="#1c7f56" strokeWidth="2.4" strokeLinecap="round" />
          <circle className="sk-mascot-bulb" cx="60" cy="4.4" r="3.2" fill="#ffd166" />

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
            <ellipse className="sk-mascot-open-mouth" cx="60" cy="45" rx="6" ry="4" fill="#0d2b20" />
            <ellipse className="sk-mascot-tear" cx="40" cy="44" rx="2.4" ry="3.2" fill="#8fd8ff" />
          </g>

          <text className="sk-mascot-z" x="96" y="20" fontSize="11" fill="#e7f8ef" textAnchor="middle">z</text>
          <text className="sk-mascot-heart" x="98" y="22" fontSize="11" fill="#ff9aa8" textAnchor="middle">♥</text>
        </g>
      </svg>
    </span>
  );
}
