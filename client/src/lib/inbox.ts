/** The inbox badge counts real unread messages, so it never disagrees with the list. */
export function countUnread(messages: Array<{ read_at?: string | null }> | null | undefined): number {
  return (messages ?? []).filter(message => !message.read_at).length;
}
