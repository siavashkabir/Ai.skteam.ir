import { useCallback, useEffect, useState } from "react";
import { authenticatedFetch } from "@/lib/api";
import { panelRole, type PanelRole } from "@/lib/viewerRole";

/**
 * Reads the role from the server for the signed-in token, again on every route change.
 * While the answer is unknown the role is "member": the owner panel never appears by default.
 */
export function useViewerRole(routeKey?: string) {
  const [role, setRole] = useState<PanelRole>("member");
  const [checked, setChecked] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const response = await authenticatedFetch("/api/auth/role");
      if (!response.ok) { setRole("member"); return; }
      const payload = (await response.json()) as { role?: string | null };
      setRole(panelRole(payload.role));
      setChecked(true);
    } catch {
      setRole("member");
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh, routeKey]);
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === "visible") void refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refresh]);

  return { role, checked, refresh, isAdmin: role !== "member", isOwner: role === "owner" };
}
