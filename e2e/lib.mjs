import { chromium, devices } from "playwright";
import fs from "node:fs";

export const BASE = process.env.BASE ?? "http://localhost:3100";
// Screenshots and saved sessions go here (gitignored).
export const DIR = new URL("./.out/", import.meta.url).pathname;
export const log = (...a) => console.log("•", ...a);

export async function launch() {
  return chromium.launch();
}

/** A context per user. Phone = iPhone-ish width. State persists in <name>.json. */
export async function userContext(browser, name, { phone = false, fresh = false } = {}) {
  const file = `${DIR}${name}.json`;
  const opts = phone ? { ...devices["iPhone 13"] } : { viewport: { width: 1280, height: 860 } };
  if (!fresh && fs.existsSync(file)) opts.storageState = file;
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  page.problems = [];
  // Vercel Analytics only exists on Vercel; its script 404s locally.
  const ignored = (s) => s.includes("/_vercel/") || /Failed to load resource.*404/.test(s);
  page.errors = [];
  page.on("console", (m) => {
    if (m.type() === "error" && !ignored(m.text())) page.problems.push(`[${name} console.error] ${m.text()} @ ${page.url()}`);
  });
  page.on("pageerror", (e) => {
    page.problems.push(`[${name} pageerror] ${e.message} @ ${page.url()}`);
    page.errors.push(e.message);
  });
  page.on("response", (r) => {
    if (r.status() >= 500) page.errors.push(`HTTP ${r.status()} ${r.url()}`);
    if (r.status() >= 400 && !r.url().includes("favicon") && !ignored(r.url())) page.problems.push(`[${name} HTTP ${r.status()}] ${r.request().method()} ${r.url()}`);
  });
  // Accept confirm() dialogs, but record them.
  page.on("dialog", async (d) => {
    page.problems.push(`[${name} dialog] ${d.message()}`);
    await d.accept();
  });
  page.save = () => ctx.storageState({ path: file });
  page.shot = (label) => page.screenshot({ path: `${DIR}shots/${name}-${label}.png`, fullPage: true });
  return { ctx, page };
}

export function report(...pages) {
  for (const p of pages) for (const x of p.problems) console.log("  !", x);
}

/** Fill the 3-step trip form and land on /rides. */
export async function enterTrip(page, { dir = "to", dest = "RDU Airport", date, time, early, late }) {
  await page.goto(`${BASE}/trip/new`);
  await page.getByRole("button", { name: dir === "to" ? /Leaving Duke/ : /Back to Duke/ }).click();
  await page.getByRole("button", { name: new RegExp(dest) }).click();
  await page.locator("#date").fill(date);
  await page.locator("#time").fill(time);
  if (early) await page.locator("#early").fill(early);
  if (late) await page.locator("#late").fill(late);
  await page.getByRole("button", { name: "Find rides" }).click();
  await page.waitForURL(/\/rides\?/);
}

/** Wherever profile setup appears, fill it in. */
export async function maybeSetup(page, name, phone) {
  if (page.url().includes("/start")) await page.waitForURL((u) => !u.pathname.startsWith("/start"), { timeout: 20000 });
  if (page.url().includes("/profile") && page.url().includes("setup=1")) {
    log(`${name}: profile setup at`, page.url());
    await page.locator('input[name="first_name"]').fill(name);
    await page.locator('input[name="phone"]').fill(phone);
    await page.locator("form button.btn-primary").click();
    await page.waitForURL((u) => !u.pathname.startsWith("/profile"), { timeout: 20000 });
  }
}

export function text(page) {
  return page.locator("main").innerText().catch(() => page.locator("body").innerText());
}

// ── Safety: the pass only ever deletes what it created ────────────────────────

/** The Supabase user id of this browser's session (from its auth cookie), or null. */
export async function sessionUserId(ctx) {
  const parts = (await ctx.cookies())
    .filter((c) => /^sb-.*-auth-token(\.\d+)?$/.test(c.name))
    .sort((a, b) => a.name.localeCompare(b.name));
  if (!parts.length) return null;
  let raw = parts.map((c) => c.value).join("");
  if (raw.startsWith("base64-")) raw = Buffer.from(raw.slice(7), "base64url").toString();
  try {
    return JSON.parse(raw).user?.id ?? null;
  } catch {
    return null;
  }
}

/**
 * Throws unless this page is signed in as the guest account the pass made for
 * `name` (first name QATEST-…, same user id as when it was created). Call before
 * anything that deletes or leaves.
 */
export async function assertOwnQaAccount(page, ctx, name, expectedId) {
  if (!/^QATEST-/.test(name)) throw new Error(`refusing: ${name} is not a QATEST user`);
  const id = await sessionUserId(ctx);
  if (!id || id !== expectedId) throw new Error(`refusing to clean up as ${name}: session is ${id}, expected ${expectedId}`);
  await page.goto(`${BASE}/profile`);
  const first = await page.locator('input[name="first_name"]').inputValue().catch(() => "");
  if (first !== name) throw new Error(`refusing to clean up: signed in as "${first}", expected "${name}"`);
}

/** Trip ids listed on /my for this (signed-in) user. */
export async function myTripIds(page) {
  await page.goto(`${BASE}/my`);
  await page.waitForLoadState("networkidle").catch(() => {});
  return page.locator('form input[type="hidden"][name="trip_id"]').evaluateAll((els) => els.map((e) => e.value));
}

/**
 * SQL that removes one pass's rows by exact id, and only if the database agrees
 * they're test data: the ride is flagged is_test with no outsider in it, and the
 * accounts are guests still named QATEST-….
 */
export function cleanupSql(rideId, userIds) {
  const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  if (!userIds.length || ![...userIds, ...(rideId ? [rideId] : [])].every((id) => uuid.test(id))) throw new Error("refusing: bad id");
  const ids = userIds.map((id) => `'${id}'`).join(", ");
  const ride = rideId
    ? `delete from public.rides r where r.id = '${rideId}' and r.is_test
  and not exists (select 1 from public.ride_members m where m.ride_id = r.id and m.user_id not in (${ids}));\n`
    : "";
  return `${ride}delete from auth.users u where u.is_anonymous and u.id in (${ids})
  and exists (select 1 from public.profiles p where p.id = u.id and p.first_name like 'QATEST-%');`;
}
