import { describe, expect, it } from "vitest";
import { getDestination } from "../destinations";
import { groupByDay, matchesFilter, parseDestFilter, riderNames, sortUpcoming, type UpcomingRide } from "../upcoming";

const ride = (id: string, iso: string, dest = "rdu", names: string[] = [], count = names.length): UpcomingRide => ({
  id,
  leaveAt: new Date(iso),
  dest: getDestination(dest)!,
  direction: "to",
  count,
  capacity: 4,
  firstNames: names,
});

describe("upcoming rides", () => {
  const now = new Date("2026-12-13T15:00:00Z");

  it("sorts soonest first and drops past rides", () => {
    const out = sortUpcoming(
      [ride("c", "2026-12-15T12:00:00Z"), ride("past", "2026-12-13T14:59:00Z"), ride("a", "2026-12-13T16:00:00Z"), ride("b", "2026-12-14T02:00:00Z")],
      now,
    );
    expect(out.map((r) => r.id)).toEqual(["a", "b", "c"]);
  });

  it("groups by Eastern calendar day", () => {
    // 02:00Z Dec 14 is 9pm Dec 13 Eastern.
    const days = groupByDay(sortUpcoming([ride("a", "2026-12-13T16:00:00Z"), ride("b", "2026-12-14T02:00:00Z"), ride("c", "2026-12-14T15:00:00Z")], now));
    expect(days.map((d) => [d.key, d.rides.map((r) => r.id)])).toEqual([
      ["2026-12-13", ["a", "b"]],
      ["2026-12-14", ["c"]],
    ]);
  });

  it("filters by destination", () => {
    expect(parseDestFilter("bus")).toBe("bus");
    expect(parseDestFilter("nope")).toBe("all");
    expect(matchesFilter(ride("x", "2026-12-14T00:00:00Z", "greyhound"), "bus")).toBe(true);
    expect(matchesFilter(ride("x", "2026-12-14T00:00:00Z", "amtrak"), "rdu")).toBe(false);
    expect(matchesFilter(ride("x", "2026-12-14T00:00:00Z", "amtrak"), "all")).toBe(true);
  });

  it("shows first names, or a head count without them", () => {
    expect(riderNames(ride("x", now.toISOString(), "rdu", ["Alex"]))).toBe("Alex");
    expect(riderNames(ride("x", now.toISOString(), "rdu", ["Alex", "Sam"]))).toBe("Alex and Sam");
    expect(riderNames(ride("x", now.toISOString(), "rdu", ["A", "B", "C", "D"]))).toBe("A, B +2");
    expect(riderNames(ride("x", now.toISOString(), "rdu", [], 3))).toBe("3 going");
  });
});
