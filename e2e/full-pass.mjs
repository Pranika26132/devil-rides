// End-to-end pass against a running app and its real Supabase project.
//   npm run e2e                     (BASE defaults to http://localhost:3000)
//   BASE=http://localhost:3101 npm run e2e
// Makes guest users named QATEST-*, one ride, and cancels the ride and deletes the
// trips at the end. It only ever touches what it created: each cleanup step first checks
// the browser is still signed in as the guest account the pass made, and acts on
// the ride id and trip ids it recorded, nothing else. The cancelled ride and the
// guest accounts stay in the database (hidden, and left out of /stats); the pass
// prints SQL that removes exactly those ids.
//
// D posts (desktop); E joins from the list (phone); F joins from the homepage
// (phone, via the ride page); leave/rejoin, change time, tiers, verify banner,
// reopen browser, cleanup.
import fs from "node:fs";
import { assertOwnQaAccount, BASE, cleanupSql, DIR, enterTrip, launch, log, maybeSetup, myTripIds, report, sessionUserId, text, userContext } from "./lib.mjs";

fs.mkdirSync(`${DIR}shots`, { recursive: true });
// A date ~3 weeks out so the test ride never collides with real ones for long.
const DATE = process.env.QA_DATE ?? new Date(Date.now() + 21 * 86400_000).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const results = [];
const ok = (cond, msg) => { results.push([!!cond, msg]); console.log(cond ? "  PASS" : "  FAIL", msg); };
const flat = (s) => s.replace(/\n+/g, " | ");
const settle = (p) => p.waitForLoadState("networkidle").catch(() => {});

const browser = await launch();
const S = await userContext(browser, "QATEST-signedout-phone", { phone: true, fresh: true });
const D = await userContext(browser, "QATEST-D", { fresh: true });
const E = await userContext(browser, "QATEST-E", { phone: true, fresh: true });
const F = await userContext(browser, "QATEST-F", { phone: true, fresh: true });
const s = S.page, d = D.page, e = E.page, f = F.page;
let rideId;
// What this pass created, by user: their guest account id and trip ids. Cleanup touches only these.
const made = { "QATEST-D": { ctx: D.ctx, page: d, trips: new Set() }, "QATEST-E": { ctx: E.ctx, page: e, trips: new Set() }, "QATEST-F": { ctx: F.ctx, page: f, trips: new Set() } };
const recordMine = async (name) => {
  const m = made[name];
  m.id ??= await sessionUserId(m.ctx);
  for (const t of await myTripIds(m.page)) m.trips.add(t);
};

try {
  // ── 1. Signed out (phone + desktop) ──
  for (const [p, label] of [[s, "phone"], [d, "desktop"]]) {
    await p.goto(BASE); await settle(p); await p.shot("home");
    ok(/Leaving Duke/.test(await text(p)), `home renders (${label})`);
    await p.goto(`${BASE}/rides/all`); await settle(p); await p.shot("all");
    ok(/All upcoming rides/.test(await text(p)), `/rides/all renders (${label})`);
    const overflow = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    ok(!overflow, `no horizontal scroll on /rides/all (${label})`);
  }

  // ── 2. D: trip → list → Post → setup → lands in the posted ride (one tap) ──
  await enterTrip(d, { date: DATE, time: "10:00" });
  ok(/\/rides\?/.test(d.url()), "D: trip form leads to ranked list");
  await d.getByRole("button", { name: "Post my ride" }).click();
  await d.waitForURL(/\/profile\?setup=1/, { timeout: 30000 });
  await maybeSetup(d, "QATEST-D", "9195550104");
  await d.waitForURL(/\/rides\/[0-9a-f-]{36}\?posted=1/, { timeout: 30000 }).catch(() => {});
  ok(/posted=1/.test(d.url()), "D: setup finishes the post (no second tap)");
  rideId = d.url().match(/rides\/([0-9a-f-]{36})/)?.[1];
  await d.shot("posted");
  await recordMine("QATEST-D");

  // Setup only once
  await d.goto(`${BASE}/my`); await settle(d);
  ok(d.url().endsWith("/my") && /Your trips/.test(await text(d)), "D: My Rides opens without setup again");
  await d.goto(`${BASE}/profile`); await settle(d);
  ok(/Your profile/.test(await text(d)) && !/Almost done/.test(await text(d)), "D: Profile shows the finished profile");
  await d.shot("profile");

  // ── 3. E (phone): browse, contacts hidden, join ──
  await enterTrip(e, { date: DATE, time: "10:30", early: "07:00", late: "08:00" });
  const listText = await text(e);
  log("E list:", flat(listText).slice(0, 400));
  ok(listText.includes("QATEST-D") || /going/.test(listText), "E sees D's ride in the list");
  ok(!/9195550104/.test(listText), "E: no contact info in the list");
  await e.goto(`${BASE}/rides/${rideId}`); await settle(e);
  ok(!/9195550104/.test(await text(e)), "E: no contact info on the ride page before joining");
  await e.goBack(); await settle(e);
  await e.locator(`form:has(input[name="ride_id"][value="${rideId}"]) button`).first().click();
  await e.waitForURL(/\/profile\?setup=1/, { timeout: 30000 });
  await maybeSetup(e, "QATEST-E", "9195550105");
  await e.waitForURL(/joined=1/, { timeout: 30000 }).catch(() => {});
  const joined = await text(e);
  ok(/joined=1/.test(e.url()) && /You're in/.test(joined), "E: setup finishes the join (no second tap)");
  ok(/9195550104/.test(joined), "E sees D's phone after joining");
  await e.shot("joined");
  await recordMine("QATEST-E");
  await d.goto(`${BASE}/rides/${rideId}`); await settle(d);
  ok(/9195550105/.test(await text(d)), "D sees E's phone after E joined");

  // ── 4. E leaves, then rejoins from My Rides (signed in, profile done) ──
  await e.goto(`${BASE}/rides/${rideId}`); await settle(e);
  await e.getByRole("button", { name: "Leave ride" }).click();
  await e.waitForURL(/\/my\?notice=/, { timeout: 30000 }).catch(() => {});
  ok(/You left the ride/.test(await text(e)), "E: leave ride → My Rides with notice");
  await d.reload(); await settle(d);
  ok(!/9195550105/.test(await text(d)), "D no longer sees E's phone after E left");
  await e.getByRole("link", { name: "See matching rides" }).first().click();
  await e.waitForURL(/\/rides\?/); await settle(e);
  const t0 = Date.now();
  await e.locator(`form:has(input[name="ride_id"][value="${rideId}"]) button`).first().click();
  await e.waitForURL(/joined=1/, { timeout: 30000 }).catch(() => {});
  ok(/joined=1/.test(e.url()), `E: one tap on Join from the list lands in the ride (${Date.now() - t0} ms)`);
  ok(!(await e.getByText("…", { exact: true }).count()), "E: no stuck '…' button after joining");

  // ── 5. Ranked tiers (signed out, phone) ──
  const tiers = {};
  for (const [early, late] of [["08:00", "08:30"], ["08:10", "08:20"], ["08:50", "09:00"], ["07:00", "07:30"]] /* ride leaves 8:00, flight 10:30 */) {
    await s.goto(`${BASE}/rides?dest=rdu&date=${DATE}&time=10%3A30&early=${early.replace(":", "%3A")}&late=${late.replace(":", "%3A")}`);
    await settle(s);
    const li = s.locator("li.card").first();
    tiers[`${early}-${late}`] = (await li.count()) ? flat(await li.innerText()).slice(0, 140) : "(not listed)";
  }
  log("tiers:", tiers);
  ok(/Fits your time/.test(tiers["08:00-08:30"]), "tier: inside your window → 'Fits your time'");
  ok(/10 min earlier/.test(tiers["08:10-08:20"]), "tier: a little early → '10 min earlier'");
  ok(/50 min earlier/.test(tiers["08:50-09:00"]), "tier: stretch → '50 min earlier'");
  ok(/Cutting it close/.test(tiers["07:00-07:30"]), "tier: after your latest time → 'Cutting it close'");

  // ── 6. D changes the time ──
  await d.goto(`${BASE}/rides/${rideId}`); await settle(d);
  await d.getByText("Change the time").click();
  await d.locator("#ride_time").fill("08:15");
  await d.getByRole("button", { name: "Save new time" }).click();
  await d.waitForURL(/notice=/, { timeout: 30000 }).catch(() => {});
  ok(/Leaves 8:15/.test(await text(d)), "D: creator changes the ride time");

  // ── 6b. F (phone, signed out): homepage card → ride page → flight time → join ──
  await f.goto(BASE); await settle(f);
  const card = f.locator(`a[href="/rides/${rideId}"]`);
  ok(await card.count(), "F: homepage card links to the ride's own page");
  await card.first().click();
  await f.waitForURL(`**/rides/${rideId}`); await settle(f);
  ok(!/9195550104|9195550105/.test(await text(f)), "F: no contact info on the ride page before joining");
  await f.locator("#flight_time").fill("08:00"); // before the 8:15 ride: must refuse
  await f.getByRole("button", { name: "Join this ride" }).click();
  await f.waitForURL(/error=/, { timeout: 30000 }).catch(() => {});
  ok(f.url().includes(`/rides/${rideId}`) && /too late for that/.test(await text(f)), "F: a flight before the ride gets a clear error");
  await f.locator("#flight_time").fill("10:30");
  await f.getByRole("button", { name: "Join this ride" }).click();
  await f.waitForURL(/\/profile\?setup=1/, { timeout: 30000 });
  await maybeSetup(f, "QATEST-F", "9195550106");
  await f.waitForURL(/joined=1/, { timeout: 30000 }).catch(() => {});
  ok(/You're in/.test(await text(f)) && /9195550104/.test(await text(f)), "F: setup finishes the join; F sees D's phone");
  await recordMine("QATEST-F");

  // ── 7. Verify banner + verify page (stop at email) ──
  await e.goto(`${BASE}/my`); await settle(e);
  ok(/Verify your Duke email so others know/.test(await text(e).then(() => e.locator("body").innerText())), "E (guest) sees the verify banner");
  await e.getByRole("button", { name: /dismiss|close/i }).first().click().catch(() => log("no dismiss button by name"));
  await e.reload(); await settle(e);
  ok(!/Verify your Duke email so others know/.test(await e.locator("body").innerText()), "banner stays dismissed after reload");
  await e.goto(`${BASE}/verify`); await settle(e);
  ok(await e.locator('input[type="email"]').count(), "verify page asks for a Duke email");
  await e.shot("verify");

  // ── 8. Close and reopen: still signed in, same account ──
  await e.save(); await d.save();
  const meBefore = await e.evaluate(() => document.cookie); // httpOnly cookies not visible: just confirms page context
  void meBefore;
  const state = JSON.parse(fs.readFileSync(`${DIR}QATEST-E.json`, "utf8"));
  const auth = state.cookies.filter((c) => c.name.startsWith("sb-"));
  ok(auth.length > 0 && auth.every((c) => c.expires > Date.now() / 1000 + 300 * 86400), "auth cookies are persistent (>300 days)");
  const E2 = await userContext(browser, "QATEST-E", { phone: true });
  await E2.page.goto(`${BASE}/my`); await settle(E2.page);
  const reopened = await text(E2.page);
  ok(E2.page.url().endsWith("/my") && /In a ride/.test(reopened), "E: reopened browser is still signed in, same account (still in the ride)");
  await E2.page.close();

  // ── 9. Cleanup through the app, only what this pass made ──
  // E and F leave the test ride; D (then alone) cancels it; each deletes the
  // trips it recorded. Before every step: still signed in as that QATEST guest?
  if (!rideId) throw new Error("no test ride id recorded; skipping cleanup rather than guessing");
  for (const name of ["QATEST-E", "QATEST-F"]) {
    const m = made[name];
    await assertOwnQaAccount(m.page, m.ctx, name, m.id);
    await m.page.goto(`${BASE}/rides/${rideId}`); await settle(m.page);
    const leave = m.page.getByRole("button", { name: "Leave ride", exact: true });
    if (await leave.count()) {
      await leave.click();
      await m.page.waitForURL(/\/my/, { timeout: 30000 }).catch(() => {});
    }
  }
  await assertOwnQaAccount(d, D.ctx, "QATEST-D", made["QATEST-D"].id);
  await d.goto(`${BASE}/rides/${rideId}`); await settle(d);
  const del = d.getByRole("button", { name: "Cancel ride", exact: true });
  ok(await del.count(), "D alone in the ride sees 'Cancel ride'");
  // The button only shows when D is the only member, and if someone joined
  // since, the database hands the ride to them instead of cancelling it.
  if (await del.count()) {
    await del.click();
    await d.waitForURL(/\/my/, { timeout: 30000 }).catch(() => {});
  }
  for (const [name, m] of Object.entries(made)) {
    await assertOwnQaAccount(m.page, m.ctx, name, m.id);
    // This account was created by this pass (checked above), so its trips are ours too (E's rejoin adds one).
    await recordMine(name);
    for (const tripId of m.trips) {
      await m.page.goto(`${BASE}/my`); await settle(m.page);
      const btn = m.page.locator(`form:has(input[name="trip_id"][value="${tripId}"])`).getByRole("button", { name: "Delete", exact: true });
      if (!(await btn.count())) continue; // already gone (e.g. with its ride)
      await btn.click();
      await m.page.waitForURL(/notice=|error=/, { timeout: 30000 }).catch(() => {});
    }
    const left = (await myTripIds(m.page)).filter((t) => m.trips.has(t));
    ok(left.length === 0, `${name}: its test trips are deleted`);
  }
  await s.goto(`${BASE}/rides/${rideId}`); await settle(s);
  ok(/not found|404|couldn/i.test(await s.locator("body").innerText()), "the test ride is gone from the public site");
  for (const p of [s, d, e, f]) ok(p.errors.length === 0, `${p === s ? "signed-out" : p === d ? "D" : p === e ? "E" : "F"}: no page errors or 5xx (${p.errors.join("; ")})`);
} finally {
  report(s, d, e, f);
  const qaIds = Object.values(made).map((m) => m.id).filter(Boolean);
  if (qaIds.length) console.log(`\nTo remove this pass's rows (Supabase SQL Editor):\n${cleanupSql(rideId, qaIds)}`);
  console.log(`\n${results.filter((r) => r[0]).length}/${results.length} passed`);
  await browser.close();
  if (results.some((r) => !r[0])) process.exitCode = 1;
}
