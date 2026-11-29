-- =============================================================================
-- SkillSwap: real escrow, coin and status locks, live chat.
--
-- Run AFTER files 1-3, in the Supabase SQL editor. Needs the app version that
-- calls accept_request / complete_session (commit 33d794e or later); the older
-- app accepted requests by writing the tables directly, which this file blocks.
--
-- What changes:
--   1. Accept holds the learner's coins (balance goes down, PENDING row).
--      Complete pays the tutor; cancel gives the learner the coins back.
--   2. New profiles always start with 50 coins and a bonus row in the wallet.
--   3. The app can no longer change coin balances, or set any status it
--      should not (e.g. mark its own request ACCEPTED or a session COMPLETED).
--   4. A message can only go to the other person in its conversation.
--   5. New messages are pushed to the app live (Supabase Realtime).
--
-- All or nothing: if any line fails, nothing changes. Undo is at the bottom.
-- =============================================================================

begin;

-- Who is calling? Code inside the security-definer functions below runs as the
-- database owner; a request from the app runs as 'authenticated' or 'anon'.
create or replace function public.is_app_caller()
returns boolean
language sql
stable
as $$ select current_user in ('authenticated', 'anon') $$;

-- -----------------------------------------------------------------------------
-- 1a. Accept: hold the learner's coins at the moment the tutor accepts.
-- -----------------------------------------------------------------------------
create or replace function public.accept_request(
  p_request_id integer,
  p_room_link  text
)
returns table (session_id integer)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_request  public.swap_requests;
  v_price    integer;
  v_balance  integer;
  v_session  integer;
begin
  select * into v_request from public.swap_requests where id = p_request_id for update;

  if v_request is null then
    raise exception 'That request no longer exists.' using errcode = 'P0002';
  end if;
  if v_request.status <> 'PENDING' then
    raise exception 'That request has already been answered.' using errcode = 'P0001';
  end if;
  if v_request.receiver_id <> public.current_user_id() then
    raise exception 'Only the tutor can accept this request.' using errcode = 'P0001';
  end if;

  select coalesce(o.coin_request, 0) into v_price
    from public.offered_skills o
   where o.user_id = v_request.receiver_id
     and o.skill_id = v_request.requested_skill_id
   order by o.id desc
   limit 1;
  v_price := coalesce(v_price, 0);

  select coalesce(coin_balance, 0) into v_balance
    from public.users where id = v_request.requester_id for update;
  if v_balance < v_price then
    raise exception 'The learner does not have enough coins for this lesson (needs %, has %).',
      v_price, v_balance using errcode = 'P0001';
  end if;

  update public.swap_requests set status = 'ACCEPTED' where id = p_request_id;

  insert into public.sessions (swap_request_id, scheduled_time, status, meeting_link)
  values (p_request_id, v_request.proposed_time, 'SCHEDULED', p_room_link)
  returning id into v_session;

  -- The learner's coins leave the balance now and are held for this lesson.
  update public.users set coin_balance = coin_balance - v_price
   where id = v_request.requester_id;

  insert into public.wallet_transactions
    (user_id, amount, transaction_type, status, description, session_id)
  values
    (v_request.requester_id, -v_price, 'DEBIT', 'PENDING',
     'Held for lesson ' || v_session::text, v_session),
    (v_request.receiver_id, v_price, 'CREDIT', 'PENDING',
     'Waiting for lesson ' || v_session::text, v_session);

  return query select v_session;
end;
$$;

-- -----------------------------------------------------------------------------
-- 1b. Complete: the held coins go to the tutor. The learner already paid at
--     accept, so their balance does not move again.
-- -----------------------------------------------------------------------------
create or replace function public.complete_session(p_session_id integer)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_session  public.sessions;
  v_request  public.swap_requests;
  v_price    integer;
begin
  select * into v_session from public.sessions where id = p_session_id for update;

  if v_session is null then
    raise exception 'That session no longer exists.' using errcode = 'P0002';
  end if;
  if v_session.status <> 'SCHEDULED' then
    raise exception 'This session can no longer be completed.' using errcode = 'P0001';
  end if;

  select * into v_request from public.swap_requests where id = v_session.swap_request_id;
  if v_request is null then
    raise exception 'The request behind this session is missing.' using errcode = 'P0002';
  end if;
  if v_request.receiver_id <> public.current_user_id() then
    raise exception 'Only the tutor can complete this session.' using errcode = 'P0001';
  end if;

  select coalesce(sum(w.amount), 0) into v_price
    from public.wallet_transactions w
   where w.session_id = p_session_id
     and w.user_id = v_request.receiver_id
     and w.status = 'PENDING';

  update public.sessions set status = 'COMPLETED' where id = p_session_id;
  update public.swap_requests set status = 'COMPLETED' where id = v_request.id;

  update public.wallet_transactions set status = 'EARNED'
   where session_id = p_session_id and user_id = v_request.receiver_id and status = 'PENDING';
  update public.wallet_transactions set status = 'SPENT'
   where session_id = p_session_id and user_id = v_request.requester_id and status = 'PENDING';

  update public.users set coin_balance = coin_balance + v_price
   where id = v_request.receiver_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- 1c. Cancel: when a scheduled session is cancelled, the learner gets the held
--     coins back and the tutor's waiting entry is closed.
-- -----------------------------------------------------------------------------
create or replace function public.refund_on_cancel()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_held integer;
  v_learner integer;
begin
  if old.status = 'SCHEDULED' and new.status = 'CANCELLED' then
    select requester_id into v_learner from public.swap_requests where id = new.swap_request_id;

    select coalesce(-sum(amount), 0) into v_held
      from public.wallet_transactions
     where session_id = new.id and user_id = v_learner and status = 'PENDING';

    update public.users set coin_balance = coin_balance + v_held where id = v_learner;
    update public.wallet_transactions set status = 'REFUNDED'
     where session_id = new.id and user_id = v_learner and status = 'PENDING';
    update public.wallet_transactions set status = 'CANCELLED'
     where session_id = new.id and user_id <> v_learner and status = 'PENDING';
  end if;
  return new;
end;
$$;

drop trigger if exists sessions_refund_on_cancel on public.sessions;
create trigger sessions_refund_on_cancel
  after update of status on public.sessions
  for each row execute function public.refund_on_cancel();

-- -----------------------------------------------------------------------------
-- 2. New profiles: always 50 coins, plus a bonus row so the wallet shows why.
-- -----------------------------------------------------------------------------
create or replace function public.users_before_write()
returns trigger
language plpgsql
as $$
begin
  if public.is_app_caller() then
    if tg_op = 'INSERT' then
      new.coin_balance := 50;
    elsif new.coin_balance is distinct from old.coin_balance then
      raise exception 'Coin balances can only change through a lesson.' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists users_guard on public.users;
create trigger users_guard
  before insert or update on public.users
  for each row execute function public.users_before_write();

create or replace function public.users_signup_bonus()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.wallet_transactions (user_id, amount, transaction_type, status, description)
  values (new.id, 50, 'BONUS', 'EARNED', 'Sign-up bonus');
  return new;
end;
$$;

drop trigger if exists users_signup_bonus on public.users;
create trigger users_signup_bonus
  after insert on public.users
  for each row execute function public.users_signup_bonus();

-- -----------------------------------------------------------------------------
-- 3. Status locks. The app may only make these changes by itself:
--      request  PENDING  -> DECLINED   (the tutor)
--      request  PENDING  -> CANCELLED  (either person)
--      request  ACCEPTED -> CANCELLED  (either person)
--      session  SCHEDULED -> CANCELLED (either person)
--    Everything else (accepting, completing) goes through the functions above.
-- -----------------------------------------------------------------------------
create or replace function public.swap_requests_guard()
returns trigger
language plpgsql
as $$
begin
  if not public.is_app_caller() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.status := 'PENDING';
    return new;
  end if;

  if new.requester_id is distinct from old.requester_id
     or new.receiver_id is distinct from old.receiver_id
     or new.requested_skill_id is distinct from old.requested_skill_id then
    raise exception 'A request cannot be moved to other people or skills.' using errcode = '42501';
  end if;

  if new.status is distinct from old.status and not (
       (old.status = 'PENDING'  and new.status = 'DECLINED'
          and old.receiver_id = public.current_user_id())
    or (old.status = 'PENDING'  and new.status = 'CANCELLED')
    or (old.status = 'ACCEPTED' and new.status = 'CANCELLED')
  ) then
    raise exception 'That status change is not allowed (% to %).', old.status, new.status
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists swap_requests_guard on public.swap_requests;
create trigger swap_requests_guard
  before insert or update on public.swap_requests
  for each row execute function public.swap_requests_guard();

create or replace function public.sessions_guard()
returns trigger
language plpgsql
as $$
begin
  if not public.is_app_caller() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    raise exception 'Sessions are created by accepting a request.' using errcode = '42501';
  end if;

  if not (old.status = 'SCHEDULED' and new.status = 'CANCELLED')
     or new.swap_request_id is distinct from old.swap_request_id
     or new.meeting_link   is distinct from old.meeting_link
     or new.scheduled_time is distinct from old.scheduled_time then
    raise exception 'The app can only cancel a scheduled session.' using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists sessions_guard on public.sessions;
create trigger sessions_guard
  before insert or update on public.sessions
  for each row execute function public.sessions_guard();

-- The wallet is written only by the functions above.
revoke insert, update, delete on public.wallet_transactions from anon, authenticated;

-- -----------------------------------------------------------------------------
-- 4. Messages go only to the other person in the conversation.
-- -----------------------------------------------------------------------------
create or replace function public.messages_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_conv public.conversations;
begin
  if not public.is_app_caller() then
    return new;
  end if;

  select * into v_conv from public.conversations where id = new.conversation_id;
  if v_conv is null
     or new.sender_id   not in (v_conv.user1_id, v_conv.user2_id)
     or new.receiver_id not in (v_conv.user1_id, v_conv.user2_id)
     or new.sender_id = new.receiver_id then
    raise exception 'A message can only go to the other person in the conversation.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists messages_guard on public.messages;
create trigger messages_guard
  before insert on public.messages
  for each row execute function public.messages_guard();

-- -----------------------------------------------------------------------------
-- 5. Live chat: push new messages to the app. Row-level security still
--    decides who receives each one.
-- -----------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages'
  ) then
    alter publication supabase_realtime add table public.messages;
  end if;
end $$;

-- Permissions for the new and replaced functions.
revoke all on function public.accept_request(integer, text) from public;
revoke all on function public.complete_session(integer) from public;
revoke all on function public.refund_on_cancel() from public;
revoke all on function public.users_signup_bonus() from public;
revoke all on function public.messages_guard() from public;
grant execute on function public.accept_request(integer, text) to authenticated;
grant execute on function public.complete_session(integer) to authenticated;

commit;

select 'FILE 4 OK' as result;

-- =============================================================================
-- Undo (paste and run if needed; files 1-3 stay in place):
--
--   begin;
--   drop trigger if exists sessions_refund_on_cancel on public.sessions;
--   drop trigger if exists users_guard on public.users;
--   drop trigger if exists users_signup_bonus on public.users;
--   drop trigger if exists swap_requests_guard on public.swap_requests;
--   drop trigger if exists sessions_guard on public.sessions;
--   drop trigger if exists messages_guard on public.messages;
--   drop function if exists public.refund_on_cancel();
--   drop function if exists public.users_before_write();
--   drop function if exists public.users_signup_bonus();
--   drop function if exists public.swap_requests_guard();
--   drop function if exists public.sessions_guard();
--   drop function if exists public.messages_guard();
--   grant insert, update, delete on public.wallet_transactions to authenticated;
--   alter publication supabase_realtime drop table public.messages;
--   commit;
--   -- then re-run file 2 to restore the original accept/complete functions
-- =============================================================================
