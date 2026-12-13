/**
 * The Ai.Skteam robot as a small avatar: the green cube with the white band, in a round frame.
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
          <linearGradient id="sk-robot-avatar-body" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#5fe0a4" />
            <stop offset="100%" stopColor="#23a06a" />
          </linearGradient>
        </defs>
        <circle cx="32" cy="32" r="31" fill="#0d2b20" />
        <path d="M32 15V9" stroke="#8ff0bd" strokeWidth="2.4" strokeLinecap="round" />
        <circle cx="32" cy="7.4" r="2.8" fill="#ffd166" />
        <rect x="11" y="17" width="42" height="36" rx="11" fill="url(#sk-robot-avatar-body)" stroke="#1c7f56" strokeWidth="2" />
        <rect x="11" y="37" width="42" height="16" rx="0" fill="#ffffff" opacity="0.92" />
        <rect x="11" y="37" width="42" height="16" fill="none" stroke="#cfe9dd" strokeWidth="1" />
        <ellipse cx="24" cy="29" rx="3.6" ry="4.4" fill="#0d2b20" />
        <ellipse cx="40" cy="29" rx="3.6" ry="4.4" fill="#0d2b20" />
        <circle cx="25.3" cy="27.4" r="1.2" fill="#ffffff" />
        <circle cx="41.3" cy="27.4" r="1.2" fill="#ffffff" />
        <path d="M26 45q6 4 12 0" stroke="#0d2b20" strokeWidth="2.4" fill="none" strokeLinecap="round" />
      </svg>
    </span>
  );
}
