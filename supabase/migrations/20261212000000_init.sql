-- ════════════════════════════════════════════════════════════════════════════
-- Devil Rides: initial schema
--   • Duke-only sign-up (trigger on auth.users)
--   • profiles, contact_methods, trips, rides, ride_members, ride_interest, reports
--   • Row Level Security on every table
--   • Ride actions (create / join / leave / edit / interest) as Postgres functions
--     so capacity checks and membership changes are atomic.
-- ════════════════════════════════════════════════════════════════════════════

-- ── 1. Duke-only accounts ───────────────────────────────────────────────────
-- Database-level guard: nobody can create (or switch to) a non-@duke.edu account,
-- even by calling the Supabase Auth API directly.

create or replace function public.is_duke_email(email text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(lower(trim(email)) ~ '^[a-z0-9._%+\-]+@duke\.edu$', false);
$$;

create or replace function public.enforce_duke_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Guest (anonymous) accounts have no email and are allowed.
  if coalesce(new.email, '') <> '' and not public.is_duke_email(new.email) then
    raise exception 'Devil Rides is only for @duke.edu email addresses.'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

drop trigger if exists enforce_duke_email on auth.users;
create trigger enforce_duke_email
  before insert or update of email on auth.users
  for each row execute function public.enforce_duke_email();

-- Helper for RLS: the signed-in user's JWT email is a Duke address.
create or replace function public.jwt_is_duke()
returns boolean
language sql
stable
set search_path = ''
as $$
  select public.is_duke_email(auth.jwt() ->> 'email');
$$;

-- "Still active" = the Eastern calendar date hasn't passed yet.
create or replace function public.is_active_date(ts timestamptz)
returns boolean
language sql
stable
set search_path = ''
as $$
  select (ts at time zone 'America/New_York')::date
      >= (now() at time zone 'America/New_York')::date;
$$;

-- ── 2. Tables ───────────────────────────────────────────────────────────────

create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  first_name  text not null check (char_length(trim(first_name)) between 1 and 40),
  class_year  smallint check (class_year between 1950 and 2100),
  created_at  timestamptz not null default now()
);

create table public.contact_methods (
  user_id  uuid not null references public.profiles (id) on delete cascade,
  kind     text not null check (kind in ('duke_email', 'phone', 'instagram', 'other')),
  value    text not null check (char_length(trim(value)) between 1 and 100),
  shared   boolean not null default false,
  primary key (user_id, kind)
);

create table public.trips (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.profiles (id) on delete cascade,
  destination     text not null check (char_length(destination) between 1 and 40),
  -- 'to' = Duke → destination; 'from' = destination → Duke.
  direction       text not null default 'to' check (direction in ('to', 'from')),
  -- Going out: departure time. Coming back: arrival (landing) time.
  departure_at    timestamptz not null,
  -- Going out: time at the airport before departure. Coming back: time to get bags.
  buffer_min      integer not null check (buffer_min between 0 and 360),
  earliest_leave  timestamptz not null,
  latest_leave    timestamptz not null,
  created_at      timestamptz not null default now(),
  check (earliest_leave <= latest_leave),
  check (
    (direction = 'to'   and latest_leave < departure_at and departure_at - earliest_leave <= interval '24 hours')
    or
    (direction = 'from' and earliest_leave >= departure_at and latest_leave - departure_at <= interval '24 hours')
  )
);
create index trips_user_idx on public.trips (user_id);

create table public.rides (
  id           uuid primary key default gen_random_uuid(),
  -- Nullable: if the creator deletes their account, another member takes over.
  creator_id   uuid references public.profiles (id) on delete set null,
  destination  text not null check (char_length(destination) between 1 and 40),
  direction    text not null default 'to' check (direction in ('to', 'from')),
  leave_at     timestamptz not null,
  capacity     smallint not null default 4 check (capacity in (4, 6)),
  status       text not null default 'open' check (status in ('open', 'closed')),
  created_at   timestamptz not null default now()
);
create index rides_dest_time_idx on public.rides (destination, direction, leave_at);

create table public.ride_members (
  ride_id         uuid not null references public.rides (id) on delete cascade,
  user_id         uuid not null references public.profiles (id) on delete cascade,
  -- One ride per trip. Deleting the trip removes you from the ride.
  trip_id         uuid unique references public.trips (id) on delete cascade,
  -- Copy of the member's window when they joined.
  earliest_leave  timestamptz not null,
  latest_leave    timestamptz not null,
  departure_at    timestamptz not null,
  joined_at       timestamptz not null default now(),
  primary key (ride_id, user_id)
);
create index ride_members_user_idx on public.ride_members (user_id);

create table public.ride_interest (
  ride_id         uuid not null references public.rides (id) on delete cascade,
  user_id         uuid not null references public.profiles (id) on delete cascade,
  trip_id         uuid not null references public.trips (id) on delete cascade,
  earliest_leave  timestamptz not null,
  latest_leave    timestamptz not null,
  created_at      timestamptz not null default now(),
  primary key (ride_id, user_id)
);

create table public.reports (
  id                uuid primary key default gen_random_uuid(),
  reporter_id       uuid references public.profiles (id) on delete set null,
  ride_id           uuid references public.rides (id) on delete set null,
  reported_user_id  uuid references public.profiles (id) on delete set null,
  reason            text not null check (char_length(trim(reason)) between 1 and 1000),
  created_at        timestamptz not null default now(),
  check (ride_id is not null or reported_user_id is not null)
);

-- ── 3. Membership helpers (security definer so RLS policies can use them
--       without recursing into ride_members' own policy) ─────────────────────

create or replace function public.is_ride_member(rid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.ride_members
    where ride_id = rid and user_id = auth.uid()
  );
$$;

create or replace function public.shares_ride_with(other uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.ride_members me
    join public.ride_members them on them.ride_id = me.ride_id
    where me.user_id = auth.uid() and them.user_id = other
  );
$$;

-- ── 4. Row Level Security ──────────────────────────────────────────────────

alter table public.profiles        enable row level security;
alter table public.contact_methods enable row level security;
alter table public.trips           enable row level security;
alter table public.rides           enable row level security;
alter table public.ride_members    enable row level security;
alter table public.ride_interest   enable row level security;
alter table public.reports         enable row level security;

-- Signed-out visitors get nothing directly (the landing counter uses a function).
revoke all on public.profiles, public.contact_methods, public.trips, public.rides,
              public.ride_members, public.ride_interest, public.reports from anon;

-- profiles: anyone signed in sees first name + class year (no contact info lives here).
create policy "profiles: read" on public.profiles
  for select to authenticated using (true);
create policy "profiles: create own" on public.profiles
  for insert to authenticated with check (id = auth.uid() and public.jwt_is_duke());
create policy "profiles: update own" on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
create policy "profiles: delete own" on public.profiles
  for delete to authenticated using (id = auth.uid());

-- contact_methods: THE privacy rule. You see your own, plus shared methods of
-- people who are in a ride with you. Nobody else, ever.
create policy "contacts: read own or ride-mates' shared" on public.contact_methods
  for select to authenticated
  using (user_id = auth.uid() or (shared and public.shares_ride_with(user_id)));
create policy "contacts: create own" on public.contact_methods
  for insert to authenticated with check (user_id = auth.uid());
create policy "contacts: update own" on public.contact_methods
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "contacts: delete own" on public.contact_methods
  for delete to authenticated using (user_id = auth.uid());

-- trips: private to their owner.
create policy "trips: read own" on public.trips
  for select to authenticated using (user_id = auth.uid());
create policy "trips: create own" on public.trips
  for insert to authenticated with check (user_id = auth.uid() and public.jwt_is_duke());
create policy "trips: delete own" on public.trips
  for delete to authenticated using (user_id = auth.uid());

-- rides: open rides are listed for everyone signed in; closed rides only for members.
-- All changes go through the functions in section 6.
create policy "rides: read open or mine" on public.rides
  for select to authenticated
  using (status = 'open' or public.is_ride_member(id) or creator_id = auth.uid());

-- ride_members: visible for open rides (so the list can show "Alex '27, Sam +1")
-- and to fellow members. Contact info is NOT here; it stays in contact_methods.
create policy "members: read" on public.ride_members
  for select to authenticated
  using (
    public.is_ride_member(ride_id)
    or exists (select 1 from public.rides r where r.id = ride_id and r.status = 'open')
  );

-- ride_interest: the interested person and the ride's creator.
create policy "interest: read own or as creator" on public.ride_interest
  for select to authenticated
  using (
    user_id = auth.uid()
    or exists (select 1 from public.rides r where r.id = ride_id and r.creator_id = auth.uid())
  );
create policy "interest: delete own" on public.ride_interest
  for delete to authenticated using (user_id = auth.uid());

-- reports: write-only for users; admins read them with the service key on /stats.
create policy "reports: create" on public.reports
  for insert to authenticated with check (reporter_id = auth.uid());

-- ── 5. Triggers: rate limits and ride clean-up ─────────────────────────────

create or replace function public.rate_limit_trips()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.trips
      where user_id = new.user_id and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'You''re adding trips too quickly. Try again in a bit.'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger rate_limit_trips before insert on public.trips
  for each row execute function public.rate_limit_trips();

create or replace function public.rate_limit_rides()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.rides
      where creator_id = new.creator_id and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'You''re posting rides too quickly. Try again in a bit.'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger rate_limit_rides before insert on public.rides
  for each row execute function public.rate_limit_rides();

-- When someone leaves: delete empty rides, and hand the ride to the
-- longest-standing member if the creator left.
create or replace function public.after_member_removed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  next_owner uuid;
begin
  select user_id into next_owner
  from public.ride_members
  where ride_id = old.ride_id
  order by joined_at, user_id
  limit 1;

  if next_owner is null then
    delete from public.rides where id = old.ride_id;
  else
    update public.rides
       set creator_id = next_owner
     where id = old.ride_id
       and (creator_id is null or creator_id = old.user_id);
  end if;
  return null;
end;
$$;
create trigger after_member_removed after delete on public.ride_members
  for each row execute function public.after_member_removed();

-- ── 6. Ride actions ────────────────────────────────────────────────────────

-- Turn one of my trips into a new ride (and join it).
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

  -- Default time: going out, the latest you can leave (sleep in);
  -- coming back, as soon as you're ready (no waiting around).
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

-- Join a ride with one of my trips. If the trip is already in another ride and
-- p_leave_current is true, leave that ride first.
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

  -- Lock the ride row so two people can't take the last seat at once.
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
  if current_ride is not null then
    if not p_leave_current then
      raise exception 'ALREADY_IN_RIDE' using hint = current_ride::text;
    end if;
    delete from public.ride_members where ride_id = current_ride and user_id = auth.uid();
  end if;

  select count(*) into member_count from public.ride_members where ride_id = r.id;
  if member_count >= r.capacity then raise exception 'This ride is full.'; end if;

  insert into public.ride_members (ride_id, user_id, trip_id, earliest_leave, latest_leave, departure_at)
  values (r.id, auth.uid(), t.id, t.earliest_leave, t.latest_leave, t.departure_at);

  delete from public.ride_interest where ride_id = r.id and user_id = auth.uid();
end;
$$;

create or replace function public.leave_ride(p_ride_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Please sign in.'; end if;
  delete from public.ride_members where ride_id = p_ride_id and user_id = auth.uid();
end;
$$;

-- Creator-only edits. Pass null to keep a field unchanged.
create or replace function public.update_ride(
  p_ride_id uuid,
  p_leave_at timestamptz default null,
  p_capacity smallint default null,
  p_status text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.rides;
  member_count int;
begin
  select * into r from public.rides where id = p_ride_id for update;
  if not found or r.creator_id is distinct from auth.uid() then
    raise exception 'Only the ride''s creator can change it.';
  end if;
  if p_capacity is not null then
    select count(*) into member_count from public.ride_members where ride_id = r.id;
    if p_capacity < member_count then
      raise exception 'There are already % people in this ride.', member_count;
    end if;
  end if;
  update public.rides set
    leave_at = coalesce(p_leave_at, leave_at),
    capacity = coalesce(p_capacity, capacity),
    status   = coalesce(p_status, status)
  where id = r.id;
end;
$$;

-- "I'm interested" in a ride that's outside my window.
create or replace function public.express_interest(p_ride_id uuid, p_trip_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.trips;
begin
  if auth.uid() is null then raise exception 'Please sign in.'; end if;
  select * into t from public.trips where id = p_trip_id and user_id = auth.uid();
  if not found then raise exception 'Trip not found.'; end if;
  if not exists (select 1 from public.rides
                 where id = p_ride_id and status = 'open'
                   and destination = t.destination and direction = t.direction) then
    raise exception 'Ride not found.';
  end if;
  insert into public.ride_interest (ride_id, user_id, trip_id, earliest_leave, latest_leave)
  values (p_ride_id, auth.uid(), t.id, t.earliest_leave, t.latest_leave)
  on conflict (ride_id, user_id) do update
    set trip_id = excluded.trip_id,
        earliest_leave = excluded.earliest_leave,
        latest_leave = excluded.latest_leave,
        created_at = now();
end;
$$;

-- Ride list for visitors who haven't signed in yet: times and seat counts
-- only. No names, no user ids.
create or replace function public.public_rides(
  p_destination text,
  p_from timestamptz,
  p_to timestamptz,
  p_direction text default 'to'
)
returns table (
  id uuid,
  leave_at timestamptz,
  capacity smallint,
  member_count int,
  group_earliest timestamptz,
  group_latest timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, r.leave_at, r.capacity,
         count(m.user_id)::int, max(m.earliest_leave), min(m.latest_leave)
  from public.rides r
  left join public.ride_members m on m.ride_id = r.id
  where r.status = 'open'
    and r.destination = p_destination
    and r.direction = p_direction
    and r.leave_at >= greatest(p_from, now())
    and r.leave_at < p_to
  group by r.id
  order by r.leave_at
  limit 100;
$$;

-- Public counter for the landing page (no personal data).
create or replace function public.public_user_count()
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select count(*) from public.profiles;
$$;

-- ── 7. Function permissions ────────────────────────────────────────────────

revoke execute on function
  public.create_ride(uuid, smallint, timestamptz),
  public.join_ride(uuid, uuid, boolean),
  public.leave_ride(uuid),
  public.update_ride(uuid, timestamptz, smallint, text),
  public.express_interest(uuid, uuid),
  public.is_ride_member(uuid),
  public.shares_ride_with(uuid),
  public.public_user_count(),
  public.public_rides(text, timestamptz, timestamptz, text)
from public, anon;

grant execute on function
  public.create_ride(uuid, smallint, timestamptz),
  public.join_ride(uuid, uuid, boolean),
  public.leave_ride(uuid),
  public.update_ride(uuid, timestamptz, smallint, text),
  public.express_interest(uuid, uuid),
  public.is_ride_member(uuid),
  public.shares_ride_with(uuid)
to authenticated;

grant execute on function
  public.public_user_count(),
  public.public_rides(text, timestamptz, timestamptz, text)
to anon, authenticated;

-- Trigger-only functions should not be callable directly.
revoke execute on function
  public.enforce_duke_email(),
  public.rate_limit_trips(),
  public.rate_limit_rides(),
  public.after_member_removed()
from public, anon, authenticated;
