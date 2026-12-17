import { useCallback, useEffect, useState } from "react";
import { authenticatedFetch } from "@/lib/api";
import { onAppResume } from "@/lib/resume";
import { roleAfterRefresh, type PanelRole } from "@/lib/viewerRole";

/**
 * Reads the role from the server for the signed-in token, again on every route change.
 * While the answer is unknown the role is "member": the owner panel never appears by default.
 * A failed check keeps the last role; nothing is stored on the device.
 */
export function useViewerRole(routeKey?: string) {
  const [role, setRole] = useState<PanelRole>("member");
  const [checked, setChecked] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const response = await authenticatedFetch("/api/auth/role");
      if (!response.ok) return;
      const payload = (await response.json()) as { role?: string | null };
      setRole(current => roleAfterRefresh(current, { ok: true, role: payload.role }));
      setChecked(true);
    } catch {
      /* offline or a sleeping network: keep the role we had and retry on return */
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh, routeKey]);
  useEffect(() => {
    // Tab return, phone menu return and coming back online all re-check the role.
    const offResume = onAppResume(() => { void refresh(); });
    const onOnline = () => { void refresh(); };
    window.addEventListener("online", onOnline);
    return () => { offResume(); window.removeEventListener("online", onOnline); };
  }, [refresh]);

  return { role, checked, refresh, isAdmin: role !== "member", isOwner: role === "owner" };
}
