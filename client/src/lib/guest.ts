/** Guest identity and wording shared by the panel pages. */

export const GUEST_HEADER = "X-Sk-Guest";
export const GUEST_EXHAUSTED_MESSAGE = "اعتبار رایگان مهمان تمام شد. برای ادامه یک حساب رایگان بساز و وارد شو.";
export const GUEST_IP_LIMIT_MESSAGE = "از این اینترنت امروز به اندازهٔ کافی استفادهٔ مهمان شده است. فردا دوباره امتحان کن یا حساب رایگان بساز.";

/** One stable random id per browser/device, kept in localStorage. */
export function getGuestId(): string {
  if (typeof localStorage === "undefined") return "server-side-guest";
  try {
    let id = localStorage.getItem("sk.guest.id");
    if (!id) {
      id = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `guest-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
      localStorage.setItem("sk.guest.id", id);
    }
    return id;
  } catch {
    return "guest-no-storage";
  }
}

/** A clear Persian sentence for a guest error code (null for other codes). */
export function guestErrorMessage(code: string): string | null {
  if (code === "GUEST_CREDIT_EXHAUSTED") return GUEST_EXHAUSTED_MESSAGE;
  if (code === "GUEST_IP_LIMIT") return GUEST_IP_LIMIT_MESSAGE;
  return null;
}
