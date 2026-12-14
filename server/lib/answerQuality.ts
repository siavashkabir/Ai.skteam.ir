/**
 * One pure check on a whole answer: is it readable prose that belongs to a conversation?
 *
 * The model can fall into a broken style: word fragments, one or two words per line, letters with
 * no sentence. Such an answer must not be stored and must not become history for the next turn,
 * because the next answer copies the same shape. A failure here is a real error, not an answer.
 */
import { hasMixedSentence } from "./language";

export type AnswerProblem = "NO_TEXT" | "GIBBERISH" | "FRAGMENTED" | "MIXED_LANGUAGE" | "NO_SENTENCES" | null;

/** Lines that belong to code, tables or lists are not judged as prose. */
function isMarkup(line: string): boolean {
  return /^(?:[|>#]|[-*+]\s|`|\d+[.)]\s|\s{2,})/u.test(line);
}

/** Removes fenced code blocks, so a code answer is never read as broken prose. */
function stripCode(text: string): string {
  return text.replace(/```[\s\S]*?```/gu, " ");
}

export function answerProblem(input: string): AnswerProblem {
  const trimmed = stripCode(input).replace(/\r\n/gu, "\n").trim();
  if (!trimmed) return "NO_TEXT";

  const visible = trimmed.replace(/\s/gu, "");
  const letters = (visible.match(/\p{L}/gu) ?? []).length;
  // Half of a normal answer is letters. A far lower share means symbols or stray punctuation.
  if (visible.length >= 40 && letters / visible.length < 0.55) return "GIBBERISH";

  // A Persian answer with a whole English sentence inside it is a broken mix, not an answer.
  if (hasMixedSentence(trimmed)) return "MIXED_LANGUAGE";

  const lines = trimmed.split("\n").map(line => line.trim()).filter(line => line && !isMarkup(line));
  if (lines.length >= 4) {
    // A fragment is a very short line, or a clipped line that stops on a comma or a colon.
    const fragments = lines.filter(line => {
      const words = line.split(/\s+/u).filter(Boolean);
      if (words.length <= 3) return true;
      return words.length <= 6 && /[،:؛,]$/u.test(line);
    });
    if (fragments.length / lines.length >= 0.6) return "FRAGMENTED";
  }

  // Only tables, lists or headings: nothing to judge as prose.
  if (lines.length === 0) return null;

  // A long answer without one full stop is not a set of sentences.
  if (trimmed.length >= 160 && !/[.!?؟…]/u.test(trimmed)) return "NO_SENTENCES";

  const words = trimmed.split(/\s+/u).filter(Boolean);
  if (words.length >= 20) {
    const tiny = words.filter(word => word.replace(/[^\p{L}]/gu, "").length <= 2).length;
    if (tiny / words.length >= 0.55) return "FRAGMENTED";
  }
  return null;
}

/** True when the answer must not be stored and the member must get an error with a retry. */
export function isBrokenAnswer(text: string): boolean {
  const problem = answerProblem(text);
  return problem === "GIBBERISH" || problem === "FRAGMENTED" || problem === "MIXED_LANGUAGE";
}

/** A stable code for the client and the usage log. */
export const BROKEN_ANSWER_CODE = "BROKEN_ANSWER";

const REFUSAL = /(نمی\s*توانم|نمی‌توانم|قادر به (?:پاسخ|انجام)|امکان‌پذیر نیست|I (?:can(?:no|')t|won't|am unable)|I'm unable|as an AI|Yapamam|mümkün değil)/iu;

/**
 * True when the model honestly declined instead of answering. Used only on the free level, where
 * the panel adds no rule: the next model in the chain gets a chance, and when every model declines
 * the honest refusal itself becomes the answer (it is never replaced by a general error).
 */
export function isRefusal(text: string): boolean {
  const trimmed = stripCode(text).trim();
  if (!trimmed || trimmed.length > 600) return false;
  return REFUSAL.test(trimmed.slice(0, 160));
}
