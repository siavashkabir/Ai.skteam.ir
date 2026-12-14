import { useEffect, useState } from "react";
import { prefersReducedMotion, takeChars } from "@/lib/typewriter";

/**
 * One short brand line, typed letter by letter, with a blinking caret.
 * It is used on the sign-in page and while the panel checks the session. Reduced motion shows the
 * full line at once.
 */
export default function BrandTypeLine({ text = "دستیار هوشمند SK Team", speedMs = 55 }: { text?: string; speedMs?: number }) {
  const [shown, setShown] = useState(() => (prefersReducedMotion() ? text : ""));
  useEffect(() => {
    if (prefersReducedMotion()) { setShown(text); return; }
    setShown("");
    let index = 0;
    const timer = window.setInterval(() => {
      index += 1;
      setShown(takeChars(text, index));
      if (index >= Array.from(text).length) window.clearInterval(timer);
    }, speedMs);
    return () => window.clearInterval(timer);
  }, [speedMs, text]);
  const done = shown.length >= Array.from(text).length;
  return (
    <p className="brand-type-line" dir="auto" aria-label={text}>
      <span>{shown}</span>
      <span className={`brand-caret${done ? " is-idle" : ""}`} aria-hidden="true" />
    </p>
  );
}
