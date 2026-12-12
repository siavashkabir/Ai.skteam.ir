/** The mascot face is chosen from real chat events only: no timer, no random change. */
export type MascotMood = "idle" | "greeting" | "typing" | "thinking" | "ready" | "error" | "lowcredit" | "unknown";

export type MascotInput = {
  /** The assistant is writing an answer now. */
  sending: boolean;
  /** The member is typing. */
  draft: string;
  /** The last thing in the chat was an error. */
  hasError: boolean;
  creditsLow: boolean;
  lastRole?: "user" | "assistant" | "error" | null;
  lastText?: string;
};

const ASKS_SOMETHING = /[?؟]\s*$/;
const DOES_NOT_KNOW = /(نمی‌دانم|نمیدونم|نمی‌دانم\.|I don't know|IDK|bilmiyorum)/i;

/** Picks one mood from the newest real event. The order below is the priority order. */
export function mascotMood(input: MascotInput): MascotMood {
  if (input.hasError) return "error";
  if (input.creditsLow) return "lowcredit";
  if (input.sending) return "thinking";
  if (input.lastRole === "assistant" || input.lastRole === "error") {
    if (input.lastRole === "assistant" && DOES_NOT_KNOW.test(input.lastText ?? "")) return "unknown";
    return "ready";
  }
  if (input.draft.trim()) return "typing";
  if (input.lastRole === "user" && ASKS_SOMETHING.test(input.lastText ?? "")) return "thinking";
  return "idle";
}
