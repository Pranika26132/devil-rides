-- ════════════════════════════════════════════════════════════════════════════
-- Rides survive account deletion.
--
-- Deleting an account (Profile page, Supabase dashboard, or SQL such as the
-- guest clean-up in the README) deletes the profile, which cascades to the
-- user's trips and ride memberships. For every ride the user created:
--   • someone else is still in it → the member who joined earliest takes over
--   • nobody else is in it         → the ride is deleted
-- Other people's rides are never deleted, only left.
--
-- This also holds when several accounts are deleted in one statement: a
-- member whose profile is already gone is never picked as the new creator.
--
-- Safe to run more than once.
-- ════════════════════════════════════════════════════════════════════════════

-- Before a profile goes: hand over or delete the rides it created.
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
      delete from public.rides where id = rid;
    else
      update public.rides set creator_id = next_owner where id = rid;
    end if;
  end loop;
  return old;
end;
$$;

drop trigger if exists handoff_rides_before_profile_delete on public.profiles;
create trigger handoff_rides_before_profile_delete
  before delete on public.profiles
  for each row execute function public.handoff_rides_before_profile_delete();

-- When someone leaves (or their trip or account is deleted): delete the ride
-- if it's now empty; hand it over if the creator left. Same as before, but
-- only members whose profile still exists can take over.
create or replace function public.after_member_removed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  next_owner uuid;
begin
  select m.user_id into next_owner
    from public.ride_members m
    join public.profiles p on p.id = m.user_id
   where m.ride_id = old.ride_id
   order by m.joined_at, m.user_id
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

revoke execute on function
  public.handoff_rides_before_profile_delete(),
  public.after_member_removed()
from public, anon, authenticated;
