// Seed fake students, trips and rides so you can see the ranked list locally.
//
//   npm run seed                      # rides for tomorrow (Eastern time)
//   npm run seed -- --date 2026-12-18 # rides for a specific date
//   npm run seed -- --clean           # remove all seed data
//
// Needs NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY in .env.local.
// Seed users have emails like seed.alex@duke.edu. No emails are sent:
// accounts are created already confirmed, and nobody can sign in as them.
//
// Then add a trip: Leaving Duke → RDU, that date, 10:00 flight, earliest 8:00.
// Or: Back to Duke ← RDU, that date, flight lands 15:00. Either way you'll see
// every tier.

import { createClient } from "@supabase/supabase-js";
import { config } from "dotenv";
import { addMinutes, easternDateKey, easternToDate } from "../lib/time";

config({ path: ".env.local" });

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const secret = process.env.SUPABASE_SECRET_KEY;
if (!url || !secret) {
  console.error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY in .env.local first.");
  process.exit(1);
}
const admin = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });

const args = process.argv.slice(2);
const clean = args.includes("--clean");
const dateArg = args[args.indexOf("--date") + 1];
const date =
  args.includes("--date") && /^\d{4}-\d{2}-\d{2}$/.test(dateArg ?? "")
    ? dateArg
    : easternDateKey(addMinutes(new Date(), 24 * 60));

/** Exactly the addresses createSeedUser makes, so a real person is never matched. */
function isSeedEmail(email: string | undefined): boolean {
  const name = email?.match(/^seed\.([a-z]+)\.[a-z0-9]{1,5}@duke\.edu$/)?.[1];
  return !!name && RIDES.some((r) => [r, ...(r.riders ?? [])].some((p) => p.name.toLowerCase() === name));
}

/** Deletes these seed users' own rides, except any that a real person has joined. */
async function removeSeedRides(seedIds: string[]) {
  const { data: rides } = await must(
    admin.from("rides").select("id, ride_members(user_id)").in("creator_id", seedIds).returns<{ id: string; ride_members: { user_id: string }[] }[]>(),
  );
  for (const r of rides ?? []) {
    const others = r.ride_members.map((m) => m.user_id).filter((id) => !seedIds.includes(id));
    const real = await Promise.all(
      others.map(async (id) => !isSeedEmail((await admin.auth.admin.getUserById(id)).data.user?.email)),
    );
    if (!real.includes(true)) await must(admin.from("rides").delete().eq("id", r.id));
  }
}

async function removeSeedUsers() {
  let page = 1;
  let removed = 0;
  for (;;) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const seeds = data.users.filter((u) => isSeedEmail(u.email));
    // Rides outlive accounts, so remove the fake ones first.
    if (seeds.length) await removeSeedRides(seeds.map((u) => u.id));
    for (const u of seeds) {
      await admin.auth.admin.deleteUser(u.id); // cascades to their profile, trips and memberships
      removed++;
    }
    if (data.users.length < 200) break;
    if (seeds.length === 0) page++;
  }
  return removed;
}

interface SeedRide {
  name: string;
  year: number | null;
  /** Their own departure (or arrival, for return rides), as HH:MM on `date`. */
  departure: string;
  /** Proposed leave time HH:MM. */
  leave: string;
  destination?: string;
  /** "from" = coming back to Duke. Default "to". */
  direction?: "to" | "from";
  /** Extra riders already in the ride. */
  riders?: { name: string; year: number | null }[];
}

// Scenario: a 10:00am RDU flight with earliest leave 8:00 (window 8:00–8:05am) sees:
//   8:00 fits · 7:50 & 7:30 a little early · 7:00 & 6:00 stretch · 8:30 cutting it close · 8:45 hidden
const RIDES: SeedRide[] = [
  { name: "Alex", year: 2027, departure: "10:15", leave: "08:00", riders: [{ name: "Priya", year: 2026 }] },
  { name: "Sam", year: 2028, departure: "09:50", leave: "07:50" },
  { name: "Jordan", year: 2026, departure: "09:30", leave: "07:30", riders: [{ name: "Maya", year: 2027 }, { name: "Chris", year: null }] },
  { name: "Taylor", year: 2029, departure: "09:00", leave: "07:00" },
  { name: "Riley", year: 2027, departure: "08:00", leave: "06:00" },
  { name: "Casey", year: 2028, departure: "11:00", leave: "08:30" },
  { name: "Morgan", year: 2026, departure: "11:30", leave: "08:45" },
  { name: "Devon", year: 2027, departure: "12:00", leave: "09:45", destination: "amtrak" },

  // Back to Duke. A 3:00pm RDU landing (ready 3:30, waits until 4:30) sees:
  //   3:30 & 4:15 fits · 5:00 a little later · 6:30 stretch · 3:20 cutting it close · 3:10 hidden
  { name: "Avery", year: 2027, departure: "15:00", leave: "15:30", direction: "from", riders: [{ name: "Noah", year: 2028 }] },
  { name: "Quinn", year: 2026, departure: "15:45", leave: "16:15", direction: "from" },
  { name: "Harper", year: 2029, departure: "16:30", leave: "17:00", direction: "from" },
  { name: "Rowan", year: 2028, departure: "18:00", leave: "18:30", direction: "from" },
  { name: "Emery", year: 2027, departure: "14:50", leave: "15:20", direction: "from" },
  { name: "Sky", year: 2026, departure: "14:40", leave: "15:10", direction: "from" },
];

const DRIVE: Record<string, number> = { rdu: 25, amtrak: 10, greyhound: 10 };
const BUFFER: Record<string, number> = { rdu: 90, amtrak: 20, greyhound: 20 };
const RETURN_BUFFER: Record<string, number> = { rdu: 30, amtrak: 10, greyhound: 10 };

async function createSeedUser(name: string, year: number | null) {
  const email = `seed.${name.toLowerCase()}.${Math.random().toString(36).slice(2, 7)}@duke.edu`;
  const { data, error } = await admin.auth.admin.createUser({ email, email_confirm: true });
  if (error) throw error;
  const id = data.user.id;
  await must(admin.from("profiles").insert({ id, first_name: name, class_year: year }));
  await must(
    admin.from("contact_methods").insert([
      { user_id: id, kind: "duke_email", value: email, shared: true },
      { user_id: id, kind: "phone", value: "(919) 555-0100", shared: true },
      { user_id: id, kind: "instagram", value: `${name.toLowerCase()}.fake`, shared: false },
    ]),
  );
  return id;
}

async function createTrip(userId: string, destination: string, departureHHMM: string, direction: "to" | "from" = "to") {
  const departure = easternToDate(date, departureHHMM);
  let earliest: Date, latest: Date;
  if (direction === "from") {
    earliest = addMinutes(departure, RETURN_BUFFER[destination]);
    latest = addMinutes(earliest, 60);
  } else {
    latest = addMinutes(departure, -(BUFFER[destination] + DRIVE[destination]));
    earliest = addMinutes(latest, -120);
  }
  const { data } = await must(
    admin
      .from("trips")
      .insert({
        user_id: userId,
        destination,
        direction,
        departure_at: departure.toISOString(),
        buffer_min: direction === "from" ? RETURN_BUFFER[destination] : BUFFER[destination],
        earliest_leave: earliest.toISOString(),
        latest_leave: latest.toISOString(),
      })
      .select("*")
      .single(),
  );
  return data as { id: string; earliest_leave: string; latest_leave: string; departure_at: string };
}

async function must<T extends { error: unknown }>(p: PromiseLike<T>): Promise<T> {
  const r = await p;
  if (r.error) throw r.error;
  return r;
}

async function main() {
  const removed = await removeSeedUsers();
  if (removed) console.log(`Removed ${removed} old seed users.`);
  if (clean) return;

  for (const r of RIDES) {
    const destination = r.destination ?? "rdu";
    const creator = await createSeedUser(r.name, r.year);
    const trip = await createTrip(creator, destination, r.departure, r.direction);
    const { data: ride } = await must(
      admin
        .from("rides")
        .insert({
          creator_id: creator,
          destination,
          direction: r.direction ?? "to",
          leave_at: easternToDate(date, r.leave).toISOString(),
          capacity: 6,
        })
        .select("id")
        .single(),
    );
    const members = [{ user: creator, trip }];
    for (const extra of r.riders ?? []) {
      const uid = await createSeedUser(extra.name, extra.year);
      members.push({ user: uid, trip: await createTrip(uid, destination, r.departure, r.direction) });
    }
    await must(
      admin.from("ride_members").insert(
        members.map((m) => ({
          ride_id: ride!.id,
          user_id: m.user,
          trip_id: m.trip.id,
          earliest_leave: m.trip.earliest_leave,
          latest_leave: m.trip.latest_leave,
          departure_at: m.trip.departure_at,
        })),
      ),
    );
    console.log(`  ${(r.direction === "from" ? "← " : "→ ") + destination.padEnd(7)} ${r.leave}  ${r.name}${r.riders ? ` +${r.riders.length}` : ""}`);
  }
  console.log(`\nSeeded ${RIDES.length} rides for ${date}.`);
  console.log("Now add a trip: Leaving Duke → RDU Airport, that date, 10:00 flight, earliest 8:00.");
  console.log("Or: Back to Duke ← RDU Airport, that date, flight lands 15:00.");
}

main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
