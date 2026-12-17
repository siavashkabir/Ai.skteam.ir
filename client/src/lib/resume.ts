/** One place that fires when the page comes back from a tab switch, phone menu or bfcache. */
export const APP_RESUME_EVENT = "sk-app-resume";

/**
 * Subscribes to every way a browser or Android WebView tells us the page is back.
 * A short debounce stops one return from firing visibility, focus and pageshow twice.
 */
export function onAppResume(handler: () => void): () => void {
  if (typeof window === "undefined" || typeof document === "undefined") return () => {};
  let last = 0;
  const fire = () => {
    const now = Date.now();
    if (now - last < 150) return;
    last = now;
    try { window.dispatchEvent(new Event(APP_RESUME_EVENT)); } catch { /* old browser */ }
    handler();
  };
  const onVisible = () => {
    if (typeof document.visibilityState !== "string" || document.visibilityState === "visible") fire();
  };
  document.addEventListener("visibilitychange", onVisible);
  document.addEventListener("resume", fire);
  window.addEventListener("focus", onVisible);
  window.addEventListener("pageshow", fire);
  return () => {
    document.removeEventListener("visibilitychange", onVisible);
    document.removeEventListener("resume", fire);
    window.removeEventListener("focus", onVisible);
    window.removeEventListener("pageshow", fire);
  };
}
