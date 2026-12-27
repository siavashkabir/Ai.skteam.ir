/**
 * Who the panel says you are. The role comes from the server on every route change; there is no
 * stored copy and no owner fallback. An unknown or missing role is a member.
 */
export type PanelRole = "owner" | "admin" | "member";

export function panelRole(role: string | null | undefined): PanelRole {
  if (role === "super_admin") return "owner";
  if (role === "admin") return "admin";
  return "member";
}

export function isAdminRole(role: string | null | undefined): boolean {
  return panelRole(role) !== "member";
}

/**
 * The role after one server check. A failed or offline check keeps the last known role,
 * so a tab return never drops the owner to the member menu or to the chat page.
 */
export function roleAfterRefresh(current: PanelRole, response: { ok: boolean; role?: string | null }): PanelRole {
  return response.ok ? panelRole(response.role) : current;
}

/** Wait between role retries; can be replaced in tests. */
export const ROLE_RETRY_DELAYS_MS = [600, 1200, 2500, 4000];
export const ROLE_REQUEST_TIMEOUT_MS = 10_000;

export type RoleResponse = { ok: boolean; status?: number; json: () => Promise<{ role?: string | null }> };
export type RoleRequest = (signal: AbortSignal) => Promise<RoleResponse>;
export type RoleLoadOutcome =
  | { ok: true; role: PanelRole; attempts: number }
  | { ok: false; transient: boolean; attempts: number };

function waitUnlessAborted(ms: number, signal?: AbortSignal): Promise<void> {
  if (!ms) return Promise.resolve();
  return new Promise(resolve => {
    const timer = setTimeout(resolve, ms);
    const stop = () => { clearTimeout(timer); resolve(); };
    if (signal?.aborted) stop();
    else signal?.addEventListener("abort", stop, { once: true });
  });
}

/**
 * One role lookup with retries on a transient failure (network, timeout, 5xx, unreadable body).
 * A 401/403 means the server answered that this token has no role; it is not retried. A response
 * that says the owner is super_admin always wins. Nothing is cached on the device.
 */
export async function loadViewerRole(request: RoleRequest, options: {
  signal?: AbortSignal;
  retryDelaysMs?: number[];
  requestTimeoutMs?: number;
  wait?: (ms: number, signal?: AbortSignal) => Promise<void>;
} = {}): Promise<RoleLoadOutcome> {
  const delays = options.retryDelaysMs ?? ROLE_RETRY_DELAYS_MS;
  const timeoutMs = options.requestTimeoutMs ?? ROLE_REQUEST_TIMEOUT_MS;
  const wait = options.wait ?? waitUnlessAborted;
  const outer = options.signal;
  let attempts = 0;
  for (let index = 0; index <= delays.length; index += 1) {
    if (outer?.aborted) return { ok: false, transient: true, attempts };
    attempts += 1;
    const controller = new AbortController();
    const forward = () => controller.abort();
    if (outer?.aborted) controller.abort();
    else outer?.addEventListener("abort", forward, { once: true });
    const timer = setTimeout(forward, timeoutMs);
    try {
      const response = await request(controller.signal);
      if (response.status === 401 || response.status === 403) return { ok: false, transient: false, attempts };
      if (response.ok) {
        try {
          const payload = await response.json();
          return { ok: true, role: panelRole(payload?.role), attempts };
        } catch { /* a broken body is a transient failure */ }
      }
    } catch { /* offline, aborted timeout or network error: try again */ }
    finally {
      clearTimeout(timer);
      outer?.removeEventListener("abort", forward);
    }
    if (outer?.aborted) return { ok: false, transient: true, attempts };
    if (index < delays.length) await wait(delays[index], outer);
  }
  return { ok: false, transient: true, attempts };
}

/** Pages that only a role may open: the admin panel and the local model manager. */
export function panelViewAllowed(role: PanelRole, view: string): boolean {
  if (view === "admin") return role !== "member";
  if (view === "events") return role !== "member";
  if (view === "localModels") return role === "owner";
  return true;
}

/** Owner-only menu words: the owner control room and model management. */
export function isOwnerMenuItem(key: string): boolean {
  return ["admin", "ownerPreview", "localModels", "modelsProviders", "providers", "models", "routing", "catalog", "modelTest", "assistant"].includes(key);
}

/** The owner control room is closed to an admin; the member menu is closed to everyone but a member. */
export function menuVisible(role: PanelRole, key: string): boolean {
  if (key === "events") return role !== "member";
  if (isOwnerMenuItem(key)) return role === "owner";
  return true;
}

/** A plain admin may open only these panel tabs; anything else falls back to members. */
export function safeAdminTab(role: PanelRole, tab: string): string {
  if (role === "owner") return tab;
  // A plain admin keeps orders, credit and the inbox; every other tab is the owner's.
  return ["orders", "members", "inbox", "instagram"].includes(tab) ? tab : "members";
}
