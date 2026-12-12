// Turning the trip form's fields into absolute times.

import { getDestination, type Direction } from "./destinations";
import { computeReturnWindow, computeWindow, latestLeave, readyToLeave, type Window } from "./matching";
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

/**
 * Coming back: the form asks for "latest I'd wait" as a clock time. Put it on
 * the same day as the ready time, or the next day if that makes sense
 * (e.g. ready 11:30pm, latest 12:30am → after midnight).
 */
export function resolveLatest(earliest: Date, timeStr: string): Date | null {
  const sameDay = easternToDate(easternDateKey(earliest), timeStr);
  if (sameDay >= earliest) return sameDay;
  const dayAfter = easternToDate(easternDateKey(addMinutes(sameDay, 24 * 60)), timeStr);
  if (dayAfter.getTime() - earliest.getTime() <= 12 * 60 * MINUTE) return dayAfter;
  return null;
}

export interface TripFields {
  destination: string;
  /** "to" = Duke → destination (default); "from" = destination → Duke. */
  direction: Direction;
  date: string; // YYYY-MM-DD
  /** Going out: departure time. Coming back: when you land/arrive. */
  departureTime: string; // HH:MM
  /** Going out: time at the airport before departure. Coming back: time to get off and get bags. */
  bufferMinutes: number;
  /** Going out: earliest I'd leave campus. */
  earliestTime: string; // HH:MM
  /** Coming back: latest I'd wait before leaving. */
  latestTime?: string; // HH:MM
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

  if (f.direction === "from") {
    const ready = readyToLeave(departure, f.bufferMinutes);
    if (!/^\d{2}:\d{2}$/.test(f.latestTime ?? "")) return { ok: false, error: "Enter the latest you'd wait." };
    const latestWait = resolveLatest(ready, f.latestTime!);
    const r = computeReturnWindow({
      arrival: departure,
      exitBufferMinutes: f.bufferMinutes,
      latestLeave: latestWait ?? addMinutes(ready, -1),
    });
    if (!r.ok) return r;
    if (r.window.latest <= now) return { ok: false, error: "That time has already passed." };
    return { ok: true, departure, window: r.window, bufferMinutes: f.bufferMinutes };
  }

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
// /rides?dest=rdu&date=2026-12-14&time=10:00&early=08:00&buf=90
// /rides?dir=from&dest=rdu&date=2026-12-14&time=15:00&buf=30&wait=16:30

type Params = URLSearchParams | Record<string, string | string[] | undefined>;

function read(p: Params, k: string): string {
  const v = p instanceof URLSearchParams ? p.get(k) : p[k];
  return typeof v === "string" ? v : "";
}

export function tripToParams(f: TripFields): string {
  const q = new URLSearchParams();
  if (f.direction === "from") q.set("dir", "from");
  q.set("dest", f.destination);
  q.set("date", f.date);
  q.set("time", f.departureTime);
  if (f.direction === "from") q.set("wait", f.latestTime ?? "");
  else q.set("early", f.earliestTime);
  q.set("buf", String(f.bufferMinutes));
  return q.toString();
}

export function paramsToTrip(p: Params): TripFields | null {
  const direction: Direction = read(p, "dir") === "from" ? "from" : "to";
  const f: TripFields = {
    destination: read(p, "dest"),
    direction,
    date: read(p, "date"),
    departureTime: read(p, "time"),
    earliestTime: direction === "to" ? read(p, "early") : "",
    bufferMinutes: Number(read(p, "buf")),
  };
  if (direction === "from") f.latestTime = read(p, "wait");
  return f.destination && f.date && f.departureTime ? f : null;
}

/** A saved trip row → form fields (for links from /my). */
export function tripRowToFields(t: {
  destination: string;
  direction: Direction;
  departure_at: string;
  buffer_min: number;
  earliest_leave: string;
  latest_leave: string;
}): TripFields {
  const dep = new Date(t.departure_at);
  const f: TripFields = {
    destination: t.destination,
    direction: t.direction,
    date: easternDateKey(dep),
    departureTime: easternTimeKey(dep),
    earliestTime: t.direction === "to" ? easternTimeKey(new Date(t.earliest_leave)) : "",
    bufferMinutes: t.buffer_min,
  };
  if (t.direction === "from") f.latestTime = easternTimeKey(new Date(t.latest_leave));
  return f;
}
