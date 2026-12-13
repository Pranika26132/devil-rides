// Turning the trip form's fields into absolute times.

import { getDestination, type Direction } from "./destinations";
import { computeReturnWindow, computeWindow, latestLeave, readyToLeave, type Window } from "./matching";
import { addMinutes, easternDateKey, easternTimeKey, easternToDate, formatTime, MINUTE, minutesBetween } from "./time";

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

/**
 * Going out: the form asks for "latest I'd leave campus" as a clock time.
 * Put it on the departure day, or the day before if it's after the departure
 * time (e.g. 6:00am flight, latest 11:30pm → the night before).
 */
export function resolveLatestLeave(departure: Date, timeStr: string): Date | null {
  const sameDay = easternToDate(easternDateKey(departure), timeStr);
  if (sameDay < departure) return sameDay;
  // Night before an early flight (e.g. 6:00am flight, 11:30pm). Otherwise it
  // really is after the departure, which parseTrip reports.
  const dayBefore = easternToDate(easternDateKey(addMinutes(sameDay, -24 * 60)), timeStr);
  return departure.getTime() - dayBefore.getTime() <= 12 * 60 * MINUTE ? dayBefore : sameDay;
}

/**
 * Going out: a "latest I'd leave campus" time, stored as the buffer at the
 * destination (latest leave = departure − buffer − drive). Null if invalid.
 */
export function bufferFromLatestLeave(destination: string, date: string, departureTime: string, latestTime: string): number | null {
  const dest = getDestination(destination);
  if (!dest || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(departureTime) || !/^\d{2}:\d{2}$/.test(latestTime)) {
    return null;
  }
  const departure = easternToDate(date, departureTime);
  const latest = resolveLatestLeave(departure, latestTime);
  return latest ? minutesBetween(latest, departure) - dest.driveMinutes : null;
}

/** Going out: the default for both "earliest" and "latest I'd leave campus" (HH:MM). */
export function defaultLeaveTime(destination: string, date: string, departureTime: string): string {
  const dest = getDestination(destination);
  if (!dest) return "";
  try {
    return easternTimeKey(addMinutes(easternToDate(date, departureTime), -dest.defaultLeaveBeforeMinutes));
  } catch {
    return "";
  }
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
  const departure = easternToDate(f.date, f.departureTime);
  if (f.direction !== "from") {
    // Going out, the buffer comes from "latest I'd leave campus". Your call how
    // early to get there; only a time after the departure itself is rejected.
    if (!Number.isFinite(f.bufferMinutes)) return { ok: false, error: "Enter the latest you'd leave." };
    if (f.bufferMinutes + dest.driveMinutes <= 0) {
      return { ok: false, error: `Your latest time is after your ${dest.departureNoun} leaves. Pick an earlier time.` };
    }
  } else if (!Number.isFinite(f.bufferMinutes) || f.bufferMinutes < 0 || f.bufferMinutes > 360) {
    return { ok: false, error: "That buffer doesn't look right." };
  }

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
// /rides?dest=rdu&date=2026-12-14&time=10:00&early=08:00&buf=95
// (Forms may send late=HH:MM instead of buf when leaving Duke; it's converted.)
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
  else if (read(p, "late")) {
    const buf = bufferFromLatestLeave(f.destination, f.date, f.departureTime, read(p, "late"));
    f.bufferMinutes = buf ?? NaN;
  }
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
  const dest = getDestination(t.destination);
  if (t.direction === "to" && dest) {
    // Exact, even when the stored buffer_min was clamped.
    f.bufferMinutes = minutesBetween(new Date(t.latest_leave), dep) - dest.driveMinutes;
  }
  if (t.direction === "from") f.latestTime = easternTimeKey(new Date(t.latest_leave));
  return f;
}

/**
 * Joining a specific ride straight from its page: build the joiner's trip from
 * their own flight/arrival time plus that ride's leave time, so the ride is
 * exactly inside their window. Errors when that ride can't work for them
 * (e.g. it leaves after their flight, or before they'd land).
 */
export function tripFieldsForRide(
  ride: { destination: string; direction: Direction; leaveAt: Date },
  date: string,
  time: string,
  now: Date = new Date(),
): { ok: true; fields: TripFields } | { ok: false; error: string } {
  const dest = getDestination(ride.destination);
  if (!dest) return { ok: false, error: "This ride's destination isn't supported." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) {
    return { ok: false, error: `Enter your ${dest.departureNoun} date and time.` };
  }
  const rideTime = easternTimeKey(ride.leaveAt);
  let fields: TripFields;
  if (ride.direction === "from") {
    fields = {
      destination: dest.id,
      direction: "from",
      date,
      departureTime: time,
      bufferMinutes: dest.defaultReturnBufferMinutes,
      earliestTime: "",
      latestTime: rideTime,
    };
  } else {
    const buf = bufferFromLatestLeave(dest.id, date, time, rideTime);
    fields = { destination: dest.id, direction: "to", date, departureTime: time, bufferMinutes: buf ?? NaN, earliestTime: rideTime };
  }
  const parsed = parseTrip(fields, now);
  const at = ride.leaveAt.getTime();
  const fits = parsed.ok && parsed.window.earliest.getTime() <= at && at <= parsed.window.latest.getTime();
  if (!fits) {
    const when = formatTime(ride.leaveAt);
    return {
      ok: false,
      error:
        ride.direction === "from"
          ? `This ride leaves at ${when}, before you'd be ready to go. Check your ${dest.departureNoun} time.`
          : `This ride leaves at ${when}, which is too late for that ${dest.departureNoun}. Check your ${dest.departureNoun} time.`,
    };
  }
  return { ok: true, fields };
}
