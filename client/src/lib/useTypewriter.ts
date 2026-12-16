import { useCallback, useEffect, useRef } from "react";
import { nextStep, prefersReducedMotion, splitStep } from "./typewriter";

/**
 * One typing queue for every chat surface. Text arrives in pieces and is revealed a few whole
 * characters per tick; the end of a stream waits for the queue instead of dumping the rest.
 */
export function useTypewriter(onReveal: (id: string, text: string) => void) {
  const revealRef = useRef(onReveal);
  revealRef.current = onReveal;
  const queueRef = useRef("");
  const idRef = useRef<string | null>(null);
  const timerRef = useRef<number | null>(null);
  const waitersRef = useRef<Array<() => void>>([]);

  const stopTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const settle = useCallback(() => {
    const waiters = waitersRef.current;
    waitersRef.current = [];
    for (const resolve of waiters) resolve();
  }, []);

  const tick = useCallback(() => {
    const queue = queueRef.current;
    if (!queue) { stopTimer(); settle(); return; }
    const reduced = prefersReducedMotion();
    const { step, rest } = splitStep(queue, nextStep(Array.from(queue).length, reduced));
    if (!step) { stopTimer(); settle(); return; }
    queueRef.current = rest;
    if (idRef.current) revealRef.current(idRef.current, step);
    if (!rest) { stopTimer(); settle(); }
  }, [settle, stopTimer]);

  const start = useCallback(() => {
    if (timerRef.current !== null) return;
    const reduced = prefersReducedMotion();
    timerRef.current = window.setInterval(tick, reduced ? 16 : 22);
  }, [tick]);

  const push = useCallback((id: string, text: string) => {
    if (!text) return;
    idRef.current = id;
    queueRef.current += text;
    start();
  }, [start]);

  const flush = useCallback((id: string) => {
    const rest = queueRef.current;
    queueRef.current = "";
    stopTimer();
    if (rest) revealRef.current(id, rest);
    settle();
  }, [settle, stopTimer]);

  const clear = useCallback(() => {
    queueRef.current = "";
    stopTimer();
    settle();
  }, [settle, stopTimer]);

  const wait = useCallback(() => {
    if (!queueRef.current) return Promise.resolve();
    return new Promise<void>(resolve => { waitersRef.current.push(resolve); });
  }, []);

  useEffect(() => () => {
    stopTimer();
    queueRef.current = "";
    waitersRef.current = [];
  }, [stopTimer]);

  return { push, flush, clear, wait };
}
