// Eastern-time helpers. All times are shown in America/New_York, and stored
// as timestamptz (absolute instants). No date library needed.

import { TIMEZONE } from "./constants";

export const MINUTE = 60_000;

const partsFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: TIMEZONE,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

function easternParts(date: Date) {
  const parts = partsFormatter.formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour") % 24,
    minute: get("minute"),
    second: get("second"),
  };
}

/** Offset of Eastern time from UTC at this instant, in minutes (e.g. -300 in winter). */
function easternOffsetMinutes(date: Date): number {
  const p = easternParts(date);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  const whole = Math.floor(date.getTime() / 1000) * 1000;
  return Math.round((asUtc - whole) / MINUTE);
}

/**
 * Convert an Eastern wall-clock date ("2026-12-14") and time ("10:00") into an
 * absolute Date. Handles daylight-saving changes.
 */
export function easternToDate(dateStr: string, timeStr: string): Date {
  const [y, m, d] = dateStr.split("-").map(Number);
  const [hh, mm] = timeStr.split(":").map(Number);
  if ([y, m, d, hh, mm].some((n) => Number.isNaN(n))) {
    throw new Error(`Invalid date/time: ${dateStr} ${timeStr}`);
  }
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  const offset1 = easternOffsetMinutes(new Date(guess));
  let result = guess - offset1 * MINUTE;
  const offset2 = easternOffsetMinutes(new Date(result));
  if (offset2 !== offset1) result = guess - offset2 * MINUTE;
  return new Date(result);
}

/** "2026-12-14" in Eastern time. */
export function easternDateKey(date: Date): string {
  const p = easternParts(date);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

/** "08:05" in Eastern time (24-hour, for <input type="time">). */
export function easternTimeKey(date: Date): string {
  const p = easternParts(date);
  return `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
}

/** "8:05am" */
export function formatTime(date: Date): string {
  const p = easternParts(date);
  const suffix = p.hour < 12 ? "am" : "pm";
  const h12 = p.hour % 12 === 0 ? 12 : p.hour % 12;
  return `${h12}:${String(p.minute).padStart(2, "0")}${suffix}`;
}

/** Split for the departure board: { hm: "8:05", ap: "AM" }. */
export function boardTime(date: Date): { hm: string; ap: string } {
  const p = easternParts(date);
  const h12 = p.hour % 12 === 0 ? 12 : p.hour % 12;
  return { hm: `${h12}:${String(p.minute).padStart(2, "0")}`, ap: p.hour < 12 ? "AM" : "PM" };
}

/** "Sun, Dec 14" */
export function formatDate(date: Date): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: TIMEZONE,
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(date);
}

/** "Sun, Dec 14 at 8:05am" */
export function formatDateTime(date: Date): string {
  return `${formatDate(date)} at ${formatTime(date)}`;
}

/** "45 min", "1 hr", "1 hr 15 min", "2 hrs" */
export function formatDuration(minutes: number): string {
  const m = Math.round(Math.abs(minutes));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  const hrs = h === 1 ? "1 hr" : `${h} hrs`;
  return rest === 0 ? hrs : `${hrs} ${rest} min`;
}

export function addMinutes(date: Date, minutes: number): Date {
  return new Date(date.getTime() + minutes * MINUTE);
}

export function minutesBetween(a: Date, b: Date): number {
  return Math.round((b.getTime() - a.getTime()) / MINUTE);
}

/** True once the Eastern calendar date of `date` is before today's Eastern date. */
export function isPastEasternDate(date: Date, now: Date = new Date()): boolean {
  return easternDateKey(date) < easternDateKey(now);
}
