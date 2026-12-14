/**
 * The Ai.Skteam robot as a small avatar: the white head with the dark visor, two glowing blue eyes
 * and a smile, in a round frame.
 *
 * One drawing for every place the panel needs a face without a real picture: the header, the
 * side bar, the chat, the studio and the loading card. A member's own picture always wins.
 * Inline SVG only, so it costs no request and no image file.
 */
export default function RobotAvatar({ size = 40, className = "", label = "ربات Ai.Skteam" }: {
  size?: number;
  className?: string;
  label?: string;
}) {
  return (
    <span className={`sk-robot-avatar${className ? ` ${className}` : ""}`} style={{ width: size, height: size }} role="img" aria-label={label}>
      <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id="sk-robot-avatar-shell" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="100%" stopColor="#c6d1df" />
          </linearGradient>
          <radialGradient id="sk-robot-avatar-eye" cx="50%" cy="45%" r="55%">
            <stop offset="0%" stopColor="#dcffff" />
            <stop offset="60%" stopColor="#6ff2ff" />
            <stop offset="100%" stopColor="#1fb6e8" />
          </radialGradient>
          <filter id="sk-robot-avatar-glow" x="-60%" y="-60%" width="220%" height="220%">
            <feGaussianBlur stdDeviation="1.3" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        <circle cx="32" cy="32" r="31" fill="#0b1220" />
        <rect x="11" y="20" width="42" height="26" rx="13" fill="url(#sk-robot-avatar-shell)" stroke="#9eabbb" strokeWidth="1.4" />
        <rect x="16" y="25" width="32" height="15" rx="7.5" fill="#080f19" />
        <circle cx="25.5" cy="32.5" r="4.4" fill="url(#sk-robot-avatar-eye)" filter="url(#sk-robot-avatar-glow)" />
        <circle cx="38.5" cy="32.5" r="4.4" fill="url(#sk-robot-avatar-eye)" filter="url(#sk-robot-avatar-glow)" />
        <path d="M27 43q5 4 10 0" stroke="#0f1724" strokeWidth="2.2" fill="none" strokeLinecap="round" />
        <rect x="6" y="28" width="5" height="9" rx="2.5" fill="#d7e0ec" stroke="#9eabbb" strokeWidth="1.1" />
        <rect x="53" y="28" width="5" height="9" rx="2.5" fill="#d7e0ec" stroke="#9eabbb" strokeWidth="1.1" />
      </svg>
    </span>
  );
}
