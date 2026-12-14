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

/**
 * The Ai.Skteam robot: a white robot with a dark visor, two glowing blue eyes and a smile,
 * sitting behind a desk with a tablet. Inline SVG plus CSS keyframes only.
 *
 * Every mood lives on this face: the eyes, the mouth, the brows and the arms change. There is no
 * emoji and no bubble next to the head. Breathing and blinking never stop; with
 * `prefers-reduced-motion` the drawing stands still.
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
  // A wait longer than a few seconds turns into a stretch and then a sleepy face.
  const [longWait, setLongWait] = useState(false);
  useEffect(() => {
    if (state !== "thinking") { setLongWait(false); return; }
    const wait = setTimeout(() => setLongWait(true), 6000);
    return () => clearTimeout(wait);
  }, [state]);

  return (
    <span className={`sk-mascot mood-${state}${longWait ? " is-long" : ""}`} role="img" aria-label={LABELS[language][state]} title={LABELS[language][state]}>
      <svg viewBox="0 0 120 92" aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id="sk-mascot-shell" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="55%" stopColor="#eef2f8" />
            <stop offset="100%" stopColor="#c9d4e2" />
          </linearGradient>
          <linearGradient id="sk-mascot-body" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#f7faff" />
            <stop offset="100%" stopColor="#c2cddb" />
          </linearGradient>
          <radialGradient id="sk-mascot-eye" cx="50%" cy="45%" r="55%">
            <stop offset="0%" stopColor="#d9ffff" />
            <stop offset="55%" stopColor="#6ff2ff" />
            <stop offset="100%" stopColor="#1fb6e8" />
          </radialGradient>
          <clipPath id="sk-mascot-visor"><rect x="32" y="22" width="56" height="23" rx="11" /></clipPath>
          <filter id="sk-mascot-glow" x="-60%" y="-60%" width="220%" height="220%">
            <feGaussianBlur stdDeviation="1.6" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Desk edge and the tablet the robot works on. */}
        <g className="sk-mascot-table">
          <rect x="30" y="68" width="60" height="15" rx="4" fill="#182231" stroke="#7fd8ff" strokeOpacity="0.55" />
          <rect x="34" y="71" width="52" height="9" rx="2" fill="#0e1724" />
          <circle className="sk-mascot-table-dot" cx="48" cy="75.5" r="2.6" fill="#6ff2ff" opacity="0.85" />
          <circle cx="60" cy="75.5" r="2.6" fill="#2d3a4d" />
          <circle cx="72" cy="75.5" r="2.6" fill="#2d3a4d" />
          <path d="M4 84h112" stroke="#7c8a9c" strokeWidth="3" strokeLinecap="round" />
        </g>

        <g className="sk-mascot-body">
          {/* Shoulders and arms behind the desk. */}
          <g className="sk-mascot-arm sk-mascot-arm-left">
            <rect x="6" y="52" width="13" height="28" rx="6.5" fill="url(#sk-mascot-body)" stroke="#aab6c6" strokeWidth="1.4" />
            <circle cx="12.5" cy="72" r="6" fill="#e6ecf5" stroke="#aab6c6" strokeWidth="1.2" />
          </g>
          <g className="sk-mascot-arm sk-mascot-arm-right">
            <rect x="101" y="52" width="13" height="28" rx="6.5" fill="url(#sk-mascot-body)" stroke="#aab6c6" strokeWidth="1.4" />
            <circle cx="107.5" cy="72" r="6" fill="#e6ecf5" stroke="#aab6c6" strokeWidth="1.2" />
          </g>
          <path d="M30 82c0-14 8-24 30-24s30 10 30 24z" fill="url(#sk-mascot-body)" stroke="#aab6c6" strokeWidth="1.6" />
          <rect x="52" y="56" width="16" height="9" rx="4" fill="#0f1724" />

          {/* Ears. */}
          <rect x="17" y="26" width="10" height="15" rx="5" fill="#d7e0ec" stroke="#9eabbb" strokeWidth="1.4" />
          <rect x="93" y="26" width="10" height="15" rx="5" fill="#d7e0ec" stroke="#9eabbb" strokeWidth="1.4" />

          {/* Head. */}
          <path d="M28 32c0-13 14-21 32-21s32 8 32 21v8c0 9-12 14-32 14s-32-5-32-14z" fill="url(#sk-mascot-shell)" stroke="#aab6c6" strokeWidth="1.6" />

          {/* Dark visor with two glowing blue eyes. */}
          <rect x="32" y="22" width="56" height="23" rx="11" fill="#0b1220" />
          <g clipPath="url(#sk-mascot-visor)">
            <circle className="sk-mascot-blush" cx="38" cy="40" r="5.4" fill="#ff9aa8" opacity="0.9" />
            <circle className="sk-mascot-blush" cx="82" cy="40" r="5.4" fill="#ff9aa8" opacity="0.9" />
          </g>

          <g className="sk-mascot-face">
            <g className="sk-mascot-eyes">
              <g className="sk-mascot-eye">
                <circle cx="49" cy="33" r="6.4" fill="url(#sk-mascot-eye)" filter="url(#sk-mascot-glow)" />
              </g>
              <g className="sk-mascot-eye">
                <circle cx="73" cy="33" r="6.4" fill="url(#sk-mascot-eye)" filter="url(#sk-mascot-glow)" />
              </g>
            </g>
            {/* Happy eyes: two arcs, shown in the laugh mood. */}
            <g className="sk-mascot-eye-happy" fill="none" stroke="#6ff2ff" strokeWidth="2.6" strokeLinecap="round">
              <path d="M43 35q6-7 12 0" />
              <path d="M67 35q6-7 12 0" />
            </g>
            <g className="sk-mascot-brows" stroke="#8fa0b4" strokeWidth="2.2" strokeLinecap="round">
              <path d="M41 23h14" />
              <path d="M67 23h14" />
            </g>
          </g>

          {/* Smile, plus the alternative mouths each mood shows. */}
          <path className="sk-mascot-mouth" d="M53 41q7 5 14 0" stroke="#0f1724" strokeWidth="2.4" fill="none" strokeLinecap="round" />
          <ellipse className="sk-mascot-open-mouth" cx="60" cy="42" rx="5.6" ry="4" fill="#0f1724" />
          <path className="sk-mascot-mouth-flat" d="M55 42h10" stroke="#0f1724" strokeWidth="2.4" fill="none" strokeLinecap="round" />
          <path className="sk-mascot-mouth-sad" d="M53 44q7-5 14 0" stroke="#0f1724" strokeWidth="2.4" fill="none" strokeLinecap="round" />
          <ellipse className="sk-mascot-tear" cx="44" cy="42" rx="2.2" ry="3" fill="#8fd8ff" />

          <text className="sk-mascot-z" x="99" y="18" fontSize="11" fill="#cfe3f3" textAnchor="middle">z</text>
        </g>
      </svg>
    </span>
  );
}
