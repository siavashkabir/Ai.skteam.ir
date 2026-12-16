import { useCallback, useEffect, useRef, useState } from "react";

/** State that survives a view switch or a remount in the same browser tab. */
export function useSessionState<T>(key: string, initial: T | (() => T)): [T, (value: T | ((previous: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = typeof sessionStorage === "undefined" ? null : sessionStorage.getItem(key);
      if (raw !== null) return JSON.parse(raw) as T;
    } catch { /* private mode or bad JSON */ }
    return typeof initial === "function" ? (initial as () => T)() : initial;
  });
  const set = useCallback((next: T | ((previous: T) => T)) => {
    setValue(previous => {
      const resolved = typeof next === "function" ? (next as (value: T) => T)(previous) : next;
      try { if (typeof sessionStorage !== "undefined") sessionStorage.setItem(key, JSON.stringify(resolved)); } catch { /* private mode */ }
      return resolved;
    });
  }, [key]);
  return [value, set];
}

/** Remembers the scroll of one inner list, so returning to a section lands at the same row. */
export function useScrollMemory<T extends HTMLElement>(key: string) {
  const ref = useRef<T | null>(null);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    let saved = 0;
    try { saved = Number(sessionStorage.getItem(`sk-scroll-el:${key}`)) || 0; } catch { saved = 0; }
    let cancelled = false;
    const restore = () => {
      if (cancelled || saved <= 0) return;
      if (node.scrollHeight <= node.clientHeight) return;
      node.scrollTop = saved;
      if (Math.abs(node.scrollTop - saved) <= 2) saved = 0;
    };
    restore();
    const timers = [60, 180, 400, 800, 1400].map(ms => window.setTimeout(restore, ms));
    const onScroll = () => {
      try { sessionStorage.setItem(`sk-scroll-el:${key}`, String(node.scrollTop)); } catch { /* private mode */ }
    };
    node.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelled = true;
      timers.forEach(timer => window.clearTimeout(timer));
      node.removeEventListener("scroll", onScroll);
    };
  }, [key]);
  return ref;
}
