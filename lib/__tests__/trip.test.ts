import { describe, expect, it } from "vitest";
import { parseTrip, resolveEarliest } from "../trip";
import { easternToDate, formatDateTime, formatTime } from "../time";

const now = easternToDate("2026-12-12", "12:00");
const base = {
  destination: "rdu",
  direction: "to" as const,
  date: "2026-12-14",
  departureTime: "10:00",
  bufferMinutes: 90,
  earliestTime: "08:00",
};

describe("trip form parsing", () => {
  it("computes the 8:00–8:05am window for a 10am flight", () => {
    const r = parseTrip(base, now);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(formatTime(r.window.earliest)).toBe("8:00am");
      expect(formatTime(r.window.latest)).toBe("8:05am");
    }
  });

  it("rejects an earliest time after the latest leave time", () => {
    const r = parseTrip({ ...base, earliestTime: "08:30" }, now);
    expect(r.ok).toBe(false);
  });

  it("rejects trips in the past", () => {
    expect(parseTrip({ ...base, date: "2026-12-11" }, now).ok).toBe(false);
  });

  it("rejects unknown destinations", () => {
    expect(parseTrip({ ...base, destination: "mars" }, now).ok).toBe(false);
  });

  it("puts a late-evening earliest time on the night before an early flight", () => {
    // 12:30am Dec 15 flight → latest 10:35pm Dec 14 — same evening.
    const r = parseTrip({ ...base, date: "2026-12-15", departureTime: "00:30", earliestTime: "21:00" }, now);
    expect(r.ok && formatDateTime(r.window.earliest)).toBe("Mon, Dec 14 at 9:00pm");
    // 3:00am Dec 15 flight → latest 1:05am; earliest 11:00pm is the night before.
    const r2 = parseTrip({ ...base, date: "2026-12-15", departureTime: "03:00", earliestTime: "23:00" }, now);
    expect(r2.ok && formatDateTime(r2.window.earliest)).toBe("Mon, Dec 14 at 11:00pm");
  });

  it("resolveEarliest returns null when the time can only be after the deadline", () => {
    expect(resolveEarliest(easternToDate("2026-12-14", "08:05"), "08:30")).toBeNull();
  });
});

describe("trip URL params", () => {
  it("round-trips through the URL", async () => {
    const { tripToParams, paramsToTrip } = await import("../trip");
    const f = { ...base };
    const back = paramsToTrip(new URLSearchParams(tripToParams(f)));
    expect(back).toEqual(f);
  });

  it("returns null when required fields are missing", async () => {
    const { paramsToTrip } = await import("../trip");
    expect(paramsToTrip({ dest: "rdu" })).toBeNull();
  });
});

describe("return trips (back to Duke)", () => {
  const ret = { destination: "rdu", direction: "from" as const, date: "2026-12-14", departureTime: "15:00", bufferMinutes: 30, earliestTime: "", latestTime: "16:30" };

  it("computes ready-to-leave and latest-wait times", () => {
    const r = parseTrip(ret, now);
    expect(r.ok && [formatTime(r.window.earliest), formatTime(r.window.latest)]).toEqual(["3:30pm", "4:30pm"]);
  });

  it("puts an after-midnight wait time on the next day", () => {
    const r = parseTrip({ ...ret, departureTime: "23:30", latestTime: "01:00" }, now);
    expect(r.ok && formatDateTime(r.window.latest)).toBe("Tue, Dec 15 at 1:00am");
  });

  it("rejects a wait time before you'd be ready", () => {
    expect(parseTrip({ ...ret, latestTime: "15:15" }, now).ok).toBe(false);
  });

  it("round-trips through the URL", async () => {
    const { tripToParams, paramsToTrip } = await import("../trip");
    const qs = tripToParams(ret);
    expect(qs).toContain("dir=from");
    expect(paramsToTrip(new URLSearchParams(qs))).toEqual(ret);
  });
});

describe("earliest + latest leave times (going out)", () => {
  it("defaults both to 2 hours before a flight, 30 min before a train", async () => {
    const { defaultLeaveTime } = await import("../trip");
    expect(defaultLeaveTime("rdu", "2026-12-14", "10:00")).toBe("08:00");
    expect(defaultLeaveTime("amtrak", "2026-12-14", "10:00")).toBe("09:30");
  });

  it("the default (both 8:00) is a valid trip that leaves at 8:00am", async () => {
    const { bufferFromLatestLeave } = await import("../trip");
    const buf = bufferFromLatestLeave("rdu", "2026-12-14", "10:00", "08:00")!;
    expect(buf).toBe(95);
    const r = parseTrip({ ...base, bufferMinutes: buf, earliestTime: "08:00" }, now);
    expect(r.ok && [formatTime(r.window.earliest), formatTime(r.window.latest)]).toEqual(["8:00am", "8:00am"]);
  });

  it("reads late=HH:MM from the URL in place of buf", async () => {
    const { paramsToTrip } = await import("../trip");
    const f = paramsToTrip(new URLSearchParams("dest=rdu&date=2026-12-14&time=10:00&early=07:00&late=08:15"))!;
    const r = parseTrip(f, now);
    expect(r.ok && [formatTime(r.window.earliest), formatTime(r.window.latest)]).toEqual(["7:00am", "8:15am"]);
  });

  it("lets you leave as late as you like, as long as it's before the flight", async () => {
    const { bufferFromLatestLeave } = await import("../trip");
    for (const late of ["09:00", "09:45"]) {
      const buf = bufferFromLatestLeave("rdu", "2026-12-14", "10:00", late)!;
      const r = parseTrip({ ...base, bufferMinutes: buf, earliestTime: "08:00" }, now);
      expect(r.ok && formatTime(r.window.latest)).toBe(late === "09:00" ? "9:00am" : "9:45am");
    }
  });

  it("rejects a latest time after the flight leaves", async () => {
    const { bufferFromLatestLeave } = await import("../trip");
    for (const [time, late] of [["10:00", "10:30"], ["20:00", "21:00"]]) {
      const buf = bufferFromLatestLeave("rdu", "2026-12-14", time, late)!;
      const r = parseTrip({ ...base, departureTime: time, bufferMinutes: buf, earliestTime: "08:00" }, now);
      expect(!r.ok && r.error).toMatch(/after your flight leaves/);
    }
  });

  it("rejects an earliest time after the latest", async () => {
    const { bufferFromLatestLeave } = await import("../trip");
    const buf = bufferFromLatestLeave("rdu", "2026-12-14", "10:00", "07:30")!;
    const r = parseTrip({ ...base, bufferMinutes: buf, earliestTime: "08:00" }, now);
    expect(!r.ok && r.error).toMatch(/after your latest time/);
  });

  it("puts a late-night latest time on the night before an early flight", async () => {
    const { resolveLatestLeave } = await import("../trip");
    const dep = easternToDate("2026-12-14", "06:00");
    expect(formatDateTime(resolveLatestLeave(dep, "23:30")!)).toMatch(/Dec 13/);
  });
});
