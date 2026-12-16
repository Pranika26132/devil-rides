-- ════════════════════════════════════════════════════════════════════════════
-- Rides are never deleted automatically.
--
--   • A ride that empties out (last person leaves, deletes their trip, or
--     deletes their account) is marked 'cancelled' instead of being deleted.
--     If anyone else is still in it, the earliest to join becomes the creator.
--   • Past rides were never deleted by date and still aren't: the site hides
--     them by leave_at, and cancelled ones by status.
--   • rides.peak_members and ride_history remember who was matched, so /stats
--     doesn't drop when people later delete trips or accounts. When an account
--     is deleted, its id in ride_history is swapped for a random one.
--   • rides.is_test marks rides posted by the e2e pass (QATEST-…), which
--     /stats ignores.
--
-- Replaces the functions from 20261214000000_rides_survive_account_deletion.sql
-- (works whether or not that one was run). Safe to run more than once; run it
-- again if you ever re-run an older migration. Deletes nothing.
-- ════════════════════════════════════════════════════════════════════════════

-- ── 1. Columns and history table ───────────────────────────────────────────

alter table public.rides drop constraint if exists rides_status_check;
alter table public.rides add constraint rides_status_check
  check (status in ('open', 'closed', 'cancelled'));

-- The most people ever in the ride at once. Only goes up.
alter table public.rides add column if not exists peak_members smallint not null default 0;
alter table public.rides add column if not exists is_test boolean not null default false;

-- Everyone who was ever in a ride. rider_id deliberately has no foreign key,
-- so it outlives the account (as a random id, see section 3).
create table if not exists public.ride_history (
  ride_id   uuid not null references public.rides (id) on delete cascade,
  rider_id  uuid not null,
  joined_at timestamptz not null default now(),
  primary key (ride_id, rider_id)
);
create index if not exists ride_history_rider_idx on public.ride_history (rider_id);
alter table public.ride_history enable row level security;
revoke all on public.ride_history from anon, authenticated;

-- ── 2. Record history as people post and join ──────────────────────────────

create or replace function public.rides_set_is_test()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.is_test := exists (
    select 1 from public.profiles where id = new.creator_id and first_name like 'QATEST-%'
  );
  return new;
end;
$$;

drop trigger if exists rides_set_is_test on public.rides;
create trigger rides_set_is_test before insert on public.rides
  for each row execute function public.rides_set_is_test();

create or replace function public.record_ride_history()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.ride_history (ride_id, rider_id, joined_at)
  values (new.ride_id, new.user_id, new.joined_at)
  on conflict do nothing;
  update public.rides r
     set peak_members = greatest(r.peak_members,
           (select count(*) from public.ride_members m where m.ride_id = r.id))
   where r.id = new.ride_id;
  return null;
end;
$$;

drop trigger if exists record_ride_history on public.ride_members;
create trigger record_ride_history after insert on public.ride_members
  for each row execute function public.record_ride_history();

-- Backfill from the rides that exist today.
insert into public.ride_history (ride_id, rider_id, joined_at)
select ride_id, user_id, joined_at from public.ride_members
on conflict do nothing;

update public.rides r
   set peak_members = m.n
  from (select ride_id, count(*) as n from public.ride_members group by ride_id) m
 where m.ride_id = r.id and r.peak_members < m.n;

update public.rides r
   set is_test = true
  from public.profiles p
 where p.id = r.creator_id and p.first_name like 'QATEST-%' and not r.is_test;

-- ── 3. Hand over or cancel, never delete ───────────────────────────────────

-- Before a profile goes (Profile page, dashboard, or SQL).
create or replace function public.handoff_rides_before_profile_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  rid uuid;
  next_owner uuid;
begin
  for rid in select id from public.rides where creator_id = old.id for update loop
    select m.user_id into next_owner
      from public.ride_members m
      join public.profiles p on p.id = m.user_id -- skips profiles deleted earlier in this statement
     where m.ride_id = rid and m.user_id <> old.id
     order by m.joined_at, m.user_id
     limit 1;

    if next_owner is null then
      update public.rides set status = 'cancelled', creator_id = null where id = rid;
    else
      update public.rides set creator_id = next_owner where id = rid;
    end if;
  end loop;

  -- Keep the count, forget the person.
  update public.ride_history h
     set rider_id = anon.id
    from (select gen_random_uuid() as id) anon
   where h.rider_id = old.id;
  return old;
end;
$$;

drop trigger if exists handoff_rides_before_profile_delete on public.profiles;
create trigger handoff_rides_before_profile_delete
  before delete on public.profiles
  for each row execute function public.handoff_rides_before_profile_delete();

-- When someone leaves (or their trip or account is deleted).
create or replace function public.after_member_removed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  next_owner uuid;
begin
  -- Wait for anyone joining right now, so their ride isn't cancelled under them.
  perform 1 from public.rides where id = old.ride_id for update;

  select m.user_id into next_owner
    from public.ride_members m
    join public.profiles p on p.id = m.user_id
   where m.ride_id = old.ride_id
   order by m.joined_at, m.user_id
   limit 1;

  if next_owner is null then
    update public.rides set status = 'cancelled' where id = old.ride_id;
  else
    update public.rides
       set creator_id = next_owner
     where id = old.ride_id
       and (creator_id is null or creator_id = old.user_id);
  end if;
  return null;
end;
$$;

drop trigger if exists after_member_removed on public.ride_members;
create trigger after_member_removed after delete on public.ride_members
  for each row execute function public.after_member_removed();

-- Same as before, but a cancelled ride stays cancelled.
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
  if r.status = 'cancelled' then raise exception 'This ride was cancelled.'; end if;
  if p_status is not null and p_status not in ('open', 'closed') then
    raise exception 'Unknown status.';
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

-- ── 4. Numbers for /stats ──────────────────────────────────────────────────
-- { matched: people ever in a ride of 2+,
--   groups: [{ destination, people, rides }] for rides that reached 2+ }
-- Fares live in the app (lib/destinations.ts), so it works out money saved.

create or replace function public.ride_stats()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'matched', (
      select count(distinct h.rider_id)
        from public.ride_history h
        join public.rides r on r.id = h.ride_id
       where r.peak_members >= 2 and not r.is_test
    ),
    'groups', coalesce((
      select jsonb_agg(jsonb_build_object('destination', g.destination, 'people', g.peak_members, 'rides', g.n))
        from (
          select destination, peak_members, count(*) as n
            from public.rides
           where peak_members >= 2 and not is_test
           group by destination, peak_members
        ) g
    ), '[]'::jsonb)
  );
$$;

revoke execute on function
  public.ride_stats(),
  public.rides_set_is_test(),
  public.record_ride_history(),
  public.handoff_rides_before_profile_delete(),
  public.after_member_removed()
from public, anon, authenticated;
grant execute on function public.ride_stats() to service_role; -- the server's secret key
