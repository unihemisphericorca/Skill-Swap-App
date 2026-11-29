/**
 * The parts of messaging that need no network: how a flat list of messages
 * becomes one thread per partner, how many are unread, and how a timestamp is
 * shown. Pure functions, so they can be tested without a database.
 */

/** Group messages into one list per conversation partner, oldest first. */
export function groupMessagesByPartner<T extends { sender_id: number; receiver_id: number; created_at: string }>(
  rows: T[],
  me: number
): Record<number, T[]> {
  const grouped: Record<number, T[]> = {};
  for (const row of rows) {
    const partner = row.sender_id === me ? row.receiver_id : row.sender_id;
    if (!grouped[partner]) grouped[partner] = [];
    grouped[partner].push(row);
  }
  for (const key of Object.keys(grouped)) {
    grouped[Number(key)].sort((a, b) => (a.created_at < b.created_at ? -1 : 1));
  }
  return grouped;
}

/** How many messages in a thread the signed-in person has not read. */
export function countUnread<T extends { receiver_id: number; is_read: boolean | null }>(
  rows: T[],
  me: number
): number {
  return rows.filter((row) => row.receiver_id === me && row.is_read !== true).length;
}

/** A bubble's timestamp: the clock time today, otherwise the date. */
export function formatMessageTime(iso: string, now: Date = new Date()): string {
  const when = new Date(iso);
  if (Number.isNaN(when.getTime())) return '';
  const sameDay =
    when.getFullYear() === now.getFullYear() &&
    when.getMonth() === now.getMonth() &&
    when.getDate() === now.getDate();
  return sameDay
    ? when.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : when.toLocaleDateString([], { day: 'numeric', month: 'short' });
}
