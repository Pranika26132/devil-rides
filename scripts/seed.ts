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
// Then sign in as yourself and add a trip: RDU, that date, 10:00 flight,
// earliest 8:00. You'll see every tier: fits, a little early, stretch, and
// cutting it close.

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

async function removeSeedUsers() {
  let page = 1;
  let removed = 0;
  for (;;) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const seeds = data.users.filter((u) => u.email?.startsWith("seed."));
    for (const u of seeds) {
      await admin.auth.admin.deleteUser(u.id); // cascades to all their rows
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
  /** Their own departure, as HH:MM on `date`. */
  departure: string;
  /** Proposed leave time HH:MM (may be the previous evening if it ends with "-1"). */
  leave: string;
  pickup: string;
  destination?: string;
  capacity?: 4 | 6;
  /** Extra riders already in the ride. */
  riders?: { name: string; year: number | null }[];
}

// Scenario: a 10:00am RDU flight with earliest leave 8:00 (window 8:00–8:05am) sees:
//   8:00 fits · 7:50 & 7:30 a little early · 7:00 & 6:00 stretch · 8:30 cutting it close · 8:45 hidden
const RIDES: SeedRide[] = [
  { name: "Alex", year: 2027, departure: "10:15", leave: "08:00", pickup: "west", riders: [{ name: "Priya", year: 2026 }] },
  { name: "Sam", year: 2028, departure: "09:50", leave: "07:50", pickup: "east" },
  { name: "Jordan", year: 2026, departure: "09:30", leave: "07:30", pickup: "west", capacity: 6, riders: [{ name: "Maya", year: 2027 }, { name: "Chris", year: null }] },
  { name: "Taylor", year: 2029, departure: "09:00", leave: "07:00", pickup: "central" },
  { name: "Riley", year: 2027, departure: "08:00", leave: "06:00", pickup: "east" },
  { name: "Casey", year: 2028, departure: "11:00", leave: "08:30", pickup: "west" },
  { name: "Morgan", year: 2026, departure: "11:30", leave: "08:45", pickup: "west" },
  { name: "Devon", year: 2027, departure: "12:00", leave: "09:45", pickup: "central", destination: "amtrak" },
];

const DRIVE: Record<string, number> = { rdu: 25, amtrak: 10, greyhound: 10 };
const BUFFER: Record<string, number> = { rdu: 90, amtrak: 20, greyhound: 20 };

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

async function createTrip(userId: string, destination: string, departureHHMM: string, pickup: string) {
  const departure = easternToDate(date, departureHHMM);
  const latest = addMinutes(departure, -(BUFFER[destination] + DRIVE[destination]));
  const earliest = addMinutes(latest, -120);
  const { data } = await must(
    admin
      .from("trips")
      .insert({
        user_id: userId,
        destination,
        pickup_spot: pickup,
        departure_at: departure.toISOString(),
        buffer_min: BUFFER[destination],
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
    const trip = await createTrip(creator, destination, r.departure, r.pickup);
    const { data: ride } = await must(
      admin
        .from("rides")
        .insert({
          creator_id: creator,
          destination,
          pickup_spot: r.pickup,
          leave_at: easternToDate(date, r.leave).toISOString(),
          capacity: r.capacity ?? 4,
        })
        .select("id")
        .single(),
    );
    const members = [{ user: creator, trip }];
    for (const extra of r.riders ?? []) {
      const uid = await createSeedUser(extra.name, extra.year);
      members.push({ user: uid, trip: await createTrip(uid, destination, r.departure, r.pickup) });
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
    console.log(`  ${destination.padEnd(7)} ${r.leave}  ${r.name}${r.riders ? ` +${r.riders.length}` : ""}`);
  }
  console.log(`\nSeeded ${RIDES.length} rides for ${date}.`);
  console.log("Now sign in and add a trip: RDU Airport, that date, 10:00 flight, earliest 8:00.");
}

main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
