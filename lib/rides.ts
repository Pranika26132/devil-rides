// Server-side data loading for rides. RLS decides what each user can see.

import type { SupabaseClient } from "@supabase/supabase-js";
import { MATCH_SEARCH_HOURS } from "./constants";
import { getPickupSpot } from "./destinations";
import { paramsToTrip, parseTrip, type TripFields } from "./trip";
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

/** Same search for signed-out visitors: no names, just times and seat counts. */
export async function loadPublicRides(
  supabase: SupabaseClient,
  destination: string,
  departure: Date,
): Promise<RideWithMembers[]> {
  const from = new Date(departure.getTime() - MATCH_SEARCH_HOURS * 3600_000);
  const { data, error } = await supabase.rpc("public_rides", {
    p_destination: destination,
    p_from: from.toISOString(),
    p_to: departure.toISOString(),
  });
  if (error) throw new Error(error.message);
  type Row = {
    id: string;
    pickup_spot: string;
    leave_at: string;
    capacity: number;
    member_count: number;
    group_earliest: string | null;
    group_latest: string | null;
  };
  return ((data ?? []) as Row[]).map((r) => ({
    id: r.id,
    creator_id: null,
    destination,
    pickup_spot: r.pickup_spot,
    pickup_note: null,
    leave_at: r.leave_at,
    capacity: r.capacity,
    status: "open" as const,
    created_at: r.leave_at,
    // Anonymous placeholders: one per member, sharing the group's window.
    members: Array.from({ length: r.member_count }, (_, i) => ({
      ride_id: r.id,
      user_id: `anon-${i}`,
      trip_id: null,
      earliest_leave: r.group_earliest ?? r.leave_at,
      latest_leave: r.group_latest ?? r.leave_at,
      departure_at: r.leave_at,
      joined_at: r.leave_at,
      profile: null,
    })),
  }));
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
  if (ride.members.every((m) => !m.profile)) {
    const n = ride.members.length;
    return `${n} Duke student${n === 1 ? "" : "s"}`;
  }
  const names = ride.members.map((m) => (m.profile ? displayName(m.profile) : "Someone"));
  if (names.length <= 3) return names.join(", ");
  return `${names.slice(0, 2).join(", ")} +${names.length - 2}`;
}

/** Turn a Postgres error from our ride functions into something friendly. */
export function friendlyDbError(message: string): string {
  if (/schema cache|relation .* does not exist/i.test(message)) {
    return "The database isn't set up yet. Run the SQL file from supabase/migrations/ in the Supabase SQL Editor (README step 3).";
  }
  if (/ALREADY_IN_RIDE/.test(message)) return "You're already in a ride for this trip.";
  if (/row-level security|permission denied/i.test(message)) return "You don't have permission to do that.";
  return message;
}

// ── Saving the browsed trip when the user books ─────────────────────────────

export type EnsureTripResult = { ok: true; tripId: string } | { ok: false; error: string };

/**
 * The trip lives in the URL while browsing. When the user joins or posts,
 * save it (or reuse an identical one they already saved).
 */
export async function ensureTrip(supabase: SupabaseClient, userId: string, tripQuery: string): Promise<EnsureTripResult> {
  const fields: TripFields | null = paramsToTrip(new URLSearchParams(tripQuery));
  if (!fields) return { ok: false, error: "Trip details are missing. Please add your trip again." };
  if (!getPickupSpot(fields.pickupSpot)) return { ok: false, error: "Pick a pickup spot." };
  const parsed = parseTrip(fields);
  if (!parsed.ok) return parsed;

  const row = {
    user_id: userId,
    destination: fields.destination,
    pickup_spot: fields.pickupSpot,
    pickup_note: fields.pickupSpot === "other" ? (fields.pickupNote ?? "").slice(0, 80) || null : null,
    departure_at: parsed.departure.toISOString(),
    buffer_min: parsed.bufferMinutes,
    earliest_leave: parsed.window.earliest.toISOString(),
    latest_leave: parsed.window.latest.toISOString(),
  };

  const { data: existing } = await supabase
    .from("trips")
    .select("id")
    .eq("user_id", userId)
    .eq("destination", row.destination)
    .eq("departure_at", row.departure_at)
    .eq("earliest_leave", row.earliest_leave)
    .eq("latest_leave", row.latest_leave)
    .limit(1)
    .maybeSingle<{ id: string }>();
  if (existing) return { ok: true, tripId: existing.id };

  const { data, error } = await supabase.from("trips").insert(row).select("id").single<{ id: string }>();
  if (error) return { ok: false, error: friendlyDbError(error.message) };
  return { ok: true, tripId: data.id };
}
