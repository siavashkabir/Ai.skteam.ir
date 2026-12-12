/**
 * The panel shows "the model changed, start a new chat" only when the admin default model of the
 * panel really changed between two answers in the same conversation. Substitutes after a provider
 * failure, tab switches and settings reloads must not trigger it.
 */
export type ModelMark = { role: "user" | "assistant" | string; panelFingerprint?: string | null };

export function shouldWarnModelChange(marks: ModelMark[]): boolean {
  const answers = marks.filter(mark => mark.role === "assistant" && typeof mark.panelFingerprint === "string" && mark.panelFingerprint);
  if (answers.length < 2) return false;
  const previous = answers[answers.length - 2].panelFingerprint;
  const latest = answers[answers.length - 1].panelFingerprint;
  return previous !== latest;
}
