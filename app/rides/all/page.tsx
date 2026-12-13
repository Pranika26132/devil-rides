import type { Metadata } from "next";
import Link from "next/link";
import UpcomingRideCard from "@/components/UpcomingRideCard";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/time";
import {
  DEST_FILTERS,
  groupByDay,
  loadUpcomingRides,
  matchesFilter,
  parseDestFilter,
  type UpcomingRide,
} from "@/lib/upcoming";

export const metadata: Metadata = { title: "All upcoming rides" };

export default async function AllRidesPage({ searchParams }: PageProps<"/rides/all">) {
  const sp = await searchParams;
  const filter = parseDestFilter(sp.to);

  let all: UpcomingRide[] = [];
  let failed = false;
  try {
    all = await loadUpcomingRides(await createClient());
  } catch {
    failed = true;
  }
  const rides = all.filter((r) => matchesFilter(r, filter));
  const days = groupByDay(rides);

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold">All upcoming rides</h1>
        {all.length > 0 && <p className="text-muted">Soonest first. Rides drop off once they leave.</p>}
      </div>

      {all.length > 0 && (
        <nav aria-label="Filter by destination" className="flex flex-wrap gap-2">
          {DEST_FILTERS.map((f) => {
            const active = f.key === filter;
            return (
              <Link
                key={f.key}
                href={f.key === "all" ? "/rides/all" : `/rides/all?to=${f.key}`}
                aria-current={active ? "page" : undefined}
                className={`rounded-full border px-4 py-1.5 text-[15px] font-semibold transition-colors ${
                  active ? "border-navy bg-navy text-on-navy" : "border-line bg-white text-navy hover:border-navy"
                }`}
              >
                {f.label}
              </Link>
            );
          })}
        </nav>
      )}

      {failed ? (
        <p className="rounded-lg border border-line bg-white p-5">Couldn&apos;t load rides right now. Refresh to try again.</p>
      ) : days.length === 0 ? (
        // No "no rides" box: point at what to do instead.
        all.length > 0 ? (
          <Link href="/rides/all" className="inline-flex font-semibold text-navy underline-offset-2 hover:underline">
            See all {all.length} upcoming {all.length === 1 ? "ride" : "rides"} →
          </Link>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <Link href="/trip/new?dir=to" className="btn-primary w-full">
              Leaving Duke: post or find a ride
            </Link>
            <Link href="/trip/new?dir=from" className="btn-secondary w-full text-navy">
              Back to Duke: post or find a ride
            </Link>
          </div>
        )
      ) : (
        <div className="space-y-8">
          {days.map((day) => (
            <section key={day.key} aria-labelledby={`d-${day.key}`} className="space-y-3">
              <h2 id={`d-${day.key}`} className="border-b border-line pb-2 text-lg font-semibold">
                {formatDate(day.date)}
              </h2>
              <ul className="grid gap-3 sm:grid-cols-2">
                {day.rides.map((r) => (
                  <li key={r.id}>
                    <UpcomingRideCard ride={r} showDate={false} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      <p className="text-sm text-muted">No sign-up needed to join. Verified Duke students get a ✓ badge.</p>
    </div>
  );
}
