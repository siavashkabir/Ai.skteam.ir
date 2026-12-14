/**
 * Which member's quota form is open. Kept as three small functions so a test can prove that one tap
 * opens the panel (and a second tap on the same button never closes or loses it).
 */
export type QuotaOpenState = string | null;

export function openQuota(current: QuotaOpenState, memberId: string): QuotaOpenState {
  // Idempotent: a repeated tap, or a touch that fires both pointer and click, gives the same state.
  return current === memberId ? current : memberId;
}

export function closeQuota(): QuotaOpenState {
  return null;
}

export function isQuotaOpen(current: QuotaOpenState, memberId: string): boolean {
  return current === memberId;
}
