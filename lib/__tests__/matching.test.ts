import { describe, expect, it } from "vitest";
import { getDestination } from "../destinations";
import {
  classify,
  computeReturnWindow,
  computeWindow,
  defaultLatestWait,
  defaultEarliestLeave,
  describeConflict,
  describeWindow,
  groupSavings,
  groupWindow,
  joinConfirmMessage,
  latestLeave,
  nearestTimeInWindow,
  rankRides,
  readyToLeave,
  splitFare,
  wouldConflict,
  type MemberWindow,
  type RankContext,
} from "../matching";
import { easternToDate, formatTime } from "../time";

const rdu = getDestination("rdu")!;
const amtrak = getDestination("amtrak")!;
const t = (time: string, date = "2026-12-14") => easternToDate(date, time);

function rduContext(departure: Date, earliest?: Date): RankContext {
  const latest = latestLeave(departure, rdu.defaultBufferMinutes, rdu.driveMinutes);
  return {
    window: { earliest: earliest ?? defaultEarliestLeave(latest), latest },
    departure,
    driveMinutes: rdu.driveMinutes,
    minArrivalBeforeDepartureMinutes: rdu.minArrivalBeforeDepartureMinutes,
    departureNoun: rdu.departureNoun,
  };
}

const rides = (...times: string[]) => times.map((time) => ({ id: time, leaveAt: t(time) }));

describe("trip window", () => {
  it("10:00am RDU flight → latest leave 8:05am", () => {
    const latest = latestLeave(t("10:00"), 90, 25);
    expect(formatTime(latest)).toBe("8:05am");
  });

  it("defaults earliest leave to 2 hrs before latest", () => {
    expect(formatTime(defaultEarliestLeave(t("08:05")))).toBe("6:05am");
  });

  it("describes the window in plain English", () => {
    const r = computeWindow({ departure: t("10:00"), bufferMinutes: 90, driveMinutes: 25, earliestLeave: t("08:00") });
    expect(r.ok).toBe(true);
    if (r.ok) expect(describeWindow(r.window)).toBe("You'll need to leave campus between 8:00 and 8:05am.");
  });

  it("keeps both am/pm markers when the window crosses noon", () => {
    expect(describeWindow({ earliest: t("11:30"), latest: t("12:15") })).toBe(
      "You'll need to leave campus between 11:30am and 12:15pm.",
    );
  });

  it("uses 'at' when earliest equals latest", () => {
    expect(describeWindow({ earliest: t("08:05"), latest: t("08:05") })).toBe("You'll need to leave campus at 8:05am.");
  });

  it("rejects an earliest time after the latest leave time", () => {
    const r = computeWindow({ departure: t("10:00"), bufferMinutes: 90, driveMinutes: 25, earliestLeave: t("08:30") });
    expect(r.ok).toBe(false);
  });

  it("respects a custom airport buffer (3 hrs international)", () => {
    expect(formatTime(latestLeave(t("10:00"), 180, 25))).toBe("6:35am");
  });

  it("handles a just-after-midnight flight (window falls on the previous evening)", () => {
    const dep = t("00:30", "2026-12-15");
    const latest = latestLeave(dep, 90, 25);
    expect(formatTime(latest)).toBe("10:35pm");
    expect(describeWindow({ earliest: defaultEarliestLeave(latest), latest })).toBe(
      "You'll need to leave campus between 8:35 and 10:35pm.",
    );
  });
});

describe("ranking: 10am RDU flight with 2 hrs of flexibility (window 6:05–8:05am)", () => {
  const ctx = rduContext(t("10:00"));
  const ranked = rankRides(rides("08:00", "07:50", "07:30", "07:00", "06:00", "08:30"), ctx);
  const byId = Object.fromEntries(ranked.map((r) => [r.ride.id, r]));

  it("puts 8:00, 7:50, 7:30, 7:00 in 'fits', latest first", () => {
    expect(ranked.filter((r) => r.tier === "fits").map((r) => r.ride.id)).toEqual(["08:00", "07:50", "07:30", "07:00"]);
  });

  it("puts 6:00 in 'a little early' (5 min)", () => {
    expect(byId["06:00"].tier).toBe("early");
    expect(byId["06:00"].label).toBe("5 min earlier than you wanted");
  });

  it("shows 8:30 as 'cutting it close' (arrive 8:55, 65 min before flight)", () => {
    expect(byId["08:30"].tier).toBe("close");
    expect(byId["08:30"].spareMinutes).toBe(65);
    expect(byId["08:30"].label).toContain("1 hr 5 min before your flight");
  });

  it("orders tiers fits → early → close", () => {
    expect(ranked.map((r) => r.tier)).toEqual(["fits", "fits", "fits", "fits", "early", "close"]);
  });
});

describe("ranking: 10am RDU flight, earliest 8:00am (window 8:00–8:05am)", () => {
  const ctx = rduContext(t("10:00"), t("08:00"));
  const ranked = rankRides(rides("06:00", "07:00", "07:30", "07:50", "08:00", "08:30", "08:40"), ctx);
  const byId = Object.fromEntries(ranked.map((r) => [r.ride.id, r]));

  it("ranks every ride into the expected tier, closest first", () => {
    expect(ranked.map((r) => [r.ride.id, r.tier])).toEqual([
      ["08:00", "fits"],
      ["07:50", "early"],
      ["07:30", "early"],
      ["07:00", "stretch"],
      ["06:00", "stretch"],
      ["08:30", "close"],
    ]);
  });

  it("labels early and stretch rides with how much earlier they are", () => {
    expect(byId["07:30"].label).toBe("30 min earlier than you wanted");
    expect(byId["07:00"].label).toBe("1 hr earlier than you wanted");
    expect(byId["06:00"].label).toBe("2 hrs earlier than you wanted");
  });

  it("hides 8:40 (would arrive 9:05, only 55 min before the flight)", () => {
    expect(byId["08:40"]).toBeUndefined();
  });

  it("builds the join confirmation text", () => {
    expect(joinConfirmMessage(byId["07:00"], "flight")).toBe("This leaves 1 hr earlier than you wanted. Join anyway?");
    expect(joinConfirmMessage(byId["08:00"], "flight")).toBeNull();
  });
});

describe("ranking edge cases", () => {
  it("still shows a far-off stretch ride when it's the only option, labeled as closest", () => {
    const ranked = rankRides(rides("06:00"), rduContext(t("10:00"), t("08:00")));
    expect(ranked).toHaveLength(1);
    expect(ranked[0].tier).toBe("stretch");
    expect(ranked[0].label).toBe("2 hrs earlier — but it's the closest ride");
  });

  it("only the first stretch ride gets the 'closest ride' label", () => {
    const ranked = rankRides(rides("06:00", "07:00"), rduContext(t("10:00"), t("08:00")));
    expect(ranked[0].label).toBe("1 hr earlier — but it's the closest ride");
    expect(ranked[1].label).toBe("2 hrs earlier than you wanted");
  });

  it("returns an empty list when there are no rides at all", () => {
    expect(rankRides([], rduContext(t("10:00")))).toEqual([]);
  });

  it("treats exactly 45 min early as 'early' and 46 min as 'stretch'", () => {
    const ctx = rduContext(t("10:00"), t("08:00"));
    expect(classify(t("07:15"), ctx)?.tier).toBe("early");
    expect(classify(t("07:14"), ctx)?.tier).toBe("stretch");
  });

  it("treats window edges as 'fits'", () => {
    const ctx = rduContext(t("10:00"), t("08:00"));
    expect(classify(t("08:00"), ctx)?.tier).toBe("fits");
    expect(classify(t("08:05"), ctx)?.tier).toBe("fits");
  });

  it("shows a close ride with exactly 60 min to spare, hides 59", () => {
    const ctx = rduContext(t("10:00"), t("08:00"));
    expect(classify(t("08:35"), ctx)?.tier).toBe("close"); // arrive 9:00
    expect(classify(t("08:36"), ctx)).toBeNull(); // arrive 9:01
  });

  it("uses the 15-min rule for trains", () => {
    const dep = t("09:00");
    const latest = latestLeave(dep, amtrak.defaultBufferMinutes, amtrak.driveMinutes); // 8:30
    const ctx: RankContext = {
      window: { earliest: t("08:00"), latest },
      departure: dep,
      driveMinutes: amtrak.driveMinutes,
      minArrivalBeforeDepartureMinutes: amtrak.minArrivalBeforeDepartureMinutes,
    };
    expect(classify(t("08:35"), ctx)?.tier).toBe("close"); // arrive 8:45, 15 min spare
    expect(classify(t("08:36"), ctx)).toBeNull();
  });

  it("handles an early-morning 6am flight with rides the night before", () => {
    const ctx = rduContext(t("06:00", "2026-12-15")); // window 2:05–4:05am Dec 15
    const ranked = rankRides(
      [
        { id: "late-night", leaveAt: t("23:30", "2026-12-14") },
        { id: "3am", leaveAt: t("03:00", "2026-12-15") },
        { id: "1:30am", leaveAt: t("01:30", "2026-12-15") },
      ],
      ctx,
    );
    expect(ranked.map((r) => [r.ride.id, r.tier])).toEqual([
      ["3am", "fits"],
      ["1:30am", "early"],
      ["late-night", "stretch"],
    ]);
    expect(ranked[2].label).toBe("2 hrs 35 min earlier than you wanted");
  });

  it("breaks ties inside a tier by preferring the later ride", () => {
    const ranked = rankRides(rides("07:00", "07:45", "07:30"), rduContext(t("10:00")));
    expect(ranked.map((r) => r.ride.id)).toEqual(["07:45", "07:30", "07:00"]);
  });
});

describe("group window", () => {
  const m = (name: string, earliest: string, latest: string): MemberWindow => ({
    userId: name,
    name,
    earliest: t(earliest),
    latest: t(latest),
  });

  it("is the intersection of everyone's windows, suggesting the latest time", () => {
    const g = groupWindow([m("Alex", "06:00", "08:05"), m("Sam", "07:00", "08:30"), m("Jo", "06:30", "07:45")]);
    expect(g?.ok).toBe(true);
    if (g?.ok) {
      expect(formatTime(g.earliest)).toBe("7:00am");
      expect(formatTime(g.latest)).toBe("7:45am");
      expect(formatTime(g.suggested)).toBe("7:45am");
    }
  });

  it("for a single member, the group window is their window", () => {
    const g = groupWindow([m("Alex", "06:00", "08:05")]);
    expect(g?.ok && formatTime(g.suggested)).toBe("8:05am");
  });

  it("returns null for an empty ride", () => {
    expect(groupWindow([])).toBeNull();
  });

  it("reports conflicts when the intersection is empty", () => {
    const g = groupWindow([m("Sam", "06:00", "07:30"), m("Alex", "08:00", "08:05")]);
    expect(g?.ok).toBe(false);
    if (g && !g.ok) {
      expect(g.conflicts).toHaveLength(1);
      expect(g.conflicts[0].gapMinutes).toBe(30);
      expect(describeConflict(g.conflicts[0])).toBe(
        "Sam has to leave by 7:30am, but Alex can't leave until 8:00am (30 min apart).",
      );
      // Fallback picks the earliest deadline so nobody misses their flight.
      expect(formatTime(g.suggested)).toBe("7:30am");
    }
  });

  it("lists the biggest conflict first when several exist", () => {
    const g = groupWindow([m("A", "05:00", "06:00"), m("B", "06:30", "09:00"), m("C", "08:00", "09:00")]);
    expect(g && !g.ok && g.conflicts.map((c) => [c.a.name, c.b.name, c.gapMinutes])).toEqual([
      ["A", "C", 120],
      ["A", "B", 30],
    ]);
  });

  it("treats touching windows (one ends when the other starts) as compatible", () => {
    const g = groupWindow([m("A", "07:00", "08:00"), m("B", "08:00", "09:00")]);
    expect(g?.ok && formatTime(g.suggested)).toBe("8:00am");
  });

  it("works across midnight", () => {
    const g = groupWindow([
      { userId: "a", name: "A", earliest: t("22:00", "2026-12-14"), latest: t("00:30", "2026-12-15") },
      { userId: "b", name: "B", earliest: t("23:45", "2026-12-14"), latest: t("02:00", "2026-12-15") },
    ]);
    expect(g?.ok).toBe(true);
    if (g?.ok) {
      expect(formatTime(g.earliest)).toBe("11:45pm");
      expect(formatTime(g.suggested)).toBe("12:30am");
    }
  });

  it("detects when a newcomer would create a conflict", () => {
    const group = [m("Sam", "06:00", "07:30")];
    expect(wouldConflict(group, m("Alex", "08:00", "08:05"))).toBe(true);
    expect(wouldConflict(group, m("Jo", "07:00", "08:00"))).toBe(false);
  });

  it("finds the nearest time inside a window for the one-tap shift", () => {
    const w = { earliest: t("07:45"), latest: t("08:05") };
    expect(formatTime(nearestTimeInWindow(t("07:00"), w))).toBe("7:45am");
    expect(formatTime(nearestTimeInWindow(t("09:00"), w))).toBe("8:05am");
    expect(formatTime(nearestTimeInWindow(t("07:50"), w))).toBe("7:50am");
  });
});

describe("fares", () => {
  it("splits $40 three ways ≈ $13 each", () => {
    expect(splitFare(40, 3)).toBe(13);
    expect(splitFare(40, 4)).toBe(10);
    expect(splitFare(40, 0)).toBe(40);
  });

  it("estimates savings versus everyone riding alone", () => {
    expect(groupSavings(40, 1)).toBe(0);
    expect(groupSavings(40, 3)).toBe(80);
  });
});

describe("coming back to Duke (direction: from)", () => {
  // 3:00pm RDU landing, 30 min to get bags → ready 3:30; default wait 1 hr → 4:30.
  const arrival = t("15:00");
  const ready = readyToLeave(arrival, rdu.defaultReturnBufferMinutes);
  const ctx: RankContext = {
    window: { earliest: ready, latest: defaultLatestWait(ready) },
    departure: arrival,
    driveMinutes: rdu.driveMinutes,
    minArrivalBeforeDepartureMinutes: rdu.minArrivalBeforeDepartureMinutes,
    minReadyAfterArrivalMinutes: rdu.minReadyAfterArrivalMinutes,
    direction: "from",
    departureNoun: "flight",
  };

  it("computes the return window: ready 3:30, wait until 4:30", () => {
    expect(formatTime(ctx.window.earliest)).toBe("3:30pm");
    expect(formatTime(ctx.window.latest)).toBe("4:30pm");
    expect(describeWindow(ctx.window, "from", "the airport")).toBe("You can leave the airport between 3:30 and 4:30pm.");
  });

  it("rejects a latest-wait time before you're ready", () => {
    expect(computeReturnWindow({ arrival, exitBufferMinutes: 30, latestLeave: t("15:20") }).ok).toBe(false);
    expect(computeReturnWindow({ arrival, exitBufferMinutes: 30, latestLeave: t("15:30") }).ok).toBe(true);
  });

  it("ranks rides mirrored: fits (earliest first) → a little later → stretch → cutting it close", () => {
    const ranked = rankRides(rides("16:00", "15:30", "17:00", "18:30", "15:20", "15:10"), ctx);
    expect(ranked.map((r) => [r.ride.id, r.tier])).toEqual([
      ["15:30", "fits"],
      ["16:00", "fits"],
      ["17:00", "early"], // 30 min later than 4:30
      ["18:30", "stretch"], // 2 hrs later
      ["15:20", "close"], // 20 min after landing, 10 min before ready
    ]);
    // 3:10 leaves only 10 min after landing → hidden (min 15).
    expect(ranked.find((r) => r.ride.id === "15:10")).toBeUndefined();
  });

  it("labels return-trip tiers", () => {
    const byId = Object.fromEntries(rankRides(rides("17:00", "18:30", "15:20"), ctx).map((r) => [r.ride.id, r]));
    expect(byId["17:00"].label).toBe("30 min later than you wanted");
    expect(byId["18:30"].label).toBe("2 hrs later than you wanted");
    expect(byId["15:20"].label).toBe("Leaves 10 min before you said you'd be ready — only 20 min after your flight gets in");
    expect(joinConfirmMessage(byId["17:00"], "flight", "from")).toBe("You'd wait 30 min longer than you wanted. Join anyway?");
  });

  it("labels the only far-off ride as the closest one", () => {
    const ranked = rankRides(rides("19:00"), ctx);
    expect(ranked[0].label).toBe("2 hrs 30 min later — but it's the closest ride");
  });

  it("suggests the EARLIEST shared time for return groups", () => {
    const m = (name: string, a: string, b: string): MemberWindow => ({ userId: name, name, earliest: t(a), latest: t(b) });
    const g = groupWindow([m("Alex", "15:30", "16:30"), m("Sam", "16:00", "17:00")], "from");
    expect(g?.ok && formatTime(g.suggested)).toBe("4:00pm");
    // Conflict fallback: wait for the last person to be ready.
    const c = groupWindow([m("Alex", "15:30", "16:00"), m("Sam", "17:00", "18:00")], "from");
    expect(c && !c.ok && formatTime(c.suggested)).toBe("5:00pm");
  });

  it("handles a late-night arrival with rides after midnight", () => {
    const land = t("23:30");
    const w = { earliest: readyToLeave(land, 30), latest: defaultLatestWait(readyToLeave(land, 30)) }; // 12:00–1:00am
    const ranked = rankRides(
      [
        { id: "12:15am", leaveAt: t("00:15", "2026-12-15") },
        { id: "1:30am", leaveAt: t("01:30", "2026-12-15") },
      ],
      { ...ctx, window: w, departure: land },
    );
    expect(ranked.map((r) => [r.ride.id, r.tier])).toEqual([
      ["12:15am", "fits"],
      ["1:30am", "early"],
    ]);
  });
});

describe("rideStatus", () => {
  it("gives a short status for each tier", async () => {
    const { rideStatus } = await import("../matching");
    expect(rideStatus("fits", 0)).toEqual({ label: "Fits your time", tone: "good" });
    expect(rideStatus("early", 30).label).toBe("30 min earlier");
    expect(rideStatus("early", 30, "from").label).toBe("30 min later");
    expect(rideStatus("stretch", 90).label).toBe("1 hr 30 min earlier");
    expect(rideStatus("close", 0).tone).toBe("warn");
    expect(rideStatus("close", 0, "from").label).toBe("Leaves before you're ready");
  });
});

describe("far-off rides aren't matches", () => {
  it("hides a ride more than 6 hours before the window (e.g. the day before a flight)", () => {
    const ctx = rduContext(t("10:00"), t("08:00"));
    expect(classify(t("02:00"), ctx)?.tier).toBe("stretch"); // exactly 6 hrs early
    expect(classify(t("01:59"), ctx)).toBeNull();
    expect(classify(t("12:00", "2026-12-13"), ctx)).toBeNull(); // ~20 hrs early
  });
});
