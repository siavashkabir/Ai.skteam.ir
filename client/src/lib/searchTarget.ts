/** One result of the global search, and the page it opens. */
export type SearchItem = { id: string; title: string; snippet: string; kind: string; target: string; targetId?: string };
export type SearchGroup = { id: string; title: string; items: SearchItem[] };

/**
 * The page a result opens: a conversation opens the chat, an admin row opens its tab, and an event
 * or an error code opens the matching page. Pure, so a test can hold it still.
 */
export function targetOf(item: SearchItem): { view: string; id?: string } {
  if (item.target === "chat") return { view: "chat", id: item.targetId };
  if (item.target === "admin") return { view: "admin", id: item.targetId };
  if (item.target === "events") return { view: "events" };
  return { view: item.target };
}
