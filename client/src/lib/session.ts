/** One stable id per browser tab session, sent with every API call as `x-sk-session`. */
import { authenticatedFetch } from "./api";

const KEY = "sk.session.id";

export function ensureSessionId(): string {
  let id = localStorage.getItem(KEY);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(KEY, id);
  }
  return id;
}

/** Registers (or updates) this session on the server. Quiet: a failure never blocks the panel. */
export async function registerSession(): Promise<void> {
  const id = ensureSessionId();
  try {
    await authenticatedFetch("/api/sessions", { method: "POST", body: JSON.stringify({ id }) });
  } catch { /* offline or old database */ }
}

/** Sends a heartbeat so "آخرین فعالیت" is honest while the panel stays open. */
export function startSessionHeartbeat(): () => void {
  void registerSession();
  const timer = window.setInterval(() => { void registerSession(); }, 5 * 60_000);
  return () => window.clearInterval(timer);
}
