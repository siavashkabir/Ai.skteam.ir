/** The mascot face is chosen from real chat events only: no timer, no random change. */
export type MascotMood = "idle" | "curious" | "happy" | "sad" | "surprised";

export type MascotInput = {
  /** The assistant is writing an answer now. */
  sending: boolean;
  /** The member is typing. */
  draft: string;
  /** The last thing in the chat was an error, or the credits ran out. */
  hasError: boolean;
  creditsLow: boolean;
  lastRole?: "user" | "assistant" | "error" | null;
  lastText?: string;
};

const ASKS_SOMETHING = /[?؟]\s*$/;

export function mascotMood(input: MascotInput): MascotMood {
  if (input.hasError || input.creditsLow) return "sad";
  if (input.sending) return "curious";
  if (input.lastRole === "assistant") return "happy";
  const draft = input.draft.trim();
  if (draft && ASKS_SOMETHING.test(draft)) return "curious";
  if (draft && draft.length < 4) return "surprised";
  if (input.lastRole === "user" && (input.lastText ?? "").trim().length < 4) return "surprised";
  return "idle";
}
