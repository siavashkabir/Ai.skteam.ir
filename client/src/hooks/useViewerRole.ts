import { useCallback, useEffect, useRef, useState } from "react";
import { authenticatedFetch } from "@/lib/api";
import { onAppResume } from "@/lib/resume";
import { loadViewerRole, type PanelRole } from "@/lib/viewerRole";

/**
 * Reads the role from the server for the signed-in token, again on every route change.
 * While the role is unknown the panel shows a loading state, never the member menu.
 * A transient failure keeps the last known role and retries with a delay; a confirmed owner
 * role is never hidden by one failed check. Nothing is stored on the device.
 */
export function useViewerRole(routeKey?: string, enabled = true) {
  const [role, setRole] = useState<PanelRole>("member");
  const [checked, setChecked] = useState(!enabled);
  const [failed, setFailed] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const seqRef = useRef(0);

  const refresh = useCallback(async () => {
    if (!enabled) return;
    const seq = ++seqRef.current;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    while (!controller.signal.aborted && seq === seqRef.current) {
      const outcome = await loadViewerRole(
        signal => authenticatedFetch("/api/auth/role", { signal }),
        { signal: controller.signal },
      );
      if (controller.signal.aborted || seq !== seqRef.current) return;
      if (outcome.ok) {
        setRole(outcome.role);
        setChecked(true);
        setFailed(false);
        return;
      }
      if (!outcome.transient) {
        // The server answered 401/403: this session is not an owner or admin.
        setRole("member");
        setChecked(true);
        setFailed(false);
        return;
      }
      // A transient error: keep the role we already had (an owner stays owner) and retry.
      setFailed(true);
      await new Promise<void>(resolve => {
        const timer = window.setTimeout(resolve, 1500);
        controller.signal.addEventListener("abort", () => { window.clearTimeout(timer); resolve(); }, { once: true });
      });
    }
  }, [enabled]);

  useEffect(() => {
    if (!enabled) {
      seqRef.current += 1;
      abortRef.current?.abort();
      setRole("member");
      setChecked(true);
      setFailed(false);
      return;
    }
    setFailed(false);
    void refresh();
  }, [refresh, routeKey, enabled]);

  useEffect(() => {
    if (!enabled) return;
    // Tab return, phone menu return and coming back online all re-check the role.
    const offResume = onAppResume(() => { void refresh(); });
    const onOnline = () => { void refresh(); };
    window.addEventListener("online", onOnline);
    return () => { offResume(); window.removeEventListener("online", onOnline); };
  }, [refresh, enabled]);

  useEffect(() => () => {
    seqRef.current += 1;
    abortRef.current?.abort();
  }, []);

  return {
    role,
    checked,
    failed,
    loading: enabled && !checked,
    refresh,
    isAdmin: role !== "member",
    isOwner: role === "owner",
  };
}
