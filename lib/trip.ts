// Turning the trip form's fields into absolute times.

import { getDestination } from "./destinations";
import { computeWindow, latestLeave, type Window } from "./matching";
import { addMinutes, easternDateKey, easternToDate, MINUTE } from "./time";

/**
 * The form asks for "earliest I'd leave" as a clock time. Put it on the same
 * day as the latest leave time, or the evening before if that makes sense
 * (e.g. latest 1:05am, earliest 11:00pm → the night before).
 * Returns null if the time can only mean "after the latest leave time".
 */
export function resolveEarliest(latest: Date, timeStr: string): Date | null {
  const sameDay = easternToDate(easternDateKey(latest), timeStr);
  if (sameDay <= latest) return sameDay;
  const dayBefore = easternToDate(easternDateKey(addMinutes(sameDay, -24 * 60)), timeStr);
  if (latest.getTime() - dayBefore.getTime() <= 12 * 60 * MINUTE) return dayBefore;
  return null;
}

export interface TripFields {
  destination: string;
  pickupSpot: string;
  pickupNote?: string;
  date: string; // YYYY-MM-DD
  departureTime: string; // HH:MM
  bufferMinutes: number;
  earliestTime: string; // HH:MM
}

export type ParsedTrip =
  | { ok: true; departure: Date; window: Window; bufferMinutes: number }
  | { ok: false; error: string };

export function parseTrip(f: TripFields, now: Date = new Date()): ParsedTrip {
  const dest = getDestination(f.destination);
  if (!dest) return { ok: false, error: "Pick a destination." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date)) return { ok: false, error: "Pick a date." };
  if (!/^\d{2}:\d{2}$/.test(f.departureTime)) return { ok: false, error: `Enter your ${dest.departureNoun} time.` };
  if (!Number.isFinite(f.bufferMinutes) || f.bufferMinutes < 0 || f.bufferMinutes > 360) {
    return { ok: false, error: "That buffer doesn't look right." };
  }
  const departure = easternToDate(f.date, f.departureTime);
  const latest = latestLeave(departure, f.bufferMinutes, dest.driveMinutes);
  if (latest <= now) return { ok: false, error: "That time has already passed — you'd need to have left already." };
  if (!/^\d{2}:\d{2}$/.test(f.earliestTime)) return { ok: false, error: "Enter the earliest you'd leave." };
  const earliest = resolveEarliest(latest, f.earliestTime);
  if (!earliest) {
    return computeWindow({ departure, bufferMinutes: f.bufferMinutes, driveMinutes: dest.driveMinutes, earliestLeave: addMinutes(latest, 1) }) as ParsedTrip;
  }
  const r = computeWindow({ departure, bufferMinutes: f.bufferMinutes, driveMinutes: dest.driveMinutes, earliestLeave: earliest });
  if (!r.ok) return r;
  return { ok: true, departure, window: r.window, bufferMinutes: f.bufferMinutes };
}
