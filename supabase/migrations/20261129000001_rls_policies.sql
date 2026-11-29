-- =============================================================================
-- SkillSwap — enable Row Level Security and grant each screen exactly the
-- access it actually uses.
--
-- Run once, in the Supabase dashboard -> SQL Editor (this needs database owner
-- rights; the anonymous key in the app cannot run DDL). Takes a second or two.
--
-- Why: with RLS off, the anonymous key that ships inside the app can read every
-- row of every table — including users.password_hash and sessions.meeting_link.
-- RLS is evaluated per row inside PostgreSQL, so a client can only ever see rows
-- a policy allows, whatever query it sends.
--
-- What each policy below is derived from: every supabase.from(...) call in src/
-- on 29 Nov 2026 (commit 17cd344). Nothing here matches a query the app does not
-- make, and no query the app makes is left uncovered:
--
--   users              index.tsx insert · auth_context/users/home/profile/
--                      lecturerProfile select · profile update
--   skills             post.tsx list, lookup, insert
--   offered_skills     explore/home/detailPost/post/lecturerProfile select ·
--                      post.tsx insert and delete
--   swap_requests      detailPost insert · session.tsx accept/decline/cancel ·
--                      home/messages/session/lecturerProfile select
--   sessions           session.tsx insert (on accept) and update (on cancel) ·
--                      session/home/detailPost select
--   reviews            session.tsx insert · lecturerProfile/detailPost select
--   wallet_transactions wallet.tsx select only — the client never writes here
--
-- Rollback is at the bottom of this file.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Helpers
--
-- The app identifies a person by users.id (an integer) while Supabase Auth knows
-- them by auth.uid() (a uuid). These functions bridge the two. They run as the
-- database owner, so they can read the tables regardless of the policies being
-- defined, which also prevents a policy from querying its own table in a loop.
-- -----------------------------------------------------------------------------

create or replace function public.current_user_id()
returns integer
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select id from public.users where auth_id = auth.uid() limit 1
$$;

create or replace function public.is_request_participant(request_id integer)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.swap_requests r
     where r.id = request_id
       and (r.requester_id = public.current_user_id()
            or r.receiver_id = public.current_user_id())
  )
$$;

create or replace function public.is_request_receiver(request_id integer)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.swap_requests r
     where r.id = request_id
       and r.receiver_id = public.current_user_id()
  )
$$;

-- The tutor profile shows how many bookings a tutor has accepted. Under RLS the
-- profile screen cannot count another person's rows directly, so it asks this
-- function for the number instead of reading the rows.
create or replace function public.tutor_accepted_count(tutor_id integer)
returns bigint
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select count(*)
    from public.swap_requests r
   where r.receiver_id = tutor_id
     and r.status = 'ACCEPTED'
$$;

revoke all on function public.current_user_id() from public;
revoke all on function public.is_request_participant(integer) from public;
revoke all on function public.is_request_receiver(integer) from public;
revoke all on function public.tutor_accepted_count(integer) from public;
grant execute on function public.current_user_id() to authenticated;
grant execute on function public.is_request_participant(integer) to authenticated;
grant execute on function public.is_request_receiver(integer) to authenticated;
grant execute on function public.tutor_accepted_count(integer) to authenticated;

-- -----------------------------------------------------------------------------
-- 2. Turn RLS on. From this line on, a table with no policy returns no rows.
-- -----------------------------------------------------------------------------
alter table public.users               enable row level security;
alter table public.skills              enable row level security;
alter table public.offered_skills      enable row level security;
alter table public.swap_requests       enable row level security;
alter table public.sessions            enable row level security;
alter table public.wallet_transactions enable row level security;
alter table public.reviews             enable row level security;

-- -----------------------------------------------------------------------------
-- 3. users — profiles are readable by any signed-in user (listings show tutor
--    names, avatars and bios), but only the owner may change a row, and a new
--    row may only be created for the caller's own auth id.
-- -----------------------------------------------------------------------------
drop policy if exists users_select_authenticated on public.users;
create policy users_select_authenticated on public.users
  for select to authenticated
  using (true);

drop policy if exists users_update_own on public.users;
create policy users_update_own on public.users
  for update to authenticated
  using (auth_id = auth.uid())
  with check (auth_id = auth.uid());

drop policy if exists users_insert_own on public.users;
create policy users_insert_own on public.users
  for insert to authenticated
  with check (auth_id = auth.uid());

-- -----------------------------------------------------------------------------
-- 4. skills — the catalogue is public to signed-in users; publishing a new
--    skill name is allowed, because post.tsx creates one on demand.
-- -----------------------------------------------------------------------------
drop policy if exists skills_select_authenticated on public.skills;
create policy skills_select_authenticated on public.skills
  for select to authenticated
  using (true);

drop policy if exists skills_insert_authenticated on public.skills;
create policy skills_insert_authenticated on public.skills
  for insert to authenticated
  with check (true);

-- -----------------------------------------------------------------------------
-- 5. offered_skills — listings are public to signed-in users; only the owner
--    may create, change or delete one.
-- -----------------------------------------------------------------------------
drop policy if exists offered_skills_select_authenticated on public.offered_skills;
create policy offered_skills_select_authenticated on public.offered_skills
  for select to authenticated
  using (true);

drop policy if exists offered_skills_insert_own on public.offered_skills;
create policy offered_skills_insert_own on public.offered_skills
  for insert to authenticated
  with check (user_id = public.current_user_id());

drop policy if exists offered_skills_update_own on public.offered_skills;
create policy offered_skills_update_own on public.offered_skills
  for update to authenticated
  using (user_id = public.current_user_id())
  with check (user_id = public.current_user_id());

drop policy if exists offered_skills_delete_own on public.offered_skills;
create policy offered_skills_delete_own on public.offered_skills
  for delete to authenticated
  using (user_id = public.current_user_id());

-- -----------------------------------------------------------------------------
-- 6. swap_requests — a request is visible only to the two people in it. The
--    learner creates it, and both sides may update it (the tutor accepts or
--    declines, either side cancels).
-- -----------------------------------------------------------------------------
drop policy if exists swap_requests_select_participant on public.swap_requests;
create policy swap_requests_select_participant on public.swap_requests
  for select to authenticated
  using (requester_id = public.current_user_id() or receiver_id = public.current_user_id());

drop policy if exists swap_requests_insert_requester on public.swap_requests;
create policy swap_requests_insert_requester on public.swap_requests
  for insert to authenticated
  with check (requester_id = public.current_user_id());

drop policy if exists swap_requests_update_participant on public.swap_requests;
create policy swap_requests_update_participant on public.swap_requests
  for update to authenticated
  using (requester_id = public.current_user_id() or receiver_id = public.current_user_id())
  with check (requester_id = public.current_user_id() or receiver_id = public.current_user_id());

-- -----------------------------------------------------------------------------
-- 7. sessions — created by the tutor who accepts a request, visible only to the
--    two participants, cancellable by either. The meeting link lives here, so
--    this policy is what keeps it private.
-- -----------------------------------------------------------------------------
drop policy if exists sessions_select_participant on public.sessions;
create policy sessions_select_participant on public.sessions
  for select to authenticated
  using (public.is_request_participant(swap_request_id));

drop policy if exists sessions_insert_receiver on public.sessions;
create policy sessions_insert_receiver on public.sessions
  for insert to authenticated
  with check (public.is_request_receiver(swap_request_id));

drop policy if exists sessions_update_participant on public.sessions;
create policy sessions_update_participant on public.sessions
  for update to authenticated
  using (public.is_request_participant(swap_request_id))
  with check (public.is_request_participant(swap_request_id));

-- -----------------------------------------------------------------------------
-- 8. reviews — a tutor's reviews are shown to anyone signed in; only the
--    reviewer may write one, and only as themselves.
-- -----------------------------------------------------------------------------
drop policy if exists reviews_select_authenticated on public.reviews;
create policy reviews_select_authenticated on public.reviews
  for select to authenticated
  using (true);

drop policy if exists reviews_insert_own on public.reviews;
create policy reviews_insert_own on public.reviews
  for insert to authenticated
  with check (reviewer_id = public.current_user_id());

-- -----------------------------------------------------------------------------
-- 9. wallet_transactions — a person sees only their own ledger, and the client
--    writes none of it: settlement belongs in a database function or the
--    service role, both of which bypass RLS. Deliberately no insert, update or
--    delete policy: a client cannot mint or alter a coin entry.
-- -----------------------------------------------------------------------------
drop policy if exists wallet_transactions_select_own on public.wallet_transactions;
create policy wallet_transactions_select_own on public.wallet_transactions
  for select to authenticated
  using (user_id = public.current_user_id());

commit;

-- =============================================================================
-- 10. Optional, and destructive — do this only after the app has been checked
--     above. No screen reads it: password_hash holds the demonstration accounts'
--     passwords in plain text, which nothing needs, because sign-in goes through
--     Supabase Auth.
--
--     alter table public.users drop column password_hash;
-- =============================================================================

-- =============================================================================
-- 11. Checks to run straight after the script (SQL editor, runs as owner so it
--     shows everything; the app cannot).
--
--   -- every table should report rowsecurity = true
--   select tablename, rowsecurity from pg_tables
--    where schemaname = 'public' order by tablename;
--
--   -- count the policies per table; each should be non-zero
--   select tablename, count(*) from pg_policies
--    where schemaname = 'public' group by tablename order by tablename;
-- =============================================================================

-- =============================================================================
-- 12. Rollback — puts the project back exactly as it was. Exposing the data
--     again is the intent, so only use it to undo a mistake.
--
--   begin;
--   drop policy if exists users_select_authenticated          on public.users;
--   drop policy if exists users_update_own                    on public.users;
--   drop policy if exists users_insert_own                    on public.users;
--   drop policy if exists skills_select_authenticated          on public.skills;
--   drop policy if exists skills_insert_authenticated          on public.skills;
--   drop policy if exists offered_skills_select_authenticated  on public.offered_skills;
--   drop policy if exists offered_skills_insert_own            on public.offered_skills;
--   drop policy if exists offered_skills_update_own            on public.offered_skills;
--   drop policy if exists offered_skills_delete_own            on public.offered_skills;
--   drop policy if exists swap_requests_select_participant     on public.swap_requests;
--   drop policy if exists swap_requests_insert_requester       on public.swap_requests;
--   drop policy if exists swap_requests_update_participant     on public.swap_requests;
--   drop policy if exists sessions_select_participant          on public.sessions;
--   drop policy if exists sessions_insert_receiver             on public.sessions;
--   drop policy if exists sessions_update_participant          on public.sessions;
--   drop policy if exists reviews_select_authenticated         on public.reviews;
--   drop policy if exists reviews_insert_own                   on public.reviews;
--   drop policy if exists wallet_transactions_select_own       on public.wallet_transactions;
--   alter table public.users               disable row level security;
--   alter table public.skills              disable row level security;
--   alter table public.offered_skills      disable row level security;
--   alter table public.swap_requests       disable row level security;
--   alter table public.sessions            disable row level security;
--   alter table public.wallet_transactions disable row level security;
--   alter table public.reviews             disable row level security;
--   commit;
-- =============================================================================
