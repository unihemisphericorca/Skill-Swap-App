-- =============================================================================
-- SkillSwap — the exchange itself: accept, complete, and review.
--
-- Run this AFTER docs/sql/rls_policies.sql, in the Supabase SQL editor.
-- Why a function and not four calls from the app: accepting a request changes
-- the request, creates a session and holds coins, and completing a session
-- changes the session, the request, the ledger and two balances. If one of those
-- steps fails halfway the records disagree — a tutor holding coins for a lesson
-- that does not exist. A function runs inside one transaction, so either all of
-- it happens or none of it does.
--
-- What this file adds:
--   1. accept_request(request, room link)  -> schedules the lesson
--   2. complete_session(session)           -> settles the coins
--   3. a review guard and a duplicate check
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Accept a request.
--    Only the tutor named in the request may accept it, only while it is still
--    PENDING, and the price is read from that tutor's own listing rather than
--    trusted from the client.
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

  select coalesce(v_price, 0) into v_price;

  update public.swap_requests set status = 'ACCEPTED' where id = p_request_id;

  insert into public.sessions (swap_request_id, scheduled_time, status, meeting_link)
  values (p_request_id, v_request.proposed_time, 'SCHEDULED', p_room_link)
  returning id into v_session;

  insert into public.wallet_transactions
    (user_id, amount, transaction_type, status, description, session_id)
  values
    (v_request.receiver_id, v_price, 'CREDIT', 'PENDING',
     'Held for lesson ' || v_session::text, v_session);

  return query select v_session;
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. Complete a session and settle the coins.
--    The tutor marks it complete; the held entry becomes EARNED and both
--    balances move in the same transaction. A learner who cannot pay is refused
--    before anything changes.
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
  v_learner  integer;
  v_balance  integer;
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
     and w.status = 'PENDING';

  v_price   := coalesce(v_price, 0);
  v_learner := v_request.requester_id;

  select coin_balance into v_balance from public.users where id = v_learner for update;
  if coalesce(v_balance, 0) < v_price then
    raise exception 'The learner does not have enough coins for this lesson.'
      using errcode = 'P0001';
  end if;

  update public.sessions set status = 'COMPLETED' where id = p_session_id;
  update public.swap_requests set status = 'COMPLETED' where id = v_request.id;

  update public.wallet_transactions
     set status = 'EARNED'
   where session_id = p_session_id
     and status = 'PENDING';

  update public.users set coin_balance = coin_balance + v_price where id = v_request.receiver_id;
  update public.users set coin_balance = coin_balance - v_price where id = v_learner;
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. Reviews: only after a completed session, only by a participant, only once.
-- -----------------------------------------------------------------------------
create or replace function public.guard_review()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_session public.sessions;
  v_request public.swap_requests;
begin
  select * into v_session from public.sessions where id = new.session_id;

  if v_session is null or v_session.status <> 'COMPLETED' then
    raise exception 'Only a completed lesson can be reviewed.' using errcode = 'P0001';
  end if;

  select * into v_request from public.swap_requests where id = v_session.swap_request_id;

  if new.reviewer_id not in (v_request.requester_id, v_request.receiver_id) then
    raise exception 'Only the two participants can review this lesson.' using errcode = 'P0001';
  end if;

  return new;
end;
$$;

drop trigger if exists reviews_guard on public.reviews;
create trigger reviews_guard
  before insert on public.reviews
  for each row execute function public.guard_review();

create unique index if not exists reviews_one_per_person_per_session
  on public.reviews (session_id, reviewer_id);

-- -----------------------------------------------------------------------------
-- 4. Permissions: signed-in users only. RLS still decides which rows.
-- -----------------------------------------------------------------------------
revoke all on function public.accept_request(integer, text) from public;
revoke all on function public.complete_session(integer) from public;
revoke all on function public.guard_review() from public;
grant execute on function public.accept_request(integer, text) to authenticated;
grant execute on function public.complete_session(integer) to authenticated;

commit;

-- =============================================================================
-- Checks afterwards (SQL editor):
--
--   select proname from pg_proc where proname in
--     ('accept_request','complete_session','guard_review');
--
--   select tgname from pg_trigger where tgname = 'reviews_guard';
--
-- Expected behaviour once the app runs:
--   * approving a request creates one session at the proposed time, with a
--     meet.jit.si link, and one PENDING ledger row for the tutor
--   * Mark Complete moves that row to EARNED and moves the coins
--   * pressing Complete twice raises "This session can no longer be completed."
-- =============================================================================

-- =============================================================================
-- Rollback
--
--   begin;
--   drop trigger if exists reviews_guard on public.reviews;
--   drop index if exists public.reviews_one_per_person_per_session;
--   drop function if exists public.accept_request(integer, text);
--   drop function if exists public.complete_session(integer);
--   drop function if exists public.guard_review();
--   commit;
-- =============================================================================
