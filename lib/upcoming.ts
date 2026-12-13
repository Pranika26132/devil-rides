// Upcoming rides for the public lists (homepage and /rides/all).
// Only what signed-out visitors may see: time, destination, seats, first names.

import type { SupabaseClient } from "@supabase/supabase-js";
import { DESTINATIONS, getDestination, type Destination, type DestinationKind, type Direction } from "./destinations";
import { easternDateKey } from "./time";

export interface UpcomingRide {
  id: string;
  leaveAt: Date;
  dest: Destination;
  direction: Direction;
  count: number;
  capacity: number;
  /** First names in join order. Empty if the names aren't available. */
  firstNames: string[];
  /** Verified-Duke flags, same order as firstNames (empty if unknown). */
  verified?: boolean[];
}

export const HOME_LIMIT = 5;

/** Where a ride on the public lists leads: its own page, where anyone can join it. */
export function rideHref(id: string): string {
  return `/rides/${id}`;
}

export const DEST_FILTERS = [
  { key: "all", label: "All" },
  { key: "rdu", label: "RDU", kind: "airport" },
  { key: "amtrak", label: "Amtrak", kind: "train" },
  { key: "bus", label: "Bus", kind: "bus" },
] as const satisfies readonly { key: string; label: string; kind?: DestinationKind }[];

export type DestFilter = (typeof DEST_FILTERS)[number]["key"];

export function parseDestFilter(value: unknown): DestFilter {
  return DEST_FILTERS.some((f) => f.key === value) ? (value as DestFilter) : "all";
}

export function matchesFilter(ride: Pick<UpcomingRide, "dest">, filter: DestFilter): boolean {
  const f = DEST_FILTERS.find((x) => x.key === filter);
  return !f || !("kind" in f) || ride.dest.kind === f.kind;
}

/** Soonest first; anything that has already left is dropped. */
export function sortUpcoming(rides: UpcomingRide[], now: Date = new Date()): UpcomingRide[] {
  return rides
    .filter((r) => r.leaveAt.getTime() >= now.getTime())
    .sort((a, b) => a.leaveAt.getTime() - b.leaveAt.getTime() || a.id.localeCompare(b.id));
}

/** Group sorted rides by Eastern calendar day, keeping order. */
export function groupByDay(rides: UpcomingRide[]): { key: string; date: Date; rides: UpcomingRide[] }[] {
  const groups: { key: string; date: Date; rides: UpcomingRide[] }[] = [];
  for (const r of rides) {
    const key = easternDateKey(r.leaveAt);
    const last = groups.at(-1);
    if (last?.key === key) last.rides.push(r);
    else groups.push({ key, date: r.leaveAt, rides: [r] });
  }
  return groups;
}

/** "Alex", "Alex and Sam", "Alex, Sam and Jo", "Alex, Sam +3"; falls back to a head count. */
export function riderNames(ride: Pick<UpcomingRide, "firstNames" | "count">): string {
  const n = ride.firstNames.map((s) => s.trim()).filter(Boolean);
  if (n.length === 0 || n.length !== ride.count) return `${ride.count} going`;
  if (n.length === 1) return n[0];
  if (n.length <= 3) return `${n.slice(0, -1).join(", ")} and ${n.at(-1)}`;
  return `${n.slice(0, 2).join(", ")} +${n.length - 2}`;
}

/** Up to `max` riders with their badges, plus how many more; null if names aren't available. */
export function riderBadges(
  ride: Pick<UpcomingRide, "firstNames" | "verified" | "count">,
  max = 3,
): { riders: { name: string; verified: boolean }[]; more: number } | null {
  const names = ride.firstNames.map((s) => s.trim());
  if (names.length === 0 || names.length !== ride.count || names.some((n) => !n)) return null;
  const riders = names.map((name, i) => ({ name, verified: ride.verified?.[i] === true }));
  const shown = riders.length > max ? riders.slice(0, max - 1) : riders;
  return { riders: shown, more: riders.length - shown.length };
}

type Row = {
  id: string;
  destination: string;
  direction: string;
  leave_at: string;
  capacity: number;
  member_count: number;
  first_names: string[] | null;
  verified?: boolean[] | null;
};

function toRide(r: Row): UpcomingRide | null {
  const dest = getDestination(r.destination);
  if (!dest) return null;
  return {
    id: r.id,
    leaveAt: new Date(r.leave_at),
    dest,
    direction: r.direction === "from" ? "from" : "to",
    count: r.member_count,
    capacity: r.capacity,
    firstNames: r.first_names ?? [],
    verified: r.verified ?? [],
  };
}

/** One upcoming open ride, as signed-out visitors may see it (null if gone, full list unavailable or past). */
export async function loadPublicRide(supabase: SupabaseClient, id: string): Promise<UpcomingRide | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data, error } = await supabase.rpc("public_upcoming_rides");
  if (error) throw new Error(error.message);
  const row = ((data ?? []) as Row[]).find((r) => r.id === id);
  return row ? toRide(row) : null;
}

/**
 * Every upcoming open ride, soonest first. Uses public_upcoming_rides; if that
 * migration hasn't been run yet, falls back to public_rides (no names).
 */
export async function loadUpcomingRides(supabase: SupabaseClient): Promise<UpcomingRide[]> {
  const { data, error } = await supabase.rpc("public_upcoming_rides");
  if (!error) {
    return sortUpcoming(((data ?? []) as Row[]).map(toRide).filter((r): r is UpcomingRide => r !== null));
  }

  const now = new Date();
  const until = new Date(now.getTime() + 366 * 24 * 3600_000);
  const combos = DESTINATIONS.flatMap((dest) => (["to", "from"] as const).map((direction) => ({ dest, direction })));
  const lists = await Promise.all(
    combos.map(({ dest, direction }) =>
      supabase.rpc("public_rides", {
        p_destination: dest.id,
        p_from: now.toISOString(),
        p_to: until.toISOString(),
        p_direction: direction,
      }),
    ),
  );
  const firstError = lists.find((l) => l.error)?.error;
  if (firstError && lists.every((l) => l.error)) throw new Error(firstError.message);
  return sortUpcoming(
    lists.flatMap((res, i) =>
      ((res.data ?? []) as { id: string; leave_at: string; member_count: number; capacity: number }[]).map((r) => ({
        id: r.id,
        leaveAt: new Date(r.leave_at),
        count: r.member_count,
        capacity: r.capacity,
        firstNames: [],
        ...combos[i],
      })),
    ),
    now,
  );
}
