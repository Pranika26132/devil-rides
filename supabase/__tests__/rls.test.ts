// Runs the real migration against an in-memory Postgres (PGlite) with a tiny
// stand-in for Supabase's `auth` schema, then checks the privacy rules and
// ride functions as different signed-in users.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { cleanupSql } from "../../e2e/lib.mjs";

const SUPABASE_SHIM = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key, email text, email_change text default '',
                           email_confirmed_at timestamptz default now(), is_anonymous boolean not null default false);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.jwt() returns jsonb language sql stable as
    $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  grant usage on schema public, auth to anon, authenticated;
  grant execute on all functions in schema auth to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
`;

const ids = {
  alex: "00000000-0000-0000-0000-00000000000a",
  sam: "00000000-0000-0000-0000-00000000000b",
  jo: "00000000-0000-0000-0000-00000000000c",
};
type Who = keyof typeof ids;

let db: PGlite;

const guests: Record<string, string> = {};

async function as<T = Record<string, unknown>>(who: Who | "anon" | `guest:${string}`, sql: string, params: unknown[] = []) {
  await db.exec("reset role");
  if (who.startsWith("guest:")) {
    const id = guests[who.slice(6)];
    const claims = JSON.stringify({ sub: id, is_anonymous: true, email: "" });
    await db.query(`select set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claims', $2, false)`, [id, claims]);
    await db.exec("set role authenticated");
  } else if (who === "anon") {
    await db.exec(`set role anon; select set_config('request.jwt.claim.sub', '', false); select set_config('request.jwt.claims', '', false);`);
  } else {
    const claims = JSON.stringify({ sub: ids[who as Who], email: `${who}@duke.edu` });
    await db.query(`select set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claims', $2, false)`, [ids[who as Who], claims]);
    await db.exec("set role authenticated");
  }
  try {
    return (await db.query<T>(sql, params)).rows;
  } finally {
    await db.exec("reset role");
  }
}

// A trip departing tomorrow at 10:00 Eastern.
const tripSql = `
  insert into public.trips (user_id, destination, departure_at, buffer_min, earliest_leave, latest_leave)
  values (auth.uid(), 'rdu',
          date_trunc('day', now() at time zone 'America/New_York') at time zone 'America/New_York' + interval '1 day 10 hours',
          90,
          date_trunc('day', now() at time zone 'America/New_York') at time zone 'America/New_York' + interval '1 day 6 hours 5 minutes',
          date_trunc('day', now() at time zone 'America/New_York') at time zone 'America/New_York' + interval '1 day 8 hours 5 minutes')
  returning id`;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(SUPABASE_SHIM);
  const dir = path.resolve(import.meta.dirname, "../migrations");
  for (const f of readdirSync(dir).sort()) await db.exec(readFileSync(path.join(dir, f), "utf8"));

  for (const [name, id] of Object.entries(ids)) {
    await db.query("insert into auth.users (id, email) values ($1, $2)", [id, `${name}@duke.edu`]);
    await as(name as Who, "insert into public.profiles (id, first_name, class_year) values (auth.uid(), $1, 2027)", [name]);
    await as(name as Who, "insert into public.contact_methods (user_id, kind, value, shared) values (auth.uid(), 'phone', $1, true), (auth.uid(), 'instagram', $2, false)", [`555-${name}`, `@${name}`]);
  }
});

describe("@duke.edu enforcement", () => {
  it("rejects non-Duke accounts at the database level", async () => {
    await expect(
      db.query("insert into auth.users (id, email) values (gen_random_uuid(), 'someone@gmail.com')"),
    ).rejects.toThrow(/only for @duke.edu/);
    await expect(
      db.query("insert into auth.users (id, email) values (gen_random_uuid(), 'x@alumni.duke.edu')"),
    ).rejects.toThrow(/only for @duke.edu/);
  });

  it("rejects switching an existing account to a non-Duke email", async () => {
    await expect(db.query("update auth.users set email = 'alex@gmail.com' where id = $1", [ids.alex])).rejects.toThrow();
  });

  it("accepts Duke emails, case-insensitively", async () => {
    await db.query("insert into auth.users (id, email) values (gen_random_uuid(), 'Blue.Devil@Duke.EDU')");
  });

  it("allows addresses on the test allowlist, which app users can't read or change", async () => {
    await expect(
      db.query("insert into auth.users (id, email) values (gen_random_uuid(), 'tester@gmail.com')"),
    ).rejects.toThrow(/only for @duke.edu/);
    await db.query("insert into public.test_emails (email) values ('tester@gmail.com')");
    await db.query("insert into auth.users (id, email) values (gen_random_uuid(), 'Tester@Gmail.com')");
    await expect(as("alex", "select * from public.test_emails")).rejects.toThrow();
    await expect(as("alex", "insert into public.test_emails (email) values ('me@gmail.com')")).rejects.toThrow();
    await db.query("delete from public.test_emails");
  });
});

describe("privacy and rides", () => {
  let alexTrip: string, samTrip: string, joTrip: string, rideId: string;

  it("signed-out visitors can't read any table, only the public counter", async () => {
    await expect(as("anon", "select * from public.profiles")).rejects.toThrow(/permission denied/);
    await expect(as("anon", "select * from public.contact_methods")).rejects.toThrow(/permission denied/);
    const [row] = await as<{ n: number }>("anon", "select public.public_user_count() as n");
    expect(Number(row.n)).toBeGreaterThanOrEqual(3);
  });

  it("signed-out visitors can list open rides without names or ids of members", async () => {
    const rows = await as<Record<string, unknown>>(
      "anon",
      "select * from public.public_rides('rdu', now() - interval '1 day', now() + interval '3 days')",
    );
    for (const r of rows) {
      expect(Object.keys(r).sort()).toEqual(
        ["capacity", "group_earliest", "group_latest", "id", "leave_at", "member_count"],
      );
    }
  });

  it("trips are private to their owner", async () => {
    alexTrip = (await as<{ id: string }>("alex", tripSql))[0].id;
    samTrip = (await as<{ id: string }>("sam", tripSql))[0].id;
    joTrip = (await as<{ id: string }>("jo", tripSql))[0].id;
    expect(await as("sam", "select * from public.trips where id = $1", [alexTrip])).toHaveLength(0);
    expect(await as("alex", "select * from public.trips where id = $1", [alexTrip])).toHaveLength(1);
  });

  it("strangers see no contact info, only names", async () => {
    expect(await as("sam", "select * from public.contact_methods where user_id = $1", [ids.alex])).toHaveLength(0);
    expect(await as("sam", "select first_name from public.profiles where id = $1", [ids.alex])).toEqual([{ first_name: "alex" }]);
  });

  it("creating a ride makes the creator a member", async () => {
    rideId = (await as<{ id: string }>("alex", "select public.create_ride($1) as id", [alexTrip]))[0].id;
    const members = await as("sam", "select user_id from public.ride_members where ride_id = $1", [rideId]);
    expect(members).toEqual([{ user_id: ids.alex }]);
  });

  it("users can't insert into rides or ride_members directly", async () => {
    await expect(
      as("sam", "insert into public.ride_members (ride_id, user_id, earliest_leave, latest_leave, departure_at) values ($1, auth.uid(), now(), now(), now())", [rideId]),
    ).rejects.toThrow(/row-level security/);
  });

  it("joining reveals only SHARED contact info, both ways", async () => {
    await as("sam", "select public.join_ride($1, $2)", [rideId, samTrip]);
    const samSees = await as<{ kind: string }>("sam", "select kind, value from public.contact_methods where user_id = $1", [ids.alex]);
    expect(samSees).toEqual([{ kind: "phone", value: "555-alex" }]); // instagram not shared
    const alexSees = await as("alex", "select kind from public.contact_methods where user_id = $1", [ids.sam]);
    expect(alexSees).toEqual([{ kind: "phone" }]);
    // Jo is not in the ride.
    expect(await as("jo", "select * from public.contact_methods where user_id = $1", [ids.alex])).toHaveLength(0);
  });

  it("a trip can only be in one ride unless you choose to switch", async () => {
    const other = (await as<{ id: string }>("jo", "select public.create_ride($1) as id", [joTrip]))[0].id;
    await expect(as("sam", "select public.join_ride($1, $2)", [other, samTrip])).rejects.toThrow(/ALREADY_IN_RIDE/);
    await as("sam", "select public.join_ride($1, $2, true)", [other, samTrip]);
    // Sam switched: no longer sees Alex's contact info, now sees Jo's.
    expect(await as("sam", "select * from public.contact_methods where user_id = $1", [ids.alex])).toHaveLength(0);
    expect(await as("sam", "select * from public.contact_methods where user_id = $1", [ids.jo])).toHaveLength(1);
    await as("sam", "select public.join_ride($1, $2, true)", [rideId, samTrip]); // back to Alex's ride
  });

  it("only the creator can edit; capacity can't drop below member count", async () => {
    await expect(as("sam", "select public.update_ride($1, p_capacity => 6::smallint)", [rideId])).rejects.toThrow(/creator/);
    await as("alex", "select public.update_ride($1, p_capacity => 6::smallint)", [rideId]);
    await expect(as("alex", "select public.update_ride($1, p_capacity => 4::smallint)", [rideId])).resolves.toBeDefined();
  });

  it("public ride list shows the ride with its member count", async () => {
    const rows = await as<{ id: string; member_count: number }>(
      "anon",
      "select id, member_count from public.public_rides('rdu', now() - interval '1 day', now() + interval '3 days')",
    );
    expect(rows.find((r) => r.id === rideId)?.member_count).toBe(2);
  });

  it("upcoming list: first names only, filtered, past rides gone", async () => {
    const rows = await as<Record<string, unknown>>("anon", "select * from public.public_upcoming_rides()");
    const mine = rows.find((r) => r.id === rideId);
    expect(mine).toBeDefined();
    expect(Object.keys(mine!).sort()).toEqual(
      ["capacity", "destination", "direction", "first_names", "id", "leave_at", "member_count", "verified"],
    );
    expect(mine!.first_names).toEqual(["alex", "sam"]);
    expect(mine!.verified).toEqual([true, true]);
    expect(await as("anon", "select * from public.public_upcoming_rides('amtrak') where id = $1", [rideId])).toHaveLength(0);
    // Move the ride into the past: it disappears.
    const before = (await db.query<{ leave_at: string }>("select leave_at from public.rides where id = $1", [rideId])).rows[0].leave_at;
    await db.exec(`update public.rides set leave_at = now() - interval '1 minute' where id = '${rideId}'`);
    expect(await as("anon", "select * from public.public_upcoming_rides() where id = $1", [rideId])).toHaveLength(0);
    await db.query("update public.rides set leave_at = $1 where id = $2", [before, rideId]);
  });

  it("interest is visible to the interested user and the creator only", async () => {
    await as("jo", "select public.express_interest($1, $2)", [rideId, joTrip]);
    expect(await as("alex", "select user_id from public.ride_interest where ride_id = $1", [rideId])).toHaveLength(1);
    expect(await as("sam", "select user_id from public.ride_interest where ride_id = $1", [rideId])).toHaveLength(0);
  });

  it("closed rides are hidden from non-members", async () => {
    await as("alex", "select public.update_ride($1, p_status => 'closed')", [rideId]);
    expect(await as("jo", "select * from public.rides where id = $1", [rideId])).toHaveLength(0);
    expect(await as("sam", "select * from public.rides where id = $1", [rideId])).toHaveLength(1);
    await expect(as("jo", "select public.join_ride($1, $2, true)", [rideId, joTrip])).rejects.toThrow(/closed/);
    await as("alex", "select public.update_ride($1, p_status => 'open')", [rideId]);
  });

  it("enforces capacity", async () => {
    // Fill a 4-seat ride: alex + sam + jo, then 2 more Duke users.
    await as("jo", "select public.join_ride($1, $2, true)", [rideId, joTrip]);
    for (const n of ["d", "e"]) {
      const id = `00000000-0000-0000-0000-0000000000${n}${n}`;
      await db.query("insert into auth.users (id, email) values ($1, $2)", [id, `${n}@duke.edu`]);
      (ids as Record<string, string>)[n] = id;
      await as(n as Who, "insert into public.profiles (id, first_name) values (auth.uid(), $1)", [n]);
    }
    const dTrip = (await as<{ id: string }>("d" as Who, tripSql))[0].id;
    const eTrip = (await as<{ id: string }>("e" as Who, tripSql))[0].id;
    await as("d" as Who, "select public.join_ride($1, $2)", [rideId, dTrip]);
    await expect(as("e" as Who, "select public.join_ride($1, $2)", [rideId, eTrip])).rejects.toThrow(/full/);
  });

  it("when the creator leaves, the next member takes over; an empty ride is cancelled, not deleted", async () => {
    await as("alex", "select public.leave_ride($1)", [rideId]);
    const [ride] = await as<{ creator_id: string }>("sam", "select creator_id from public.rides where id = $1", [rideId]);
    expect(ride.creator_id).toBe(ids.sam);
    // Alex lost access to contact info.
    expect(await as("alex", "select * from public.contact_methods where user_id = $1", [ids.sam])).toHaveLength(0);

    for (const who of ["sam", "jo", "d"] as Who[]) await as(who, "select public.leave_ride($1)", [rideId]);
    expect((await db.query("select status, peak_members from public.rides where id = $1", [rideId])).rows).toEqual([{ status: "cancelled", peak_members: 4 }]);
    // Hidden from the public lists and from other users, and nobody can join or reopen it.
    expect(await as("anon", "select * from public.public_upcoming_rides() where id = $1", [rideId])).toHaveLength(0);
    expect(await as("alex", "select * from public.rides where id = $1", [rideId])).toHaveLength(0);
    await expect(as("sam", "select public.join_ride($1, $2)", [rideId, samTrip])).rejects.toThrow(/closed/);
    await expect(as("d" as Who, "select public.update_ride($1, p_status => 'open')", [rideId])).rejects.toThrow(/cancelled/);
  });

  it("return trips (back to Duke) only match return rides", async () => {
    const returnTripSql = `
      insert into public.trips (user_id, destination, direction, departure_at, buffer_min, earliest_leave, latest_leave)
      values (auth.uid(), 'rdu', 'from',
              date_trunc('day', now() at time zone 'America/New_York') at time zone 'America/New_York' + interval '1 day 15 hours',
              30,
              date_trunc('day', now() at time zone 'America/New_York') at time zone 'America/New_York' + interval '1 day 15 hours 30 minutes',
              date_trunc('day', now() at time zone 'America/New_York') at time zone 'America/New_York' + interval '1 day 16 hours 30 minutes')
      returning id`;
    const samReturn = (await as<{ id: string }>("sam", returnTripSql))[0].id;
    const ret = (await as<{ id: string }>("sam", "select public.create_ride($1) as id", [samReturn]))[0].id;
    // Defaults to the earliest (ready) time for return rides.
    const [ride] = await as<{ direction: string; leave_at: Date; earliest_leave: Date }>(
      "sam",
      "select r.direction, r.leave_at, t.earliest_leave from public.rides r, public.trips t where r.id = $1 and t.id = $2",
      [ret, samReturn],
    );
    expect(ride.direction).toBe("from");
    expect(new Date(ride.leave_at).getTime()).toBe(new Date(ride.earliest_leave).getTime());
    // An outbound trip can't join a return ride.
    const dTrip2 = (await as<{ id: string }>("d" as Who, tripSql))[0].id;
    await expect(as("d" as Who, "select public.join_ride($1, $2)", [ret, dTrip2])).rejects.toThrow(/somewhere else/);
    // Public list filters by direction.
    const outbound = await as<{ id: string }>("anon", "select id from public.public_rides('rdu', now(), now() + interval '3 days')");
    const inbound = await as<{ id: string }>("anon", "select id from public.public_rides('rdu', now(), now() + interval '3 days', 'from')");
    expect(outbound.map((r) => r.id)).not.toContain(ret);
    expect(inbound.map((r) => r.id)).toContain(ret);
  });

  it("rate-limits trip creation", async () => {
    // Alex already has 1 trip in the last hour; 9 more are allowed, the 11th is rejected.
    for (let i = 0; i < 9; i++) await as("alex", tripSql);
    await expect(as("alex", tripSql)).rejects.toThrow(/too quickly/);
  });

  it("deleting an account removes all of the user's data", async () => {
    await db.query("delete from auth.users where id = $1", [ids.jo]);
    const [{ n }] = (await db.query<{ n: number }>(
      `select (select count(*) from public.profiles where id = $1)
            + (select count(*) from public.contact_methods where user_id = $1)
            + (select count(*) from public.trips where user_id = $1)
            + (select count(*) from public.ride_members where user_id = $1) as n`,
      [ids.jo],
    )).rows;
    expect(Number(n)).toBe(0);
  });
});

describe("guest accounts", () => {
  const newGuest = async (name: string) => {
    const id = (await db.query<{ id: string }>("select gen_random_uuid() as id")).rows[0].id;
    await db.query("insert into auth.users (id, email, email_confirmed_at, is_anonymous) values ($1, null, null, true)", [id]);
    guests[name] = id;
    return id;
  };
  const tripSql2 = tripSql.replace("'1 day 10 hours'", "'2 days 10 hours'").replace("'1 day 6 hours 5 minutes'", "'2 days 6 hours 5 minutes'").replace("'1 day 8 hours 5 minutes'", "'2 days 8 hours 5 minutes'");
  let rideId: string;

  it("a guest (no email) can sign up, set up a profile, post a ride, and edit it", async () => {
    const id = await newGuest("g1");
    await as("guest:g1", "insert into public.profiles (id, first_name) values (auth.uid(), 'Gus')");
    await as("guest:g1", "insert into public.contact_methods (user_id, kind, value, shared) values (auth.uid(), 'phone', '555-gus', true)");
    const trip = (await as<{ id: string }>("guest:g1", tripSql2))[0].id;
    rideId = (await as<{ id: string }>("guest:g1", "select public.create_ride($1) as id", [trip]))[0].id;
    await as("guest:g1", "select public.update_ride($1, p_capacity => 6::smallint)", [rideId]);
    const [p] = await as<{ verified: boolean }>("guest:g1", "select verified from public.profiles where id = $1", [id]);
    expect(p.verified).toBe(false);
  });

  it("a guest can't mark themselves verified or touch other people's data", async () => {
    await as("guest:g1", "update public.profiles set verified = true, contacts_verified_only = true where id = auth.uid()");
    const [p] = await as<{ verified: boolean; contacts_verified_only: boolean }>(
      "guest:g1", "select verified, contacts_verified_only from public.profiles where id = auth.uid()",
    );
    expect(p).toEqual({ verified: false, contacts_verified_only: false });
    await as("guest:g1", "update public.profiles set first_name = 'hacked' where id = $1", [ids.sam]);
    expect((await as<{ first_name: string }>("sam", "select first_name from public.profiles where id = auth.uid()"))[0].first_name).toBe("sam");
    expect(await as("guest:g1", "select * from public.trips where user_id = $1", [ids.sam])).toHaveLength(0);
    await expect(as("guest:g1", "insert into public.profiles (id, first_name) values ($1, 'x')", [(ids as Record<string, string>).d])).rejects.toThrow(/row-level security/);
  });

  it("a guest can only give a Duke email when verifying", async () => {
    await expect(db.query("update auth.users set email_change = 'gus@gmail.com' where id = $1", [guests.g1])).rejects.toThrow(/only for @duke.edu/);
    await db.query("update auth.users set email_change = 'gus@duke.edu' where id = $1", [guests.g1]);
  });

  it("verifying upgrades the same account: badge on, Duke email shared, rides kept", async () => {
    await db.query(
      "update auth.users set email = email_change, email_change = '', email_confirmed_at = now(), is_anonymous = false where id = $1",
      [guests.g1],
    );
    const [p] = (await db.query<{ verified: boolean }>("select verified from public.profiles where id = $1", [guests.g1])).rows;
    expect(p.verified).toBe(true);
    const contacts = (await db.query<{ kind: string; value: string }>(
      "select kind, value from public.contact_methods where user_id = $1 order by kind", [guests.g1],
    )).rows;
    expect(contacts).toEqual([{ kind: "duke_email", value: "gus@duke.edu" }, { kind: "phone", value: "555-gus" }]);
    expect((await db.query("select 1 from public.ride_members where ride_id = $1 and user_id = $2", [rideId, guests.g1])).rows).toHaveLength(1);
  });

  it("'verified students only' hides contact info from guests in the same ride", async () => {
    // g1 is verified now; g2 is a guest who joins g1's ride.
    await as("sam", "update public.profiles set contacts_verified_only = false where id = auth.uid()");
    await newGuest("g2");
    await as("guest:g2", "insert into public.profiles (id, first_name) values (auth.uid(), 'Gwen')");
    const trip = (await as<{ id: string }>("guest:g2", tripSql2))[0].id;
    await as("guest:g2", "select public.join_ride($1, $2)", [rideId, trip]);
    expect(await as("guest:g2", "select kind from public.contact_methods where user_id = $1", [guests.g1])).toHaveLength(2);

    // g1 (verified) turns the toggle on: the guest loses access, a verified member keeps it.
    await db.query("update public.profiles set contacts_verified_only = true where id = $1", [guests.g1]);
    expect(await as("guest:g2", "select kind from public.contact_methods where user_id = $1", [guests.g1])).toHaveLength(0);
    const samTrip = (await as<{ id: string }>("sam", tripSql2))[0].id;
    await as("sam", "select public.join_ride($1, $2)", [rideId, samTrip]);
    expect(await as("sam", "select kind from public.contact_methods where user_id = $1", [guests.g1])).toHaveLength(2);
    // Strangers still see nothing.
    expect(await as("alex", "select kind from public.contact_methods where user_id = $1", [guests.g1])).toHaveLength(0);
  });

  it("rate-limits guests more tightly than verified users", async () => {
    await newGuest("g3");
    await as("guest:g3", "insert into public.profiles (id, first_name) values (auth.uid(), 'Gil')");
    for (let i = 0; i < 3; i++) {
      await as("guest:g3", "insert into public.reports (reporter_id, ride_id, reason) values (auth.uid(), $1, 'test')", [rideId]);
    }
    await expect(
      as("guest:g3", "insert into public.reports (reporter_id, ride_id, reason) values (auth.uid(), $1, 'test')", [rideId]),
    ).rejects.toThrow(/Verify your Duke email/);
    // A verified user gets more.
    for (let i = 0; i < 4; i++) {
      await as("alex", "insert into public.reports (reporter_id, ride_id, reason) values (auth.uid(), $1, 'test')", [rideId]);
    }
  });

  it("guests can't read the rate-limit log", async () => {
    await expect(as("guest:g3", "select * from public.rate_events")).rejects.toThrow(/permission denied/);
  });
});

describe("guest sign-up survives re-running older migrations", () => {
  const dir = path.resolve(import.meta.dirname, "../migrations");
  const run = async (f: string) => db.exec(readFileSync(path.join(dir, f), "utf8"));

  it("allows anonymous users with null or empty email, even after test_emails.sql is re-run", async () => {
    await run("20261212010000_test_emails.sql"); // used to put the strict check back
    await run("20261213020000_enforce_duke_email_guests.sql");
    await db.query("insert into auth.users (id, email, email_confirmed_at, is_anonymous) values (gen_random_uuid(), null, null, true)");
    await db.query("insert into auth.users (id, email, email_confirmed_at, is_anonymous) values (gen_random_uuid(), '', null, true)");
  });

  it("still requires @duke.edu for any email that is set, including a guest's email change", async () => {
    await run("20261213020000_enforce_duke_email_guests.sql"); // the fix restores it, and re-running is fine
    await expect(db.query("insert into auth.users (id, email) values (gen_random_uuid(), 'x@gmail.com')")).rejects.toThrow(/only for @duke.edu/);
    const id = (await db.query<{ id: string }>(
      "insert into auth.users (id, email, email_confirmed_at, is_anonymous) values (gen_random_uuid(), null, null, true) returning id",
    )).rows[0].id;
    await expect(db.query("update auth.users set email_change = 'x@gmail.com' where id = $1", [id])).rejects.toThrow(/only for @duke.edu/);
    await expect(db.query("update auth.users set email = 'x@gmail.com' where id = $1", [id])).rejects.toThrow(/only for @duke.edu/);
    await db.query("update auth.users set email_change = 'guest@duke.edu' where id = $1", [id]);
    await db.query("update auth.users set email = email_change, email_change = '', is_anonymous = false where id = $1", [id]);
  });

  it("leaves exactly one email-check trigger on auth.users", async () => {
    const rows = (await db.query<{ fn: string }>(
      `select tgfoid::regprocedure::text as fn from pg_trigger
       where tgrelid = 'auth.users'::regclass and not tgisinternal and tgname <> 'sync_verified_from_auth'`,
    )).rows;
    expect(rows.map((r) => r.fn)).toEqual(["enforce_duke_email()"]);
  });
});

describe("rides survive account deletion", () => {
  // Fresh guests with a trip three days out, so the earlier tests don't interfere.
  const tripSql3 = tripSql.replace("'1 day 10 hours'", "'3 days 10 hours'").replace("'1 day 6 hours 5 minutes'", "'3 days 6 hours 5 minutes'").replace("'1 day 8 hours 5 minutes'", "'3 days 8 hours 5 minutes'");
  let n = 0;
  const person = async (prefix = "del") => {
    const name = `${prefix}${n++}`;
    const id = (await db.query<{ id: string }>(
      "insert into auth.users (id, email, email_confirmed_at, is_anonymous) values (gen_random_uuid(), null, null, true) returning id",
    )).rows[0].id;
    guests[name] = id;
    await as(`guest:${name}`, "insert into public.profiles (id, first_name) values (auth.uid(), $1)", [name]);
    const trip = (await as<{ id: string }>(`guest:${name}`, tripSql3))[0].id;
    return { name, id, trip };
  };
  type P = Awaited<ReturnType<typeof person>>;
  const ride = async (creator: P, ...others: P[]) => {
    const rid = (await as<{ id: string }>(`guest:${creator.name}`, "select public.create_ride($1) as id", [creator.trip]))[0].id;
    for (const o of others) await as(`guest:${o.name}`, "select public.join_ride($1, $2)", [rid, o.trip]);
    return rid;
  };
  const state = async (rid: string) => {
    const r = (await db.query<{ creator_id: string | null; status: string }>("select creator_id, status from public.rides where id = $1", [rid])).rows[0];
    const members = (await db.query<{ user_id: string }>("select user_id from public.ride_members where ride_id = $1 order by joined_at", [rid])).rows.map((m) => m.user_id);
    return r ? { creator: r.creator_id, members, ...(r.status !== "open" && { status: r.status }) } : null;
  };
  const deleteUsers = (...ps: P[]) => db.query("delete from auth.users where id = any($1::uuid[])", [ps.map((p) => p.id)]);

  it("deleting the creator hands the ride to the next member who joined", async () => {
    const [a, b, c] = [await person(), await person(), await person()];
    const rid = await ride(a, b, c);
    await deleteUsers(a);
    expect(await state(rid)).toEqual({ creator: b.id, members: [b.id, c.id] });
  });

  it("deleting a creator who is alone in the ride cancels it", async () => {
    const a = await person();
    const rid = await ride(a);
    await deleteUsers(a);
    expect(await state(rid)).toEqual({ creator: null, members: [], status: "cancelled" });
  });

  it("deleting a member who isn't the creator keeps the ride and its creator", async () => {
    const [a, b] = [await person(), await person()];
    const rid = await ride(a, b);
    await deleteUsers(b);
    expect(await state(rid)).toEqual({ creator: a.id, members: [a.id] });
  });

  it("deleting several members at once (creator and next in line) leaves the ride to whoever remains", async () => {
    const [a, b, c] = [await person(), await person(), await person()];
    const rid = await ride(a, b, c);
    await deleteUsers(a, b);
    expect(await state(rid)).toEqual({ creator: c.id, members: [c.id] });
  });

  it("deleting everyone in a ride at once cancels it", async () => {
    const [a, b] = [await person(), await person()];
    const rid = await ride(a, b);
    await deleteUsers(b, a);
    expect(await state(rid)).toEqual({ creator: null, members: [], status: "cancelled" });
  });

  it("a ride whose creator isn't a member still goes to a remaining member", async () => {
    const [a, b] = [await person(), await person()];
    const rid = await ride(a, b);
    // Simulate an old row where the creator's membership is gone but the creator wasn't moved.
    await db.exec("alter table public.ride_members disable trigger after_member_removed");
    await db.query("delete from public.ride_members where ride_id = $1 and user_id = $2", [rid, a.id]);
    await db.exec("alter table public.ride_members enable trigger after_member_removed");
    await deleteUsers(a);
    expect(await state(rid)).toEqual({ creator: b.id, members: [b.id] });
  });

  it("deleting a user leaves other people's rides alone", async () => {
    const [a, b, x] = [await person(), await person(), await person()];
    const rid = await ride(a, b);
    await deleteUsers(x);
    expect(await state(rid)).toEqual({ creator: a.id, members: [a.id, b.id] });
  });

  // ── History and /stats ──
  type Stats = { matched: number; groups: { destination: string; people: number; rides: number }[] };
  const stats = async () => {
    const { matched, groups } = (await db.query<{ s: Stats }>("select public.ride_stats() as s")).rows[0].s;
    return { matched, rides: groups.reduce((t, g) => t + g.rides, 0), seats: groups.reduce((t, g) => t + g.rides * g.people, 0) };
  };
  const migration = () =>
    readFileSync(path.resolve(import.meta.dirname, "../migrations/20261216000000_keep_ride_history.sql"), "utf8");

  it("a past ride stays in the database and in the stats, and is only hidden", async () => {
    const [a, b] = [await person(), await person()];
    const before = await stats();
    const rid = await ride(a, b);
    await db.query("update public.rides set leave_at = now() - interval '2 days' where id = $1", [rid]);
    expect(await as("anon", "select * from public.public_upcoming_rides() where id = $1", [rid])).toHaveLength(0);
    expect(await state(rid)).toEqual({ creator: a.id, members: [a.id, b.id] });
    expect(await stats()).toEqual({ matched: before.matched + 2, rides: before.rides + 1, seats: before.seats + 2 });
  });

  it("stats don't drop when people leave, delete their trip, or delete their account", async () => {
    const [a, b, c] = [await person(), await person(), await person()];
    const rid = await ride(a, b, c);
    const full = await stats();
    await as(`guest:${c.name}`, "select public.leave_ride($1)", [rid]);
    expect(await stats()).toEqual(full);
    await as(`guest:${b.name}`, "delete from public.trips where id = $1", [b.trip]);
    expect(await stats()).toEqual(full);
    await deleteUsers(a, b, c);
    expect(await state(rid)).toEqual({ creator: null, members: [], status: "cancelled" });
    expect(await stats()).toEqual(full);
    // The deleted accounts' ids are gone from the history.
    expect((await db.query("select 1 from public.ride_history where rider_id = any($1::uuid[])", [[a.id, b.id, c.id]])).rows).toHaveLength(0);
  });

  it("deleting the only trip in a ride cancels it instead of deleting it", async () => {
    const a = await person();
    const rid = await ride(a);
    await as(`guest:${a.name}`, "delete from public.trips where id = $1", [a.trip]);
    expect(await state(rid)).toEqual({ creator: a.id, members: [], status: "cancelled" });
  });

  it("re-running the migration changes nothing, and it fills in history for older rides", async () => {
    const [a, b] = [await person(), await person()];
    const rid = await ride(a, b);
    const before = await stats();
    await db.exec(migration());
    expect(await stats()).toEqual(before);
    await db.query("delete from public.ride_history where ride_id = $1", [rid]);
    await db.query("update public.rides set peak_members = 0 where id = $1", [rid]);
    expect((await stats()).rides).toBe(before.rides - 1);
    await db.exec(migration());
    expect(await stats()).toEqual(before);
  });

  it("app users can't read the history or call the stats function", async () => {
    for (const who of ["alex", "anon"] as const) {
      await expect(as(who, "select * from public.ride_history")).rejects.toThrow(/permission denied/);
      await expect(as(who, "select public.ride_stats()")).rejects.toThrow(/permission denied/);
    }
  });

  it("e2e rides don't count, and the e2e clean-up SQL removes only that pass's rows", async () => {
    const before = await stats();
    const [a, b, real] = [await person("QATEST-"), await person("QATEST-"), await person()];
    const rid = await ride(a, b);
    const realRide = await ride(real);
    expect(await stats()).toEqual(before);

    // Pointed at a real ride and a real account: deletes neither.
    await db.exec(cleanupSql(realRide, [real.id]));
    expect(await state(realRide)).toEqual({ creator: real.id, members: [real.id] });
    // A real person joined the test ride: the ride is kept.
    const real2 = await person();
    await as(`guest:${real2.name}`, "select public.join_ride($1, $2)", [rid, real2.trip]);
    await db.exec(cleanupSql(rid, [a.id]));
    expect(await state(rid)).toEqual({ creator: b.id, members: [b.id, real2.id] });

    const t = await person("QATEST-");
    const testRide = await ride(t);
    await as(`guest:${t.name}`, "select public.leave_ride($1)", [testRide]);
    const count = async () => (await db.query<{ n: number }>("select count(*)::int as n from public.rides")).rows[0].n;
    const rides = await count();
    await db.exec(cleanupSql(testRide, [t.id]));
    expect(await state(testRide)).toBeNull();
    expect(await count()).toBe(rides - 1);
    expect((await db.query("select 1 from auth.users where id = $1", [t.id])).rows).toHaveLength(0);
    expect(() => cleanupSql("x' or true --", [t.id])).toThrow(/refusing/);
  });
});
