/**
 * Messaging, against the tables that already exist.
 *
 * The database has carried `conversations` and `messages` since the project
 * began; the screen used to invent its own thread text in memory, so nothing a
 * user typed was ever stored. These functions read and write the real rows.
 *
 * Two of them are pure and unit-tested: grouping a flat list of messages into
 * one thread per partner, and formatting a timestamp for a bubble.
 */
import { supabase } from './supabase';
import { countUnread, formatMessageTime, groupMessagesByPartner } from './messaging-rules';

export { countUnread, formatMessageTime, groupMessagesByPartner };

export type DbMessage = {
  id: number;
  conversation_id: number | null;
  sender_id: number;
  receiver_id: number;
  content: string;
  is_read: boolean | null;
  created_at: string;
};

/** Every message the signed-in person sent or received, oldest first. */
export async function loadMessages(
  me: number
): Promise<{ data: DbMessage[] | null; error: string | null }> {
  const { data, error } = await supabase
    .from('messages')
    .select('id, conversation_id, sender_id, receiver_id, content, is_read, created_at')
    .or(`sender_id.eq.${me},receiver_id.eq.${me}`)
    .order('created_at', { ascending: true })
    .limit(500);

  if (error) return { data: null, error: error.message };
  return { data: (data ?? []) as DbMessage[], error: null };
}

/** Find the conversation between two people, creating it the first time. */
export async function ensureConversation(me: number, partner: number): Promise<number | null> {
  const { data: existing, error: findError } = await supabase
    .from('conversations')
    .select('id, user1_id, user2_id')
    .or(
      `and(user1_id.eq.${me},user2_id.eq.${partner}),and(user1_id.eq.${partner},user2_id.eq.${me})`
    )
    .limit(1)
    .maybeSingle();

  if (findError) return null;
  if (existing?.id) return existing.id as number;

  const { data: created, error: createError } = await supabase
    .from('conversations')
    .insert({ user1_id: me, user2_id: partner })
    .select('id')
    .maybeSingle();

  if (createError) return null;
  return (created?.id as number) ?? null;
}

/** Save a message, then stamp the conversation with it. */
export async function sendMessage(
  me: number,
  partner: number,
  text: string
): Promise<{ data: DbMessage | null; error: string | null }> {
  const content = text.trim();
  if (!content) return { data: null, error: 'Message is empty.' };

  const conversationId = await ensureConversation(me, partner);

  const { data, error } = await supabase
    .from('messages')
    .insert({
      conversation_id: conversationId,
      sender_id: me,
      receiver_id: partner,
      content,
      is_read: false,
    })
    .select('id, conversation_id, sender_id, receiver_id, content, is_read, created_at')
    .maybeSingle();

  if (error) return { data: null, error: error.message };

  if (conversationId) {
    await supabase
      .from('conversations')
      .update({ last_message: content, last_message_at: new Date().toISOString() })
      .eq('id', conversationId);
  }

  return { data: (data as DbMessage) ?? null, error: null };
}

/** Mark everything this person received from a partner as read. */
export async function markThreadRead(me: number, partner: number): Promise<void> {
  await supabase
    .from('messages')
    .update({ is_read: true })
    .eq('receiver_id', me)
    .eq('sender_id', partner)
    .eq('is_read', false);
}
