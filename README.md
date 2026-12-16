# Devil Rides

Devil Rides matches Duke students heading to the airport, train or bus at similar times so they can split the ride.

**Live at [devilrides.app](https://devilrides.app)**

![Homepage with upcoming rides](docs/screenshots/homepage.png)

<p>
  <img src="docs/screenshots/ranked-rides.png" alt="Rides ranked by how well they fit a 10:00am flight" width="62%">
  <img src="docs/screenshots/ride-mobile.png" alt="A ride's page on a phone" width="33%">
</p>

<sub>Screenshots use sample data.</sub>

## The problem

Duke students leave for breaks at different times, and a solo Uber to RDU costs about $40. Someone else is often leaving campus within the same hour, but there's no easy way to find them.

## How it works

1. **Enter your flight time** and how early you'd be willing to leave.
2. **Get a time window.** The latest you can leave is your departure time, minus time at the airport, minus the drive.
3. **See rides ranked against that window:**

   | Tier | Meaning |
   |---|---|
   | Fits | Leaves inside your window |
   | A little early | Up to 45 minutes before it |
   | Stretch | Up to 6 hours before it |
   | Cutting it close | After your latest time, but you'd still reach the airport at least an hour before your flight |

4. **Join a ride, or post your own.** No sign-up is needed.
5. **Coordinate with your group.** Contact info is shared only with people in the same ride.

It also works in reverse, for getting back to Duke after you land.

## Tech stack

- **Next.js** (App Router, TypeScript)
- **Supabase:** Postgres, Auth and Row-Level Security
- **Brevo:** email delivery
- **Vercel:** hosting

## Interesting engineering problems

### Time-window matching and ranking

Two trips rarely line up exactly, so rides are ranked instead of filtered to exact matches. Going out, later rides rank higher within your window so you can sleep in; coming back, earlier ones do so you wait less. A ride that would get you there too late is never shown. The logic is pure functions in [`lib/matching.ts`](lib/matching.ts), with unit tests.

### Contact info only ride members can see

Phone numbers, emails and Instagram handles live in their own table. A Row-Level Security policy returns a row only if the viewer shares a ride with its owner, so a bug in the UI can't leak it. Leaving the ride removes access. The tests run the real migrations in an in-memory Postgres and query as different users ([`rls.test.ts`](supabase/__tests__/rls.test.ts)).

### An email scanner that used up login links

Duke's email scanner opens links before students do, which consumed one-time login links. Links now open a confirm page, and nothing is verified until a person taps the button. Later, guest accounts removed the email step entirely: anyone can join right away, and confirming an @duke.edu address is optional and adds a verified badge to the same account.

### Duke-only emails, with anonymous guests

A Postgres trigger on the auth table rejects any email that isn't @duke.edu, including a pending email change, while letting guests with no email through. The rule holds even if someone bypasses the app and calls the API directly.

## Results

Launched before winter break 2026; 17 students matched in the first days.

## Running locally

You need Node.js 20+ and a free [Supabase](https://supabase.com) project.

1. Clone the repo, then install and create your env file:

   ```bash
   npm install
   cp .env.example .env.local
   ```

2. Fill in `.env.local` with your Supabase URL and keys. Each variable is explained in the file.
3. In the Supabase SQL Editor, run the files in [`supabase/migrations/`](supabase/migrations) in filename order.
4. In Supabase, under **Authentication → Sign In / Providers**, turn on **Allow anonymous sign-ins**.
5. Start the app at http://localhost:3000:

   ```bash
   npm run dev
   ```

Run the unit and database tests with `npm test`. They don't need a Supabase project.

Email templates, deployment and end-to-end tests are covered in [docs/SETUP.md](docs/SETUP.md).
