/**
 * The provider form keeps its draft in this browser, so a trip to the vendor page or the back
 * button does not lose the endpoint, the name or the chosen provider. The API key is never stored:
 * it is typed again, or pasted fresh from the vendor page.
 */
export const PROVIDER_DRAFT_KEY = "sk-provider-wizard-v3";

type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;

export function readProviderDraft<T extends Record<string, unknown>>(storage: Storage): T | null {
  try {
    const raw = storage.getItem(PROVIDER_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as T;
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

export function saveProviderDraft(storage: Storage, draft: Record<string, unknown>): void {
  try {
    // A secret must never sit in browser storage.
    storage.setItem(PROVIDER_DRAFT_KEY, JSON.stringify({ ...draft, apiKey: "" }));
  } catch {
    /* private mode or a full disk: the form still works, it just does not remember */
  }
}

export function clearProviderDraft(storage: Storage): void {
  try { storage.removeItem(PROVIDER_DRAFT_KEY); } catch { /* nothing to clear */ }
}
