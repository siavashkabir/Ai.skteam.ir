/** Small, testable rules for one chat turn. The component only renders what these return. */

export type ChatRow = {
  id: string;
  role: "user" | "assistant" | "error";
  text: string;
  partial?: boolean;
  read?: boolean;
  /** Show the "try again" button on this error row. */
  retry?: boolean;
  /** ISO time of the message; shown in the user's local zone. */
  createdAt?: string;
};

/** A user message counts as read when any answer (assistant or error) comes after it. */
export function withReadState(rows: ChatRow[]): ChatRow[] {
  const lastAnswer = rows.reduce((last, row, index) => (row.role === "assistant" || row.role === "error" ? index : last), -1);
  return rows.map((row, index) => (row.role === "user" ? { ...row, read: lastAnswer > index } : row));
}

/**
 * Older rows may hold an assistant row with no text (a cut stream saved before the guard).
 * Such a row must not wait forever: it becomes a clear error with a retry button.
 */
export function repairEmptyAnswers(rows: ChatRow[]): ChatRow[] {
  return withReadState(rows.map(row => (row.role === "assistant" && !row.text.trim()
    ? { id: row.id, role: "error", text: "", retry: true }
    : row)));
}

/**
 * Builds the row list after one stream ends.
 * - `answered`: the temporary bubble keeps its text and its real id.
 * - failed: the bubble is dropped, even when some text arrived, and only a clear error with a retry
 *   stays. A half answer next to a failure notice is what the member must never see.
 */
export function finishStream(
  rows: ChatRow[],
  streamingId: string,
  options: { messageId?: string | null; failed?: boolean; errorText?: string; createdAt?: string | null } = {},
): ChatRow[] {
  let next = rows;
  if (!options.failed) {
    if (options.messageId || options.createdAt) {
      next = rows.map(row => row.id === streamingId
        ? { ...row, ...(options.messageId ? { id: options.messageId } : {}), ...(options.createdAt ? { createdAt: options.createdAt } : {}) }
        : row);
    }
    return withReadState(next);
  }
  next = rows.filter(row => row.id !== streamingId);
  next = [...next, { id: `e-${Date.now()}`, role: "error", text: options.errorText ?? "", retry: true }];
  return withReadState(next);
}
