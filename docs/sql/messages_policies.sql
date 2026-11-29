-- =============================================================================
-- SkillSwap — protect the two chat tables.
--
-- The database has two tables the report never mentioned: conversations and
-- messages. Both are readable by anyone today, and the client does not use them
-- yet (the messages screen keeps its text in memory). Run this together with
-- rls_policies.sql so the tables are never open, even before the screen is
-- wired up.
--
-- Columns as they exist:
--   conversations(id, user1_id, user2_id, last_message, last_message_at, created_at)
--   messages(id, conversation_id, sender_id, receiver_id, content, is_read, created_at)
-- =============================================================================

begin;

alter table public.conversations enable row level security;
alter table public.messages      enable row level security;

-- A conversation is visible only to the two people in it.
drop policy if exists conversations_select_participant on public.conversations;
create policy conversations_select_participant on public.conversations
  for select to authenticated
  using (user1_id = public.current_user_id() or user2_id = public.current_user_id());

drop policy if exists conversations_insert_participant on public.conversations;
create policy conversations_insert_participant on public.conversations
  for insert to authenticated
  with check (user1_id = public.current_user_id() or user2_id = public.current_user_id());

drop policy if exists conversations_update_participant on public.conversations;
create policy conversations_update_participant on public.conversations
  for update to authenticated
  using (user1_id = public.current_user_id() or user2_id = public.current_user_id())
  with check (user1_id = public.current_user_id() or user2_id = public.current_user_id());

-- A message is visible only to its sender and its receiver.
drop policy if exists messages_select_participant on public.messages;
create policy messages_select_participant on public.messages
  for select to authenticated
  using (sender_id = public.current_user_id() or receiver_id = public.current_user_id());

drop policy if exists messages_insert_as_self on public.messages;
create policy messages_insert_as_self on public.messages
  for insert to authenticated
  with check (sender_id = public.current_user_id());

-- Only the receiver may mark a message read.
drop policy if exists messages_update_mark_read on public.messages;
create policy messages_update_mark_read on public.messages
  for update to authenticated
  using (receiver_id = public.current_user_id())
  with check (receiver_id = public.current_user_id());

drop policy if exists messages_delete_own on public.messages;
create policy messages_delete_own on public.messages
  for delete to authenticated
  using (sender_id = public.current_user_id());

commit;

-- =============================================================================
-- Checks:
--   select tablename, rowsecurity from pg_tables
--    where schemaname = 'public' and tablename in ('messages','conversations');
--   -- both should read true
-- =============================================================================

-- Rollback
--   begin;
--   drop policy if exists conversations_select_participant on public.conversations;
--   drop policy if exists conversations_insert_participant on public.conversations;
--   drop policy if exists conversations_update_participant on public.conversations;
--   drop policy if exists messages_select_participant      on public.messages;
--   drop policy if exists messages_insert_as_self          on public.messages;
--   drop policy if exists messages_update_mark_read        on public.messages;
--   drop policy if exists messages_delete_own              on public.messages;
--   alter table public.conversations disable row level security;
--   alter table public.messages      disable row level security;
--   commit;
-- =============================================================================
