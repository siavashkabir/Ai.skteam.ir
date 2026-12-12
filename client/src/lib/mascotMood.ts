/**
 * The mascot face follows real events and the member's own words. There is no timer and no random
 * change. Each mood is the familiar emoji the panel already uses in text.
 */
export type MascotMood =
  | "idle" | "greeting" | "typing" | "thinking" | "ready"
  | "laugh" | "love" | "shy" | "refuse" | "hush" | "wow" | "cry" | "sleepy" | "unknown" | "awkward"
  | "error" | "lowcredit";

export type MascotInput = {
  /** The assistant is writing an answer now. */
  sending: boolean;
  /** What the member has typed so far. */
  draft: string;
  /** The last thing in the chat was an error. */
  hasError: boolean;
  creditsLow: boolean;
  lastRole?: "user" | "assistant" | "error" | null;
  lastText?: string;
};

/** Word lists are short on purpose: a wrong guess must not change the face. */
const HUSH = /(فحش|فوش|توهین|بی‌شرف|بی شعور|کونی|کسکش| fuck|f\*ck|shit|bitch|asshole)/i;
const REFUSE = /(هک کن|هک کنی|بدافزار|جاسوسی|دزدی|تقلب|غیرقانونی|کپی‌رایت|hack |malware|steal |piracy)/i;
const LAUGH = /(😂|🤣|خخخ+|هههه+|می‌خندم|خنده‌دار|بامزه|lol|lmao|haha)/i;
const LOVE = /(😍|🥰|❤️|عاشق|دوستت دارم|قربونت|love you|i love)/i;
const SHY = /(🙈|خجالت|شرمنده|خجالت‌زده|shy|embarrass)/i;
const WOW = /(😮|😲|عجب|واو|باورم نمی‌شود|wow|omg|really\?)/i;
const AWKWARD = /(😅|اوه|ببخشید|معذرت|awkward|oops|sorry)/i;
const DOES_NOT_KNOW = /(نمی‌دانم|نمیدونم|نمی‌دونم|اطلاعی ندارم|i don't know|i do not know|idk|bilmiyorum)/i;
const ASKS_SOMETHING = /[?؟]\s*$/;

function fromText(text: string): MascotMood | null {
  if (!text) return null;
  if (HUSH.test(text)) return "hush";
  if (REFUSE.test(text)) return "refuse";
  if (LAUGH.test(text)) return "laugh";
  if (LOVE.test(text)) return "love";
  if (SHY.test(text)) return "shy";
  if (WOW.test(text)) return "wow";
  if (AWKWARD.test(text)) return "awkward";
  return null;
}

/** Picks one mood from the newest real event. The order below is the priority order. */
export function mascotMood(input: MascotInput): MascotMood {
  if (input.hasError || input.lastRole === "error") return "cry";
  if (input.creditsLow) return "sleepy";
  if (input.sending) return "thinking";
  if (input.lastRole === "assistant") return DOES_NOT_KNOW.test(input.lastText ?? "") ? "unknown" : "ready";
  const fromDraft = fromText(input.draft);
  if (fromDraft) return fromDraft;
  if (input.draft.trim()) return "typing";
  const fromLast = fromText(input.lastText ?? "");
  if (fromLast) return fromLast;
  if (input.lastRole === "user" && ASKS_SOMETHING.test(input.lastText ?? "")) return "thinking";
  return "idle";
}

/** Long waits turn the face sleepy: the chat asks for this after a few quiet seconds. */
export function waitingMood(seconds: number): MascotMood {
  return seconds >= 6 ? "sleepy" : "thinking";
}
