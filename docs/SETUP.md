# Devil Rides: full setup and operations guide

For the project overview, see the [README](../README.md). File paths below are relative to the repo root.

A ride-share coordinator for Duke students. You enter your flight, train, or bus time and the earliest you'd leave campus. Devil Rides shows other students heading the same way, ranked by how well the timing fits. Once you're in a ride together, you can see each other's contact info and split an Uber or Lyft.

Devil Rides doesn't book rides or handle payments. It only matches people.

> The app's name is set in one place: `lib/config.ts` (`APP_NAME`).

**Stack:** Next.js 16 (App Router) · TypeScript · Tailwind CSS 4 · Supabase (auth + Postgres with Row Level Security) · Vercel + Vercel Analytics.

---

## What's where

| Path | What it is |
|---|---|
| `lib/destinations.ts` | **Destinations.** Drive times, buffers, fares, coordinates. Edit freely. (No pickup spots: riders agree where to meet over text.) |
| `lib/constants.ts` | Matching thresholds (e.g. "a little early" = up to 45 min), rate limits, and more. |
| `lib/matching.ts` | Trip windows, ranking tiers, group windows, fare splits (pure functions). |
| `lib/deeplinks.ts` | "Check Uber/Lyft price" links. |
| `supabase/migrations/` | Database tables, RLS policies, @duke.edu check, ride functions. |
| `supabase/email-templates/sign-in.html` | The sign-in email (one button, no code). |
| `supabase/email-templates/verify-email.html` | The "verify your Duke email" email for guests (Change Email Address template). |
| `scripts/seed.ts` | Fake rides for local testing. |
| `app/` | Pages: `/`, `/login`, `/profile`, `/trip/new`, `/rides`, `/rides/[id]`, `/my`, `/stats`. |

---

## Setup, step by step

You need [Node.js](https://nodejs.org) 20 or newer and a free [Supabase](https://supabase.com) account. Everything below uses free tiers.

### 1. Install

```bash
cd duber
npm install
```

### 2. Create the Supabase project

1. Go to [supabase.com/dashboard](https://supabase.com/dashboard) → **New project**. Pick a name, a database password (save it somewhere), and the region closest to North Carolina (e.g. *East US*).
2. Wait a minute for it to finish setting up.

### 3. Create the database tables

1. In your project, open **SQL Editor** → **New query**.
2. Open `supabase/migrations/20261212000000_init.sql` from this repo, copy **all** of it, paste it in, and click **Run**. You should see "Success. No rows returned."

This creates the tables, the Row Level Security rules (contact info is only visible to people in the same ride), and the database check that blocks non-@duke.edu accounts.

3. Do the same, in order, with `supabase/migrations/20261212010000_test_emails.sql` (the optional test-account list, see step 6). If you ran an older `login_requests` migration, also run `supabase/migrations/20261212040000_drop_login_requests.sql` to remove it.
4. Then `supabase/migrations/20261212030000_public_upcoming_rides.sql` and `supabase/migrations/20261213000000_guest_accounts.sql` (guest accounts, the verified badge, "verified students only" contact sharing, and rate limits). Finally `supabase/migrations/20261213020000_enforce_duke_email_guests.sql`, which makes sure the @duke.edu check lets guests (no email) through, whatever order the earlier files ran in. Run it again if you ever re-run an older migration. Then `supabase/migrations/20261214000000_rides_survive_account_deletion.sql`: when an account is deleted, each ride it created goes to the member who joined next. Last, `supabase/migrations/20261216000000_keep_ride_history.sql`: rides are never deleted automatically (an empty ride is marked `cancelled`), and `/stats` counts from kept history. Run this one again if you ever re-run an older migration.

### 4. Get your keys and fill in `.env.local`

1. Copy the example file: `cp .env.example .env.local`
2. In Supabase, go to **Project Settings → API Keys** and copy:
   - **Project URL** → `NEXT_PUBLIC_SUPABASE_URL` (shown under **Project Settings → Data API**, or on the project home page)
   - **Publishable key** (`sb_publishable_…`) → `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
   - **Secret key** (`sb_secret_…`, click *Reveal*) → `SUPABASE_SECRET_KEY`. **Keep this one private.** Never commit it, never paste it in chat, and never prefix it with `NEXT_PUBLIC_`.
   - (Older projects show "anon" and "service_role" keys instead. Those work too.)
3. Set `ADMIN_EMAILS` to your Duke email (comma-separate several). These people can open `/stats`.
4. Leave `NEXT_PUBLIC_SITE_URL=http://localhost:3000` for now.

`.env.local` is in `.gitignore`, so it won't be committed.

### 5. Configure sign-in emails

In Supabase, go to **Authentication**:

1. **Sign In / Providers → Email:** make sure *Email* is enabled. Leave "Confirm email" on.
2. **URL Configuration:**
   - **Site URL:** `http://localhost:3000` for now (change it to your Vercel URL after deploying, step 9).
   - **Redirect URLs:** add `http://localhost:3000/**`. After deploying, also add `https://YOUR-APP.vercel.app/**`.
3. **Emails → Templates:** for both **Magic Link** and **Confirm signup** (first-time users get *Confirm signup*; returning users get *Magic Link*):
   - Subject: `Sign in to Devil Rides`
   - Body: paste the contents of `supabase/email-templates/sign-in.html`
   - Save.

How sign-in works (and why):

- Duke email runs on Microsoft 365, whose scanner opens links in emails before students do. So the link opens a page with a button, and nothing happens until a person taps it.
- Tapping **Sign in** signs in the device you opened the link on and returns you to the page you started from.
- If you open the link in the same browser you started in, the waiting "Check your inbox" tab notices and continues by itself (it also re-checks when you switch back to it).
- If a link has expired or was used already, the page shows an email field with **Send a new link** right there.
- Links last 1 hour: under **Authentication → Sign In / Providers → Email**, set **Email OTP Expiration** to `3600` (seconds) or more.

**Email sending limits:** Supabase's built-in email service only sends a few emails per hour and is meant for testing. Before you share the app widely, set up custom SMTP under **Authentication → Emails → SMTP Settings**. Free options:

- [Resend](https://resend.com): free tier, but you have to verify a domain you own.
- [Brevo](https://www.brevo.com): free tier, and you can verify a single sender email address.

Domains cost money, so it's your call. You can also raise the per-hour limit under **Authentication → Rate Limits** once SMTP is set up.

### 5b. Guest accounts and the verified badge

People can join and post without an email: the first time they do, their browser silently gets a **guest account** (Supabase anonymous sign-in). They still set a first name and a phone or Instagram. Guests show as **Not verified**; anyone who confirms an @duke.edu email shows **Verified Duke student ✓**. Verifying upgrades the same account, so rides and profile stay.

In Supabase:

1. **Authentication → Sign In / Providers → "Allow anonymous sign-ins":** turn it **on**, save.
2. **Authentication → Sign In / Providers → Email:** keep **Confirm email** on, and keep **Secure email change** on (guests have no old address, so only the Duke inbox gets a link).
3. **Authentication → Emails → Templates → Change Email Address:**
   - Subject: `Verify your Duke email for Devil Rides`
   - Body: paste `supabase/email-templates/verify-email.html`. (Its link uses `{{ .SiteURL }}`, so the Site URL in **URL Configuration** must be your live site.)
4. **Authentication → Rate Limits → "Rate limit for anonymous users"** (per hour, per IP): `30` is fine; lower it if you see spam. Guest accounts are created in the visitor's browser, so this limit applies per visitor, not to Vercel.
5. Leave CAPTCHA (Attack Protection) **off**: it would also block anonymous sign-ins without a token.

Abuse protection: the database limits each account per rolling hour/day. Guests: 3/8 rides posted, 6/15 joins, 3/5 reports. Verified: 5/20, 15/40, 10/20 (in `20261213000000_guest_accounts.sql`, `hit_rate_limit`). The Report button is on every ride page.

Optional clean-up of guests who never set up a profile (SQL Editor, any time):

```sql
delete from auth.users u
where u.is_anonymous and u.created_at < now() - interval '30 days'
  and not exists (select 1 from public.profiles p where p.id = u.id);
```

### 6. Run it locally

```bash
npm run dev
```

Open http://localhost:3000 and add a trip. Anyone can browse rides. Joining or posting makes a guest account and asks for a first name and a phone or Instagram; verifying a Duke email is optional (it adds the ✓ badge).

**Testing with a non-Duke email (local only).** To sign in with a test address like a Gmail you own:

1. Put it in `.env.local`: `TEST_EMAILS=you@gmail.com` (comma-separated for more than one), then restart `npm run dev`.
2. Allow it in the database. In the Supabase SQL Editor run:
   `insert into public.test_emails (email) values ('you@gmail.com') on conflict do nothing;`

Production builds ignore `TEST_EMAILS`, so the live site still only accepts @duke.edu. Don't add `TEST_EMAILS` to Vercel. To remove the address from the database later: `delete from public.test_emails where email = 'you@gmail.com';`

### 7. (Optional) See the ranked list with fake rides

```bash
npm run seed              # fake students and rides for tomorrow
npm run seed -- --clean   # remove them again
```

Then add a trip: **Leaving Duke → RDU Airport**, tomorrow, **10:00** flight, earliest **8:00**. You'll see every status: Fits your time (8:00), 10 / 30 min earlier (7:50, 7:30), longer stretches (7:00, 6:00), Cutting it close (8:30). The 8:45 ride is hidden because you'd arrive too late. For return rides, try **Back to Duke ← RDU Airport**, tomorrow, flight lands **15:00**.

Seed users have emails like `seed.alex.x1y2z@duke.edu`. No emails are sent, and nobody can sign in as them.

### 8. Push to GitHub (private)

1. Create a **private** repository on [github.com/new](https://github.com/new). Don't add a README or .gitignore; this repo already has them.
2. In the project folder:

```bash
git remote add origin https://github.com/YOUR-USERNAME/duber.git
git push -u origin main
```

Or, with the GitHub CLI: `gh repo create duber --private --source=. --push`

### 9. Deploy on Vercel

1. Go to [vercel.com/new](https://vercel.com/new), sign in with GitHub, and import the `duber` repository. The free Hobby plan is enough.
2. Before clicking Deploy, open **Environment Variables** and add the variables from `.env.local` (all except `TEST_EMAILS`), but set `NEXT_PUBLIC_SITE_URL` to your Vercel URL (e.g. `https://duber.vercel.app`). You can edit it after the first deploy once you know the URL, then redeploy.
3. Click **Deploy**.
4. Back in Supabase → **Authentication → URL Configuration**: set **Site URL** to your Vercel URL and add `https://YOUR-APP.vercel.app/**` to **Redirect URLs**.

### 10. Turn on Vercel Analytics

In your Vercel project → **Analytics** tab → **Enable**. The code already includes `<Analytics />`, so page views start showing after the next deploy.

---

## Testing

```bash
npm test          # unit tests: matching, ranking, group windows, time zones, deep links
                  # + database tests: runs the real migration in an in-memory Postgres
                  #   and checks RLS (contact privacy), @duke.edu, capacity, rate limits
npm run typecheck
npm run lint
```

The database tests use [PGlite](https://pglite.dev), so you don't need Docker.

### End-to-end pass (real browser, real Supabase)

```bash
npx playwright install chromium   # once
npm run build && npx next start -p 3101
BASE=http://localhost:3101 npm run e2e
```

Two to four guest users (named `QATEST-…`) post, find, join, leave and re-join a
ride on desktop and phone widths. The pass checks contact privacy, the ranked tiers,
the verify banner and staying signed in. It fails on any page error or 5xx.

It only deletes what it created. Each test user is a fresh guest account; before
any cleanup step the pass checks the browser is still signed in as that account
(same user id, first name `QATEST-…`), then leaves, cancels and deletes only the
ride id and trip ids it recorded. The cancelled ride and the guest accounts stay in the
database, hidden from the site and left out of `/stats`. At the end the pass prints SQL
with exactly its own ids; run that in the Supabase SQL Editor if you want them gone. (Don't delete
by first name: anyone can call themselves `QATEST-…`.)

---

## How matching works

Trips go both ways: **Leaving Duke** (to the airport/station) and **Back to Duke** (from it). Each only matches rides going the same way.

**Leaving Duke**

- **Your window:** `latest leave = departure − buffer − drive time`. `earliest leave` is what you enter (default: latest − 2 hrs).
- **Rides to the same destination** leaving in the 24 hours before your departure are ranked into tiers:
  - **Fits your time:** leaves inside your window.
  - **A little earlier:** up to 45 min before your earliest time.
  - **Stretch:** earlier than that. Always shown, so you never see an empty screen when there's any ride at all.
  - **Cutting it close:** after your latest time. Only shown if you'd still arrive 60 min before a flight (15 min for train or bus).
**Back to Duke**

- **Your window:** `ready = landing/arrival time + time to get off and get bags` (default 30 min at RDU, 10 at the stations). `latest` is the latest you'd wait (default: ready + 1 hr).
- Rides leaving in the 24 hours after you land are ranked the same way, mirrored: fits · a little later (you'd wait up to 45 min longer) · stretch (longer) · leaves before you're ready (leaves before you said you'd be ready, but at least 15 min after you land; 5 min at a station).
- The suggested time for a return group is the **earliest** time everyone is ready, so nobody waits around.

**Both directions**

- **Group window:** the overlap of every member's window. Going out, the suggested leave time is the latest time in it, so people can sleep in. If there's no overlap, the ride page explains who conflicts with whom and suggests the earliest deadline, so nobody misses their departure.

Thresholds live in `lib/constants.ts` and `lib/destinations.ts`. The rate limits are also in the SQL migration.

## Privacy and security

- Any email on an account must be @duke.edu, enforced in the form, the server action, and a database trigger on `auth.users` (which also checks a guest's pending email change). Guests have no email.
- `profiles.verified` is computed by the database from `auth.users`; users can't set it.
- Contact info (Duke email, phone, Instagram) lives in its own table, and an RLS policy only returns a row if the viewer shares a ride with its owner, and, if the owner chose "Only share my contact info with verified Duke students", only if the viewer is verified.
- Rides and joins go through Postgres functions, so capacity checks are atomic and users can't write to ride tables directly.
- Deleting your account (Profile page) removes your profile, contact info, trips, and ride memberships. Rides you created stay for the others in them: the member who joined next takes over. When nobody is left in a ride it's marked `cancelled` and hidden, never deleted. `ride_history` keeps how many people were matched; a deleted account's id there is replaced with a random one. This also applies to accounts deleted in the Supabase dashboard or with SQL.
- Past rides stay in the database. The site hides them once `leave_at` has passed.

(The database also has an "interest" feature and ride-editing functions that the simplified interface doesn't use.)

## Changing things later

- **Destinations and fares:** `lib/destinations.ts`. The Amtrak and bus fares are placeholders, marked `TODO`.
- **App name:** `lib/config.ts`.
- **Disclaimer text:** `app/layout.tsx`.
