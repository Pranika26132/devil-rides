-- Every upcoming ride for the public lists (homepage and /rides/all).
-- Safe for signed-out visitors: time, destination, seats and first names only.
-- No last names, class years, emails or contact info.
-- Rides that have already left drop out automatically (leave_at >= now()).

create or replace function public.public_upcoming_rides(p_destination text default null)
returns table (
  id uuid,
  destination text,
  direction text,
  leave_at timestamptz,
  capacity smallint,
  member_count int,
  first_names text[]
)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, r.destination, r.direction, r.leave_at, r.capacity,
         count(m.user_id)::int,
         coalesce(array_agg(p.first_name order by m.joined_at) filter (where p.first_name is not null), '{}')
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

revoke execute on function public.public_upcoming_rides(text) from public, anon;
grant execute on function public.public_upcoming_rides(text) to anon, authenticated;
