// Runs the real migration against an in-memory Postgres (PGlite) with a tiny
// stand-in for Supabase's `auth` schema, then checks the privacy rules and
// ride functions as different signed-in users.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

const SUPABASE_SHIM = `
  create role anon nologin;
  create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key, email text);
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

async function as<T = Record<string, unknown>>(who: Who | "anon", sql: string, params: unknown[] = []) {
  await db.exec("reset role");
  if (who === "anon") {
    await db.exec(`set role anon; select set_config('request.jwt.claim.sub', '', false); select set_config('request.jwt.claims', '', false);`);
  } else {
    const claims = JSON.stringify({ sub: ids[who], email: `${who}@duke.edu` });
    await db.query(`select set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claims', $2, false)`, [ids[who], claims]);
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
      ["capacity", "destination", "direction", "first_names", "id", "leave_at", "member_count"],
    );
    expect(mine!.first_names).toEqual(["alex", "sam"]);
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

  it("when the creator leaves, the next member takes over; empty rides are deleted", async () => {
    await as("alex", "select public.leave_ride($1)", [rideId]);
    const [ride] = await as<{ creator_id: string }>("sam", "select creator_id from public.rides where id = $1", [rideId]);
    expect(ride.creator_id).toBe(ids.sam);
    // Alex lost access to contact info.
    expect(await as("alex", "select * from public.contact_methods where user_id = $1", [ids.sam])).toHaveLength(0);

    for (const who of ["sam", "jo", "d"] as Who[]) await as(who, "select public.leave_ride($1)", [rideId]);
    const [{ n }] = await db.query<{ n: number }>("select count(*)::int as n from public.rides where id = $1", [rideId]).then((r) => r.rows);
    expect(n).toBe(0);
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

describe("cross-device sign-in requests", () => {
  const SECRET = "s".repeat(43);
  type Claim = { status: string; access_token: string | null; refresh_token: string | null };
  const create = async (email: string, secret = SECRET) =>
    (await as<{ id: string }>("anon", "select public.create_login_request($1, $2) as id", [email, secret]))[0].id;
  const claim = async (id: string, secret = SECRET) =>
    (await as<Claim>("anon", "select * from public.claim_login_request($1, $2)", [id, secret]))[0];
  const approve = async (who: Who, id: string) =>
    (await as<{ ok: boolean }>(who, "select public.approve_login_request($1, 'acc-' || $2, 'ref-' || $2) as ok", [id, who]))[0].ok;

  it("only creates requests for Duke emails, with a real secret", async () => {
    await expect(create("someone@gmail.com")).rejects.toThrow(/only for @duke.edu/);
    await expect(create("alex@duke.edu", "short")).rejects.toThrow(/Invalid sign-in request/);
    expect(await create("Alex@Duke.edu")).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("nobody can read the requests table directly", async () => {
    await expect(as("anon", "select * from public.login_requests")).rejects.toThrow();
    await expect(as("alex", "select * from public.login_requests")).rejects.toThrow();
    await expect(as("anon", "select public.approve_login_request(gen_random_uuid(), 'a', 'r')")).rejects.toThrow();
  });

  it("waits while pending; the wrong secret gets nothing", async () => {
    const id = await create("sam@duke.edu");
    expect((await claim(id)).status).toBe("pending");
    expect(await claim(id, "x".repeat(43))).toEqual({ status: "invalid", access_token: null, refresh_token: null });
  });

  it("only the email's owner can approve, and only their own request", async () => {
    const id = await create("sam@duke.edu");
    expect(await approve("alex", id)).toBe(false); // alex can't approve sam's request
    expect((await claim(id)).status).toBe("pending");
    expect(await approve("sam", id)).toBe(true);
    expect(await approve("sam", id)).toBe(false); // single approval
  });

  it("the secret holder claims the session exactly once", async () => {
    const id = await create("jo@duke.edu");
    await approve("jo", id);
    expect(await claim(id, "x".repeat(43))).toMatchObject({ status: "invalid", access_token: null });
    expect(await claim(id)).toEqual({ status: "approved", access_token: "acc-jo", refresh_token: "ref-jo" });
    expect(await claim(id)).toEqual({ status: "claimed", access_token: null, refresh_token: null });
    const [row] = (await db.query<{ access_token: string | null }>("select access_token from public.login_requests where id = $1", [id])).rows;
    expect(row.access_token).toBeNull(); // tokens wiped after the claim
  });

  it("expired requests can't be approved or claimed", async () => {
    const id = await create("alex@duke.edu");
    await db.query("update public.login_requests set expires_at = now() - interval '1 second' where id = $1", [id]);
    expect(await approve("alex", id)).toBe(false);
    expect((await claim(id)).status).toBe("expired");

    const late = await create("alex@duke.edu");
    await approve("alex", late);
    await db.query("update public.login_requests set approved_at = now() - interval '6 minutes' where id = $1", [late]);
    expect(await claim(late)).toEqual({ status: "expired", access_token: null, refresh_token: null });
    const [row] = (await db.query<{ refresh_token: string | null }>("select refresh_token from public.login_requests where id = $1", [late])).rows;
    expect(row.refresh_token).toBeNull();
  });

  it("rate-limits requests per email", async () => {
    await db.query("delete from public.login_requests where email = 'jo@duke.edu'");
    for (let i = 0; i < 5; i++) await create("jo@duke.edu");
    await expect(create("jo@duke.edu")).rejects.toThrow(/Too many sign-in attempts/);
  });
});
