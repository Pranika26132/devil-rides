// Pure matching logic: trip windows, ride ranking, group windows, fare splits.
// No database or React code here, so it is easy to unit test.
//
// Two directions:
//   "to"   Duke → airport/station. The deadline is your departure; you pick the
//          earliest you'd leave. Later rides are better (sleep in).
//   "from" airport/station → Duke. You can't leave until you've landed and got
//          your bags; you pick the latest you'd wait. Earlier rides are better.

import { DEFAULT_FLEXIBILITY_MINUTES, DEFAULT_RETURN_WAIT_MINUTES, EARLY_TIER_MAX_MINUTES } from "./constants";
import type { Direction } from "./destinations";
import { addMinutes, formatDuration, formatTime, minutesBetween } from "./time";

// ── Trip windows ─────────────────────────────────────────────────────────────

export interface Window {
  earliest: Date;
  latest: Date;
}

/** Going out: latest_leave = departure − buffer − drive time */
export function latestLeave(departure: Date, bufferMinutes: number, driveMinutes: number): Date {
  return addMinutes(departure, -(bufferMinutes + driveMinutes));
}

/** Going out, default "earliest I'd leave": latest − 2 hrs. */
export function defaultEarliestLeave(latest: Date): Date {
  return addMinutes(latest, -DEFAULT_FLEXIBILITY_MINUTES);
}

/** Coming back: earliest_leave = arrival + time to get off and get bags. */
export function readyToLeave(arrival: Date, exitBufferMinutes: number): Date {
  return addMinutes(arrival, exitBufferMinutes);
}

/** Coming back, default "latest I'd wait": ready time + 1 hr. */
export function defaultLatestWait(ready: Date): Date {
  return addMinutes(ready, DEFAULT_RETURN_WAIT_MINUTES);
}

export type WindowResult = { ok: true; window: Window } | { ok: false; error: string };

export function computeWindow(input: {
  departure: Date;
  bufferMinutes: number;
  driveMinutes: number;
  earliestLeave: Date;
}): WindowResult {
  const latest = latestLeave(input.departure, input.bufferMinutes, input.driveMinutes);
  if (input.earliestLeave.getTime() > latest.getTime()) {
    return {
      ok: false,
      error: `Your earliest time is after ${formatTime(latest)}, the latest you can leave and still make it. Pick an earlier time.`,
    };
  }
  return { ok: true, window: { earliest: input.earliestLeave, latest } };
}

export function computeReturnWindow(input: { arrival: Date; exitBufferMinutes: number; latestLeave: Date }): WindowResult {
  const earliest = readyToLeave(input.arrival, input.exitBufferMinutes);
  if (input.latestLeave.getTime() < earliest.getTime()) {
    return {
      ok: false,
      error: `You won't be ready to leave until about ${formatTime(earliest)}. Pick a later "latest I'd wait" time.`,
    };
  }
  return { ok: true, window: { earliest, latest: input.latestLeave } };
}

/** "between 8:00 and 8:05am" or "at 8:05am" */
export function formatWindowShort(w: Window): string {
  const a = formatTime(w.earliest);
  const b = formatTime(w.latest);
  if (a === b) return `at ${b}`;
  // Drop the first am/pm when both match: "8:00 and 8:05am"
  const sameHalf = a.slice(-2) === b.slice(-2);
  return `between ${sameHalf ? a.slice(0, -2) : a} and ${b}`;
}

/**
 * "You'll need to leave campus between 8:00 and 8:05am."
 * "You can leave the airport between 10:30 and 11:30am."
 */
export function describeWindow(w: Window, direction: Direction = "to", placePhrase = "the airport"): string {
  return direction === "to"
    ? `You'll need to leave campus ${formatWindowShort(w)}.`
    : `You can leave ${placePhrase} ${formatWindowShort(w)}.`;
}

// ── Ranking ──────────────────────────────────────────────────────────────────

/** "early" is the soft tier: a little early going out, a little later coming back. */
export type Tier = "fits" | "early" | "stretch" | "close";

export const TIER_ORDER: Tier[] = ["fits", "early", "stretch", "close"];

export type StatusTone = "fits" | "near" | "far" | "warn";

/**
 * Departure-board status for a ranked ride, e.g. FITS, 30 MIN EARLY, STRETCH.
 * `label` is the short uppercase chip; the ride's own `label` has the full sentence.
 */
export function boardStatus(
  tier: Tier,
  minutesOff: number,
  direction: Direction = "to",
): { label: string; tone: StatusTone } {
  switch (tier) {
    case "fits":
      return { label: "FITS", tone: "fits" };
    case "early":
      return {
        label: `${formatDuration(minutesOff)} ${direction === "to" ? "early" : "later"}`.toUpperCase(),
        tone: "near",
      };
    case "stretch":
      return { label: "STRETCH", tone: "far" };
    case "close":
      return { label: direction === "to" ? "TIGHT" : "BEFORE READY", tone: "warn" };
  }
}

export interface RankContext {
  window: Window;
  /** Going out: your departure. Coming back: when you land/arrive. */
  departure: Date;
  driveMinutes: number;
  /** Going out, "cutting it close": minimum minutes to spare at the destination. */
  minArrivalBeforeDepartureMinutes: number;
  /** Coming back, "cutting it close": minimum minutes after you arrive. */
  minReadyAfterArrivalMinutes?: number;
  direction?: Direction;
  departureNoun?: string; // "flight", "train"…
}

export interface RankedRide<T> {
  ride: T;
  tier: Tier;
  /** Minutes outside the user's window (0 if inside). */
  minutesOff: number;
  label: string;
  /**
   * For "close" rides. Going out: minutes you'd have at the destination before
   * departure. Coming back: minutes after you land that the ride leaves.
   */
  spareMinutes?: number;
}

/** Classify one leave time against a user's window. Returns null if it should be hidden. */
export function classify(
  leaveAt: Date,
  ctx: RankContext,
): { tier: Tier; minutesOff: number; spareMinutes?: number } | null {
  const { earliest, latest } = ctx.window;
  if (leaveAt >= earliest && leaveAt <= latest) {
    return { tier: "fits", minutesOff: 0 };
  }

  if ((ctx.direction ?? "to") === "from") {
    if (leaveAt > latest) {
      // You'd have to wait longer than you wanted.
      const off = minutesBetween(latest, leaveAt);
      return { tier: off <= EARLY_TIER_MAX_MINUTES ? "early" : "stretch", minutesOff: off };
    }
    // Leaves before you said you'd be ready: only if it's still after you land.
    const afterArrival = minutesBetween(ctx.departure, leaveAt);
    if (afterArrival < (ctx.minReadyAfterArrivalMinutes ?? 15)) return null;
    return { tier: "close", minutesOff: minutesBetween(leaveAt, earliest), spareMinutes: afterArrival };
  }

  if (leaveAt < earliest) {
    const off = minutesBetween(leaveAt, earliest);
    return { tier: off <= EARLY_TIER_MAX_MINUTES ? "early" : "stretch", minutesOff: off };
  }
  // After the latest time: only show if they'd still arrive with enough spare time.
  const arrival = addMinutes(leaveAt, ctx.driveMinutes);
  const spare = minutesBetween(arrival, ctx.departure);
  if (spare < ctx.minArrivalBeforeDepartureMinutes) return null;
  return { tier: "close", minutesOff: minutesBetween(latest, leaveAt), spareMinutes: spare };
}

/**
 * Rank rides for a user's trip into tiers. Within each tier, rides closest to
 * the window come first. Inside the window, going out prefers later rides
 * (sleep in); coming back prefers earlier rides (less waiting).
 */
export function rankRides<T extends { leaveAt: Date }>(rides: T[], ctx: RankContext): RankedRide<T>[] {
  const direction = ctx.direction ?? "to";
  const noun = ctx.departureNoun ?? "departure";
  const ranked: RankedRide<T>[] = [];
  for (const ride of rides) {
    const c = classify(ride.leaveAt, ctx);
    if (!c) continue;
    ranked.push({ ride, ...c, label: "" });
  }

  ranked.sort((a, b) => {
    const t = TIER_ORDER.indexOf(a.tier) - TIER_ORDER.indexOf(b.tier);
    if (t !== 0) return t;
    if (a.minutesOff !== b.minutesOff) return a.minutesOff - b.minutesOff;
    const diff = b.ride.leaveAt.getTime() - a.ride.leaveAt.getTime();
    return direction === "to" ? diff : -diff;
  });

  const softWord = direction === "to" ? "earlier" : "later";
  const hasBetterThanStretch = ranked.some((r) => r.tier === "fits" || r.tier === "early");
  let firstStretch = true;
  for (const r of ranked) {
    switch (r.tier) {
      case "fits":
        r.label = "Fits your window";
        break;
      case "early":
        r.label = `${formatDuration(r.minutesOff)} ${softWord} than you wanted`;
        break;
      case "stretch":
        r.label =
          firstStretch && !hasBetterThanStretch
            ? `${formatDuration(r.minutesOff)} ${softWord} — but it's the closest ride`
            : `${formatDuration(r.minutesOff)} ${softWord} than you wanted`;
        firstStretch = false;
        break;
      case "close":
        r.label =
          direction === "to"
            ? `Leaves ${formatDuration(r.minutesOff)} after your latest time — you'd arrive only ${formatDuration(r.spareMinutes!)} before your ${noun}`
            : `Leaves ${formatDuration(r.minutesOff)} before you said you'd be ready — only ${formatDuration(r.spareMinutes!)} after your ${noun} gets in`;
        break;
    }
  }
  return ranked;
}

/** "This leaves 1 hr earlier than you wanted. Join anyway?" (null if it fits). */
export function joinConfirmMessage(
  r: { tier: Tier; minutesOff: number; spareMinutes?: number },
  noun = "departure",
  direction: Direction = "to",
): string | null {
  if (r.tier === "fits") return null;
  if (direction === "from") {
    if (r.tier === "close") {
      return `This leaves ${formatDuration(r.spareMinutes!)} after your ${noun} gets in, before you said you'd be ready. Join anyway?`;
    }
    return `You'd wait ${formatDuration(r.minutesOff)} longer than you wanted. Join anyway?`;
  }
  if (r.tier === "close") {
    return `This leaves ${formatDuration(r.minutesOff)} after your latest time. You'd get there about ${formatDuration(r.spareMinutes!)} before your ${noun}. Join anyway?`;
  }
  return `This leaves ${formatDuration(r.minutesOff)} earlier than you wanted. Join anyway?`;
}

// ── Group window ─────────────────────────────────────────────────────────────

export interface MemberWindow {
  userId: string;
  name: string;
  earliest: Date;
  latest: Date;
}

export interface Conflict {
  /** The member who has to leave by `a.latest`… */
  a: MemberWindow;
  /** …before the member who can't leave until `b.earliest`. */
  b: MemberWindow;
  gapMinutes: number;
}

export type GroupWindow =
  | { ok: true; earliest: Date; latest: Date; suggested: Date }
  | {
      ok: false;
      conflicts: Conflict[];
      /**
       * Fallback. Going out: the earliest deadline, so nobody misses their
       * departure. Coming back: when the last person is ready.
       */
      suggested: Date;
    };

/**
 * Intersection of everyone's windows. Suggested time: going out, the latest
 * time that works (sleep in); coming back, the earliest (nobody waits around).
 */
export function groupWindow(members: MemberWindow[], direction: Direction = "to"): GroupWindow | null {
  if (members.length === 0) return null;
  const earliest = new Date(Math.max(...members.map((m) => m.earliest.getTime())));
  const latest = new Date(Math.min(...members.map((m) => m.latest.getTime())));
  if (earliest <= latest) {
    return { ok: true, earliest, latest, suggested: direction === "to" ? latest : earliest };
  }
  const conflicts: Conflict[] = [];
  for (const a of members) {
    for (const b of members) {
      if (a === b) continue;
      if (a.latest < b.earliest) {
        conflicts.push({ a, b, gapMinutes: minutesBetween(a.latest, b.earliest) });
      }
    }
  }
  conflicts.sort((x, y) => y.gapMinutes - x.gapMinutes);
  return { ok: false, conflicts, suggested: direction === "to" ? latest : earliest };
}

/** "Sam has to leave by 7:30am, but Alex can't leave until 8:00am (30 min apart)." */
export function describeConflict(c: Conflict): string {
  return `${c.a.name} has to leave by ${formatTime(c.a.latest)}, but ${c.b.name} can't leave until ${formatTime(c.b.earliest)} (${formatDuration(c.gapMinutes)} apart).`;
}

/** Would adding this member make the group's times conflict? */
export function wouldConflict(members: MemberWindow[], newcomer: MemberWindow): boolean {
  const before = groupWindow(members);
  const after = groupWindow([...members, newcomer]);
  return Boolean(after && !after.ok && (before === null || before.ok));
}

/** The time inside `w` closest to `t`, used for the one-tap "shift time" action. */
export function nearestTimeInWindow(t: Date, w: Window): Date {
  if (t < w.earliest) return w.earliest;
  if (t > w.latest) return w.latest;
  return t;
}

// ── Fares ────────────────────────────────────────────────────────────────────

/** Per-person share, rounded to whole dollars. */
export function splitFare(total: number, people: number): number {
  return Math.round(total / Math.max(1, people));
}

/** Money a group saves versus everyone riding alone. */
export function groupSavings(total: number, people: number): number {
  return people >= 2 ? total * (people - 1) : 0;
}
