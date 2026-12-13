// The join flow must never loop: a ride's Join goes to a page that can join
// that exact ride, and profile setup finishes the join/post the user tapped.
import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { completeIntent, intentUrl, parseIntent } from "../intent";
import { isPublic } from "../public-paths";
import { easternToDate, formatTime } from "../time";
import { parseTrip, paramsToTrip, tripFieldsForRide, tripToParams } from "../trip";
import { rideHref } from "../upcoming";

const now = easternToDate("2026-12-12", "12:00");
const RIDE = "97d9c277-fc60-4fa6-a464-5233f2c2fa08";

describe("ride links from the public lists", () => {
  it("go to the ride's own page, which signed-out visitors can open", () => {
    expect(rideHref(RIDE)).toBe(`/rides/${RIDE}`);
    expect(isPublic(rideHref(RIDE))).toBe(true);
  });

  it("keep private pages private", () => {
    for (const p of ["/my", "/profile", "/verify", "/stats", `/rides/${RIDE}/x`, "/rides/not-a-ride"]) {
      expect(isPublic(p)).toBe(false);
    }
    for (const p of ["/", "/rides", "/rides/all", "/trip/new", "/start", "/login", "/auth/confirm"]) {
      expect(isPublic(p)).toBe(true);
    }
  });
});

describe("joining a specific ride from its page (tripFieldsForRide)", () => {
  const out = { destination: "rdu", direction: "to" as const, leaveAt: easternToDate("2026-12-28", "12:00") };

  it("builds a trip whose window contains the ride (leaving Duke)", () => {
    const r = tripFieldsForRide(out, "2026-12-28", "14:15", now);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // Survives the URL round trip used while signing up.
    const parsed = parseTrip(paramsToTrip(new URLSearchParams(tripToParams(r.fields)))!, now);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.window.earliest.getTime()).toBeLessThanOrEqual(out.leaveAt.getTime());
    expect(parsed.window.latest.getTime()).toBeGreaterThanOrEqual(out.leaveAt.getTime());
  });

  it("works for a ride the night before an early flight", () => {
    const night = { ...out, leaveAt: easternToDate("2026-12-27", "23:30") };
    expect(tripFieldsForRide(night, "2026-12-28", "06:00", now).ok).toBe(true);
  });

  it("refuses a flight that leaves before the ride", () => {
    const r = tripFieldsForRide(out, "2026-12-28", "11:30", now);
    expect(r).toEqual({ ok: false, error: expect.stringContaining("too late for that flight") });
  });

  it("builds a trip for a ride back to Duke that leaves after you land", () => {
    const back = { destination: "rdu", direction: "from" as const, leaveAt: easternToDate("2026-12-28", "16:00") };
    const r = tripFieldsForRide(back, "2026-12-28", "15:00", now);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const parsed = parseTrip(r.fields, now);
    expect(parsed.ok && formatTime(parsed.window.latest)).toBe("4:00pm");
  });

  it("refuses a ride back that leaves before you'd be ready", () => {
    const back = { destination: "rdu", direction: "from" as const, leaveAt: easternToDate("2026-12-28", "15:10") };
    const r = tripFieldsForRide(back, "2026-12-28", "15:00", now);
    expect(r).toEqual({ ok: false, error: expect.stringContaining("before you'd be ready") });
  });

  it("asks for a time when it's missing", () => {
    expect(tripFieldsForRide(out, "2026-12-28", "", now).ok).toBe(false);
  });
});

describe("intent URLs", () => {
  const q = "dest=rdu&date=2026-12-28&time=14%3A00&early=12%3A00&buf=95";

  it("round-trip join and post", () => {
    expect(parseIntent(intentUrl(q, "join", RIDE))).toEqual({ intent: "join", rideId: RIDE, tripQuery: q, back: `/rides?${q}` });
    expect(parseIntent(intentUrl(q, "post"))).toEqual({ intent: "post", rideId: undefined, tripQuery: q, back: `/rides?${q}` });
  });

  it("ignore anything that isn't a join/post on /rides", () => {
    expect(parseIntent("/my")).toBeNull();
    expect(parseIntent(`/rides?${q}`)).toBeNull();
    expect(parseIntent(`/rides?${q}&intent=join`)).toBeNull(); // join needs a ride
    expect(parseIntent(`/profile?intent=post`)).toBeNull();
  });
});

/** Just enough of the Supabase client for ensureTrip + rpc. */
function fakeSupabase(rpc: (fn: string, args: Record<string, unknown>) => { data?: unknown; error?: { message: string } | null }) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const query = {
    select: () => query,
    eq: () => query,
    limit: () => query,
    maybeSingle: async () => ({ data: { id: "trip-1" }, error: null }),
  };
  const client = {
    from: () => query,
    rpc: vi.fn(async (fn: string, args: Record<string, unknown>) => {
      calls.push({ fn, args });
      const r = rpc(fn, args);
      return { data: r.data ?? null, error: r.error ?? null };
    }),
  };
  return { client: client as unknown as SupabaseClient, calls };
}

describe("profile setup finishes what the user tapped (completeIntent)", () => {
  const q = tripToParams({ destination: "rdu", direction: "to", date: "2027-01-05", departureTime: "14:00", bufferMinutes: 95, earliestTime: "12:00" });

  it("joins the ride and goes straight into it", async () => {
    const { client, calls } = fakeSupabase(() => ({}));
    expect(await completeIntent(client, "u1", intentUrl(q, "join", RIDE))).toBe(`/rides/${RIDE}?joined=1`);
    expect(calls).toEqual([{ fn: "join_ride", args: { p_ride_id: RIDE, p_trip_id: "trip-1", p_leave_current: false } }]);
  });

  it("posts the ride and goes straight into it", async () => {
    const { client, calls } = fakeSupabase(() => ({ data: "new-ride" }));
    expect(await completeIntent(client, "u1", intentUrl(q, "post"))).toBe("/rides/new-ride?posted=1");
    expect(calls[0].fn).toBe("create_ride");
  });

  it("on failure, goes back to the list with the real error (and no intent, so no loop)", async () => {
    const { client } = fakeSupabase(() => ({ error: { message: "This ride is full." } }));
    const dest = await completeIntent(client, "u1", intentUrl(q, "join", RIDE));
    expect(dest).toBe(`/rides?${q}&error=${encodeURIComponent("This ride is full.")}`);
    expect(parseIntent(dest!)).toBeNull();
  });

  it("does nothing for a plain next URL", async () => {
    const { client, calls } = fakeSupabase(() => ({}));
    expect(await completeIntent(client, "u1", "/my")).toBeNull();
    expect(calls).toEqual([]);
  });
});
