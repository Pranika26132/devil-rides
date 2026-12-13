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
