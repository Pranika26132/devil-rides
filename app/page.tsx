import Link from "next/link";
import { ChevronRight, PlaneLanding, PlaneTakeoff } from "lucide-react";
import UpcomingRideCard from "@/components/UpcomingRideCard";
import { APP_NAME } from "@/lib/config";
import { PUBLIC_COUNTER_MIN } from "@/lib/constants";
import { createClient } from "@/lib/supabase/server";
import { HOME_LIMIT, loadUpcomingRides, type UpcomingRide } from "@/lib/upcoming";

/** Every upcoming open ride (both directions, every destination), soonest first. */
async function loadHome(): Promise<{ rides: UpcomingRide[]; total: number; count: number | null; failed: boolean }> {
  try {
    const supabase = await createClient();
    const [all, countRes] = await Promise.all([loadUpcomingRides(supabase), supabase.rpc("public_user_count")]);
    return { rides: all.slice(0, HOME_LIMIT), total: all.length, count: countRes.error ? null : Number(countRes.data), failed: false };
  } catch {
    return { rides: [], total: 0, count: null, failed: true };
  }
}

export default async function Home() {
  const { rides, total, count, failed } = await loadHome();
  return (
    <div className="space-y-10">
      <section className="bleed -mt-6 bg-navy text-on-navy">
        <div className="mx-auto max-w-4xl px-4 pt-10 pb-10 text-center sm:pt-14 sm:pb-14">
          <h1 className="headline text-[2.6rem] leading-tight sm:text-5xl">{APP_NAME}</h1>
          <p className="mx-auto mt-2 max-w-[34ch] text-lg font-semibold sm:max-w-none sm:text-xl">
            Split rides to RDU, Amtrak and the bus station with Duke students.
          </p>
          <div className="mx-auto mt-8 grid max-w-3xl gap-3 text-left sm:grid-cols-2">
            <StartCard
              href="/trip/new?dir=to"
              icon={<PlaneTakeoff className="size-6" strokeWidth={1.9} />}
              title="Leaving Duke"
              sub="To RDU, Amtrak or the bus station"
              tone="amber"
            />
            <StartCard
              href="/trip/new?dir=from"
              icon={<PlaneLanding className="size-6" strokeWidth={1.9} />}
              title="Back to Duke"
              sub="From RDU, Amtrak or the bus station"
              tone="white"
            />
          </div>
        </div>
      </section>

      <section aria-labelledby="upcoming" className="space-y-4">
        <h2 id="upcoming" className="border-b border-line pb-3 text-xl font-semibold">
          Upcoming Rides
        </h2>
        {failed ? (
          <p className="rounded-lg border border-line bg-white p-5">Couldn&apos;t load rides right now. Refresh to try again.</p>
        ) : rides.length === 0 ? (
          <div className="rounded-lg bg-navy p-5 text-on-navy">
            <p className="text-lg font-semibold">No upcoming rides yet.</p>
            <p className="mt-1 text-on-navy-muted">Add your trip and post a ride. Others will see it here.</p>
          </div>
        ) : (
          <>
            <ul className="grid gap-3 sm:grid-cols-2">
              {rides.map((r) => (
                <li key={r.id}>
                  <UpcomingRideCard ride={r} />
                </li>
              ))}
            </ul>
            <Link href="/rides/all" className="inline-flex items-center gap-1 font-semibold text-navy underline-offset-2 hover:underline">
              See all rides{total > rides.length && <> ({total})</>} →
            </Link>
          </>
        )}
        <p className="text-sm text-muted">
          Duke email required to join. Anyone can browse.
          {count !== null && count >= PUBLIC_COUNTER_MIN && <> {count.toLocaleString()} Duke students have used {APP_NAME}.</>}
        </p>
      </section>
    </div>
  );
}

function StartCard({
  href,
  icon,
  title,
  sub,
  tone,
}: {
  href: string;
  icon: React.ReactNode;
  title: string;
  sub: string;
  tone: "amber" | "white";
}) {
  const styles =
    tone === "amber"
      ? { card: "bg-amber text-navy hover:bg-amber-hover", tile: "bg-navy/10", sub: "text-navy/80" }
      : { card: "bg-white text-navy hover:bg-navy-50", tile: "bg-navy/10", sub: "text-navy/75" };
  return (
    <Link href={href} className={`group flex items-center gap-4 rounded-lg p-5 transition-colors ${styles.card}`}>
      <span className={`grid size-12 shrink-0 place-items-center rounded-md ${styles.tile}`} aria-hidden>
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-xl font-bold leading-tight">{title}</span>
        <span className={`block text-[15px] ${styles.sub}`}>{sub}</span>
      </span>
      <ChevronRight className="size-5 shrink-0 transition-transform group-hover:translate-x-0.5" aria-hidden />
    </Link>
  );
}
