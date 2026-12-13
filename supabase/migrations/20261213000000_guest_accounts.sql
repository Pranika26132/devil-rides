-- ════════════════════════════════════════════════════════════════════════════
-- Guest accounts (Supabase anonymous sign-ins) + "Verified Duke student" badge.
--
--   • Guests (auth.users.is_anonymous, no email) can do everything a signed-in
--     user could before, but only on their own data. Same RLS, same functions.
--   • An email can still only ever be @duke.edu (or a local test address),
--     including a pending email change (how a guest verifies).
--   • profiles.verified is computed by the database from auth.users. Users
--     can't set it themselves.
--   • profiles.contacts_verified_only: "Only share my contact info with
--     verified Duke students" (verified users only).
--   • Rate limits per user on posting, joining and reporting; tighter for guests.
--
-- Safe to run more than once.
-- ════════════════════════════════════════════════════════════════════════════

-- ── 1. Duke-only emails, guests allowed ────────────────────────────────────
-- A guest has no email. When they verify, Supabase stores the new address in
-- email_change until they click the link, then moves it to email. Both must be
-- Duke. Only checked when the value actually changes, so unrelated updates
-- (e.g. last sign-in time) never trip it.

create or replace function public.enforce_duke_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(new.email, '') <> ''
     and (tg_op = 'INSERT' or new.email is distinct from old.email)
     and not public.is_allowed_email(new.email) then
    raise exception 'Devil Rides is only for @duke.edu email addresses.'
      using errcode = 'check_violation';
  end if;
  if coalesce(new.email_change, '') <> ''
     and (tg_op = 'INSERT' or new.email_change is distinct from old.email_change)
     and not public.is_allowed_email(new.email_change) then
    raise exception 'Devil Rides is only for @duke.edu email addresses.'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

drop trigger if exists enforce_duke_email on auth.users;
create trigger enforce_duke_email
  before insert or update of email, email_change on auth.users
  for each row execute function public.enforce_duke_email();

-- The caller may use the app: a guest, or signed in with an allowed email.
create or replace function public.jwt_can_use_app()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false)
      or public.is_allowed_email(auth.jwt() ->> 'email');
$$;

revoke all on function public.jwt_can_use_app() from public, anon;
grant execute on function public.jwt_can_use_app() to authenticated;

drop policy if exists "profiles: create own" on public.profiles;
create policy "profiles: create own" on public.profiles
  for insert to authenticated with check (id = auth.uid() and public.jwt_can_use_app());

drop policy if exists "trips: create own" on public.trips;
create policy "trips: create own" on public.trips
  for insert to authenticated with check (user_id = auth.uid() and public.jwt_can_use_app());

-- ── 2. Verified badge ──────────────────────────────────────────────────────

alter table public.profiles add column if not exists verified boolean not null default false;
alter table public.profiles add column if not exists contacts_verified_only boolean not null default false;

-- Verified = a confirmed, allowed (@duke.edu) email on a non-guest account.
create or replace function public.user_is_verified(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from auth.users u
    where u.id = uid
      and not coalesce(u.is_anonymous, false)
      and u.email_confirmed_at is not null
      and public.is_allowed_email(u.email)
  );
$$;

-- Whatever a client sends, `verified` is recomputed, and only verified users
-- can turn on "verified students only".
create or replace function public.profiles_set_verified()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.verified := public.user_is_verified(new.id);
  if not new.verified then
    new.contacts_verified_only := false;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_set_verified on public.profiles;
create trigger profiles_set_verified before insert or update on public.profiles
  for each row execute function public.profiles_set_verified();

-- When a guest confirms their Duke email (or any account's email changes),
-- refresh the badge and share the Duke email with their ride groups.
create or replace function public.sync_verified_from_auth()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles set verified = verified where id = new.id; -- trigger recomputes
  if public.user_is_verified(new.id) and exists (select 1 from public.profiles where id = new.id) then
    insert into public.contact_methods (user_id, kind, value, shared)
    values (new.id, 'duke_email', lower(trim(new.email)), true)
    on conflict (user_id, kind) do update set value = excluded.value;
  end if;
  return null;
end;
$$;

drop trigger if exists sync_verified_from_auth on auth.users;
create trigger sync_verified_from_auth
  after update of email, email_confirmed_at, is_anonymous on auth.users
  for each row execute function public.sync_verified_from_auth();

-- Backfill everyone who signed up with a Duke email before guests existed.
update public.profiles set verified = verified;

-- ── 3. Contact info: same-ride only, plus the owner's "verified only" choice ─

create or replace function public.may_see_contacts_of(owner uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not coalesce((select p.contacts_verified_only from public.profiles p where p.id = owner), false)
      or public.user_is_verified(auth.uid());
$$;

drop policy if exists "contacts: read own or ride-mates' shared" on public.contact_methods;
create policy "contacts: read own or ride-mates' shared" on public.contact_methods
  for select to authenticated
  using (
    user_id = auth.uid()
    or (shared and public.shares_ride_with(user_id) and public.may_see_contacts_of(user_id))
  );

-- ── 4. Rate limits ─────────────────────────────────────────────────────────
-- One row per post / join / report. Only the database writes or reads it.

create table if not exists public.rate_events (
  user_id     uuid not null references auth.users (id) on delete cascade,
  action      text not null,
  created_at  timestamptz not null default now()
);
create index if not exists rate_events_user_action_idx on public.rate_events (user_id, action, created_at);
alter table public.rate_events enable row level security;
revoke all on public.rate_events from anon, authenticated;

-- Limits per rolling hour / day:
--                 guest         verified
--   create_ride   3 / 8         5 / 20
--   join_ride     6 / 15        15 / 40
--   report        3 / 5         10 / 20
create or replace function public.hit_rate_limit(p_action text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  guest boolean;
  per_hour int;
  per_day int;
  n_hour int;
  n_day int;
begin
  if uid is null then raise exception 'Please sign in.'; end if;
  guest := not public.user_is_verified(uid);
  per_hour := case p_action
    when 'create_ride' then case when guest then 3 else 5 end
    when 'join_ride'   then case when guest then 6 else 15 end
    when 'report'      then case when guest then 3 else 10 end
  end;
  per_day := case p_action
    when 'create_ride' then case when guest then 8 else 20 end
    when 'join_ride'   then case when guest then 15 else 40 end
    when 'report'      then case when guest then 5 else 20 end
  end;
  if per_hour is null then raise exception 'Unknown action %', p_action; end if;

  select count(*) filter (where created_at > now() - interval '1 hour'), count(*)
    into n_hour, n_day
    from public.rate_events
   where user_id = uid and action = p_action and created_at > now() - interval '1 day';

  if n_hour >= per_hour or n_day >= per_day then
    raise exception '%', case p_action
      when 'create_ride' then 'You''re posting rides too quickly. Try again later.'
      when 'join_ride'   then 'You''re joining rides too quickly. Try again later.'
      else 'You''ve sent a lot of reports. Try again later.'
    end || case when guest then ' Verify your Duke email for higher limits.' else '' end
      using errcode = 'P0001';
  end if;

  insert into public.rate_events (user_id, action) values (uid, p_action);
  -- Keep the table small.
  delete from public.rate_events where user_id = uid and created_at < now() - interval '2 days';
end;
$$;

-- Ride functions: same as before, plus the rate limit.

create or replace function public.create_ride(
  p_trip_id uuid,
  p_capacity smallint default 4,
  p_leave_at timestamptz default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.trips;
  new_id uuid;
begin
  if auth.uid() is null then raise exception 'Please sign in.'; end if;

  select * into t from public.trips where id = p_trip_id and user_id = auth.uid();
  if not found then raise exception 'Trip not found.'; end if;
  if not public.is_active_date(t.departure_at) then raise exception 'That trip has already passed.'; end if;
  if exists (select 1 from public.ride_members where trip_id = t.id) then
    raise exception 'You''re already in a ride for this trip. Leave it first.';
  end if;

  perform public.hit_rate_limit('create_ride');

  insert into public.rides (creator_id, destination, direction, leave_at, capacity)
  values (auth.uid(), t.destination, t.direction,
          coalesce(p_leave_at, case when t.direction = 'from' then t.earliest_leave else t.latest_leave end),
          coalesce(p_capacity, 4))
  returning id into new_id;

  insert into public.ride_members (ride_id, user_id, trip_id, earliest_leave, latest_leave, departure_at)
  values (new_id, auth.uid(), t.id, t.earliest_leave, t.latest_leave, t.departure_at);

  return new_id;
end;
$$;

create or replace function public.join_ride(
  p_ride_id uuid,
  p_trip_id uuid,
  p_leave_current boolean default false
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.rides;
  t public.trips;
  current_ride uuid;
  member_count int;
begin
  if auth.uid() is null then raise exception 'Please sign in.'; end if;

  select * into r from public.rides where id = p_ride_id for update;
  if not found then raise exception 'Ride not found.'; end if;
  if r.status <> 'open' then raise exception 'This ride is closed.'; end if;
  if not public.is_active_date(r.leave_at) then raise exception 'This ride has already left.'; end if;

  select * into t from public.trips where id = p_trip_id and user_id = auth.uid();
  if not found then raise exception 'Trip not found.'; end if;
  if t.destination <> r.destination or t.direction <> r.direction then
    raise exception 'This ride goes somewhere else.';
  end if;

  if exists (select 1 from public.ride_members where ride_id = r.id and user_id = auth.uid()) then
    return; -- already in it
  end if;

  select ride_id into current_ride from public.ride_members where trip_id = t.id;
  if current_ride is not null and not p_leave_current then
    raise exception 'ALREADY_IN_RIDE' using hint = current_ride::text;
  end if;

  select count(*) into member_count from public.ride_members where ride_id = r.id;
  if member_count >= r.capacity then raise exception 'This ride is full.'; end if;

  perform public.hit_rate_limit('join_ride');

  if current_ride is not null then
    delete from public.ride_members where ride_id = current_ride and user_id = auth.uid();
  end if;

  insert into public.ride_members (ride_id, user_id, trip_id, earliest_leave, latest_leave, departure_at)
  values (r.id, auth.uid(), t.id, t.earliest_leave, t.latest_leave, t.departure_at);

  delete from public.ride_interest where ride_id = r.id and user_id = auth.uid();
end;
$$;

create or replace function public.rate_limit_reports()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.hit_rate_limit('report');
  return new;
end;
$$;

drop trigger if exists rate_limit_reports on public.reports;
create trigger rate_limit_reports before insert on public.reports
  for each row execute function public.rate_limit_reports();

-- ── 5. Public upcoming list: also says who is verified ─────────────────────
-- Return type changes, so drop and recreate.

drop function if exists public.public_upcoming_rides(text);
create function public.public_upcoming_rides(p_destination text default null)
returns table (
  id uuid,
  destination text,
  direction text,
  leave_at timestamptz,
  capacity smallint,
  member_count int,
  first_names text[],
  verified boolean[]
)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, r.destination, r.direction, r.leave_at, r.capacity,
         count(m.user_id)::int,
         coalesce(array_agg(p.first_name order by m.joined_at) filter (where p.first_name is not null), '{}'),
         coalesce(array_agg(p.verified order by m.joined_at) filter (where p.first_name is not null), '{}')
  from public.rides r
  left join public.ride_members m on m.ride_id = r.id
  left join public.profiles p on p.id = m.user_id
  where r.status = 'open'
    and r.leave_at >= now()
    and (p_destination is null or r.destination = p_destination)
  group by r.id
  order by r.leave_at, r.id
  limit 500;
$$;

-- ── 6. Function permissions ────────────────────────────────────────────────

revoke execute on function public.public_upcoming_rides(text) from public, anon;
grant execute on function public.public_upcoming_rides(text) to anon, authenticated;

revoke execute on function public.may_see_contacts_of(uuid) from public, anon;
grant execute on function public.may_see_contacts_of(uuid) to authenticated;

-- Internal only (called from other functions, triggers and policies' helpers).
revoke execute on function
  public.user_is_verified(uuid),
  public.hit_rate_limit(text),
  public.profiles_set_verified(),
  public.sync_verified_from_auth(),
  public.rate_limit_reports(),
  public.enforce_duke_email()
from public, anon, authenticated;
