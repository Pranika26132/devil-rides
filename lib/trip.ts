// Turning the trip form's fields into absolute times.

import { getDestination } from "./destinations";
import { computeWindow, latestLeave, type Window } from "./matching";
import { addMinutes, easternDateKey, easternTimeKey, easternToDate, MINUTE } from "./time";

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

// ── Trip ⇄ URL ───────────────────────────────────────────────────────────────
// Visitors can browse rides before signing in, so the trip lives in the URL:
// /rides?dest=rdu&date=2026-12-14&time=10:00&early=08:00&buf=90&pickup=west

type Params = URLSearchParams | Record<string, string | string[] | undefined>;

function read(p: Params, k: string): string {
  const v = p instanceof URLSearchParams ? p.get(k) : p[k];
  return typeof v === "string" ? v : "";
}

export function tripToParams(f: TripFields): string {
  const q = new URLSearchParams({
    dest: f.destination,
    date: f.date,
    time: f.departureTime,
    early: f.earliestTime,
    buf: String(f.bufferMinutes),
    pickup: f.pickupSpot,
  });
  if (f.pickupSpot === "other" && f.pickupNote) q.set("note", f.pickupNote.slice(0, 80));
  return q.toString();
}

export function paramsToTrip(p: Params): TripFields | null {
  const f: TripFields = {
    destination: read(p, "dest"),
    date: read(p, "date"),
    departureTime: read(p, "time"),
    earliestTime: read(p, "early"),
    bufferMinutes: Number(read(p, "buf")),
    pickupSpot: read(p, "pickup") || "west",
    pickupNote: read(p, "note") || undefined,
  };
  return f.destination && f.date && f.departureTime ? f : null;
}

/** A saved trip row → form fields (for links from /my). */
export function tripRowToFields(t: {
  destination: string;
  pickup_spot: string;
  pickup_note: string | null;
  departure_at: string;
  buffer_min: number;
  earliest_leave: string;
}): TripFields {
  const dep = new Date(t.departure_at);
  return {
    destination: t.destination,
    pickupSpot: t.pickup_spot,
    pickupNote: t.pickup_note ?? undefined,
    date: easternDateKey(dep),
    departureTime: easternTimeKey(dep),
    earliestTime: easternTimeKey(new Date(t.earliest_leave)),
    bufferMinutes: t.buffer_min,
  };
}
