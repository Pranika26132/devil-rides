// Pure matching logic: trip windows, ride ranking, group windows, fare splits.
// No database or React code here, so it is easy to unit test.

import { DEFAULT_FLEXIBILITY_MINUTES, EARLY_TIER_MAX_MINUTES } from "./constants";
import { addMinutes, formatDuration, formatTime, minutesBetween } from "./time";

// ── Trip windows ─────────────────────────────────────────────────────────────

export interface Window {
  earliest: Date;
  latest: Date;
}

/** latest_leave = departure − buffer − drive time */
export function latestLeave(departure: Date, bufferMinutes: number, driveMinutes: number): Date {
  return addMinutes(departure, -(bufferMinutes + driveMinutes));
}

/** Sensible default for "earliest I'd leave": latest − 2 hrs. */
export function defaultEarliestLeave(latest: Date): Date {
  return addMinutes(latest, -DEFAULT_FLEXIBILITY_MINUTES);
}

export type WindowResult =
  | { ok: true; window: Window }
  | { ok: false; error: string };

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

/** "between 8:00 and 8:05am" or "at 8:05am" */
export function formatWindowShort(w: Window): string {
  const a = formatTime(w.earliest);
  const b = formatTime(w.latest);
  if (a === b) return `at ${b}`;
  // Drop the first am/pm when both match: "8:00 and 8:05am"
  const sameHalf = a.slice(-2) === b.slice(-2);
  return `between ${sameHalf ? a.slice(0, -2) : a} and ${b}`;
}

/** "You'll need to leave campus between 8:00 and 8:05am." */
export function describeWindow(w: Window): string {
  return `You'll need to leave campus ${formatWindowShort(w)}.`;
}

// ── Ranking ──────────────────────────────────────────────────────────────────

export type Tier = "fits" | "early" | "stretch" | "close";

export const TIER_ORDER: Tier[] = ["fits", "early", "stretch", "close"];

export const TIER_META: Record<Tier, { emoji: string; title: string }> = {
  fits: { emoji: "✅", title: "Fits your window" },
  early: { emoji: "🟡", title: "A little early" },
  stretch: { emoji: "🟠", title: "Stretch" },
  close: { emoji: "⚠️", title: "Cutting it close" },
};

export interface RankContext {
  window: Window;
  departure: Date;
  driveMinutes: number;
  /** For "cutting it close": minimum minutes to spare at the destination. */
  minArrivalBeforeDepartureMinutes: number;
  departureNoun?: string; // "flight", "train"…
}

export interface RankedRide<T> {
  ride: T;
  tier: Tier;
  /** Minutes outside the user's window (0 if inside). */
  minutesOff: number;
  label: string;
  /** For "close" rides: minutes the user would have at the destination. */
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
 * the window come first. Inside the window, later rides come first (people
 * prefer sleeping in).
 */
export function rankRides<T extends { leaveAt: Date }>(rides: T[], ctx: RankContext): RankedRide<T>[] {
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
    return b.ride.leaveAt.getTime() - a.ride.leaveAt.getTime();
  });

  const hasBetterThanStretch = ranked.some((r) => r.tier === "fits" || r.tier === "early");
  let firstStretch = true;
  for (const r of ranked) {
    switch (r.tier) {
      case "fits":
        r.label = "Fits your window";
        break;
      case "early":
        r.label = `${formatDuration(r.minutesOff)} earlier than you wanted`;
        break;
      case "stretch":
        r.label =
          firstStretch && !hasBetterThanStretch
            ? `${formatDuration(r.minutesOff)} earlier — but it's the closest ride`
            : `${formatDuration(r.minutesOff)} earlier than you wanted`;
        firstStretch = false;
        break;
      case "close":
        r.label = `Leaves ${formatDuration(r.minutesOff)} after your latest time — you'd arrive only ${formatDuration(r.spareMinutes!)} before your ${noun}`;
        break;
    }
  }
  return ranked;
}

/** "This leaves 1 hr earlier than you wanted — join anyway?" (null if it fits). */
export function joinConfirmMessage(r: { tier: Tier; minutesOff: number; spareMinutes?: number }, noun = "departure"): string | null {
  if (r.tier === "fits") return null;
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
      /** Fallback: the earliest deadline, so nobody misses their departure. */
      suggested: Date;
    };

export function groupWindow(members: MemberWindow[]): GroupWindow | null {
  if (members.length === 0) return null;
  const earliest = new Date(Math.max(...members.map((m) => m.earliest.getTime())));
  const latest = new Date(Math.min(...members.map((m) => m.latest.getTime())));
  if (earliest <= latest) {
    return { ok: true, earliest, latest, suggested: latest };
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
  return { ok: false, conflicts, suggested: latest };
}

/** "Sam has to leave by 7:30am, but Alex can't leave until 8:00am (30 min gap)." */
export function describeConflict(c: Conflict): string {
  return `${c.a.name} has to leave by ${formatTime(c.a.latest)}, but ${c.b.name} can't leave until ${formatTime(c.b.earliest)} (${formatDuration(c.gapMinutes)} apart).`;
}

/** Would adding this member make the group's times conflict? */
export function wouldConflict(members: MemberWindow[], newcomer: MemberWindow): boolean {
  const before = groupWindow(members);
  const after = groupWindow([...members, newcomer]);
  return Boolean(after && !after.ok && (before === null || before.ok));
}

/** The time inside `w` closest to `t` — used for the one-tap "shift time" action. */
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
