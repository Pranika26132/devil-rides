import { describe, expect, it } from "vitest";
import {
  easternDateKey,
  easternTimeKey,
  easternToDate,
  formatDuration,
  formatTime,
  isPastEasternDate,
} from "../time";

describe("Eastern time helpers", () => {
  it("converts winter (EST, UTC−5) wall time", () => {
    expect(easternToDate("2026-12-14", "10:00").toISOString()).toBe("2026-12-14T15:00:00.000Z");
  });

  it("converts summer (EDT, UTC−4) wall time", () => {
    expect(easternToDate("2026-07-01", "10:00").toISOString()).toBe("2026-07-01T14:00:00.000Z");
  });

  it("round-trips date and time keys", () => {
    const d = easternToDate("2026-12-15", "00:30");
    expect(easternDateKey(d)).toBe("2026-12-15");
    expect(easternTimeKey(d)).toBe("00:30");
    expect(formatTime(d)).toBe("12:30am");
  });

  it("handles the fall-back DST day (Nov 1, 2026)", () => {
    // 6:00am EST on Nov 1 = 11:00 UTC; subtracting 5 hours crosses the change.
    const dep = easternToDate("2026-11-01", "06:00");
    expect(dep.toISOString()).toBe("2026-11-01T11:00:00.000Z");
    const fiveHoursBefore = new Date(dep.getTime() - 5 * 3600_000);
    // Clocks fall back at 2:00am EDT → 1:00am EST, so 5 real hours shows as 4 on the clock.
    expect(formatTime(fiveHoursBefore)).toBe("1:00am");
  });

  it("formats durations", () => {
    expect(formatDuration(5)).toBe("5 min");
    expect(formatDuration(60)).toBe("1 hr");
    expect(formatDuration(75)).toBe("1 hr 15 min");
    expect(formatDuration(120)).toBe("2 hrs");
    expect(formatDuration(155)).toBe("2 hrs 35 min");
  });

  it("knows when a date has passed in Eastern time", () => {
    const now = easternToDate("2026-12-15", "00:10");
    expect(isPastEasternDate(easternToDate("2026-12-14", "23:59"), now)).toBe(true);
    expect(isPastEasternDate(easternToDate("2026-12-15", "00:01"), now)).toBe(false);
  });
});
