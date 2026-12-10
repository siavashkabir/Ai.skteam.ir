import { useEffect, useRef } from "react";
import { isNativeApp } from "../lib/platform";

/**
 * Android back button. The handler returns true when it used the press
 * (a dialog was open). Otherwise the app goes back, or exits on the first screen.
 */
export function useBackButton(onBack?: () => boolean): void {
  const handler = useRef(onBack);
  handler.current = onBack;

  useEffect(() => {
    if (!isNativeApp()) return;
    let remove: (() => void) | null = null;
    let cancelled = false;

    void (async () => {
      const { App } = await import("@capacitor/app");
      const listener = await App.addListener("backButton", () => {
        if (handler.current?.()) return;
        if (window.history.length > 1) {
          window.history.back();
          return;
        }
        void App.exitApp();
      });
      if (cancelled) void listener.remove();
      else remove = () => void listener.remove();
    })();

    return () => {
      cancelled = true;
      remove?.();
    };
  }, []);
}
