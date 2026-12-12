// Server-side data loading for rides. RLS decides what each user can see.

import type { SupabaseClient } from "@supabase/supabase-js";
import { MATCH_SEARCH_HOURS } from "./constants";
import type { MemberWindow } from "./matching";
import type { Profile, Ride, RideMember } from "./types";
import { displayName } from "./types";

export interface RideWithMembers extends Ride {
  members: (RideMember & { profile: Pick<Profile, "first_name" | "class_year"> | null })[];
}

const RIDE_SELECT =
  "id, creator_id, destination, pickup_spot, pickup_note, leave_at, capacity, status, created_at, " +
  "ride_members(ride_id, user_id, trip_id, earliest_leave, latest_leave, departure_at, joined_at, profiles(first_name, class_year))";

type RawRide = Ride & {
  ride_members: (RideMember & { profiles: Pick<Profile, "first_name" | "class_year"> | null })[];
};

function normalize(r: RawRide): RideWithMembers {
  const { ride_members, ...ride } = r;
  return {
    ...ride,
    members: (ride_members ?? [])
      .map(({ profiles, ...m }) => ({ ...m, profile: profiles }))
      .sort((a, b) => a.joined_at.localeCompare(b.joined_at)),
  };
}

/** Open rides to a destination leaving in the 24 hours before a departure. */
export async function loadCandidateRides(
  supabase: SupabaseClient,
  destination: string,
  departure: Date,
): Promise<RideWithMembers[]> {
  const from = new Date(departure.getTime() - MATCH_SEARCH_HOURS * 3600_000);
  const { data, error } = await supabase
    .from("rides")
    .select(RIDE_SELECT)
    .eq("destination", destination)
    .eq("status", "open")
    .gte("leave_at", from.toISOString())
    .lt("leave_at", departure.toISOString())
    .gte("leave_at", new Date().toISOString())
    .order("leave_at")
    .limit(100);
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown as RawRide[]).map(normalize);
}

export async function loadRide(supabase: SupabaseClient, id: string): Promise<RideWithMembers | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data, error } = await supabase.from("rides").select(RIDE_SELECT).eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? normalize(data as unknown as RawRide) : null;
}

export function memberWindows(ride: RideWithMembers): MemberWindow[] {
  return ride.members.map((m) => ({
    userId: m.user_id,
    name: m.profile ? m.profile.first_name : "Someone",
    earliest: new Date(m.earliest_leave),
    latest: new Date(m.latest_leave),
  }));
}

export function memberNames(ride: RideWithMembers): string {
  const names = ride.members.map((m) => (m.profile ? displayName(m.profile) : "Someone"));
  if (names.length <= 3) return names.join(", ");
  return `${names.slice(0, 2).join(", ")} +${names.length - 2}`;
}

/** Turn a Postgres error from our ride functions into something friendly. */
export function friendlyDbError(message: string): string {
  if (/ALREADY_IN_RIDE/.test(message)) return "You're already in a ride for this trip.";
  if (/row-level security|permission denied/i.test(message)) return "You don't have permission to do that.";
  return message;
}
