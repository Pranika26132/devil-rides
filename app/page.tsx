import Link from "next/link";
import { ChevronRight, PlaneLanding, PlaneTakeoff } from "lucide-react";
import SearchCard from "@/components/SearchCard";
import { RideTime, RouteLabel } from "@/components/ride-bits";
import { APP_NAME } from "@/lib/config";
import { PUBLIC_COUNTER_MIN } from "@/lib/constants";
import { DESTINATIONS, type Destination, type Direction } from "@/lib/destinations";
import { groupSizeLabel } from "@/lib/rides";
import { createClient } from "@/lib/supabase/server";
import { easternDateKey, formatDate } from "@/lib/time";

type UpcomingRide = { id: string; leaveAt: Date; count: number; capacity: number; dest: Destination; direction: Direction };

/** Open rides (both directions, every destination) leaving in the next 48 hours. */
async function loadUpcoming(): Promise<{ rides: UpcomingRide[]; count: number | null }> {
  try {
    const supabase = await createClient();
    const now = new Date();
    const until = new Date(now.getTime() + 48 * 3600_000);
    const combos = DESTINATIONS.flatMap((dest) => (["to", "from"] as const).map((direction) => ({ dest, direction })));
    const [countRes, ...lists] = await Promise.all([
      supabase.rpc("public_user_count"),
      ...combos.map(({ dest, direction }) =>
        supabase.rpc("public_rides", {
          p_destination: dest.id,
          p_from: now.toISOString(),
          p_to: until.toISOString(),
          p_direction: direction,
        }),
      ),
    ]);
    const rides = lists
      .flatMap((res, i) =>
        ((res.data ?? []) as { id: string; leave_at: string; member_count: number; capacity: number }[])
          .filter((r) => r.member_count < r.capacity)
          .map((r) => ({ id: r.id, leaveAt: new Date(r.leave_at), count: r.member_count, capacity: r.capacity, ...combos[i] })),
      )
      .sort((a, b) => a.leaveAt.getTime() - b.leaveAt.getTime())
      .slice(0, 6);
    return { rides, count: countRes.error ? null : Number(countRes.data) };
  } catch {
    return { rides: [], count: null };
  }
}

export default async function Home() {
  const { rides, count } = await loadUpcoming();
  return (
    <div className="space-y-10">
      <section className="bleed -mt-6 bg-navy text-on-navy">
        <div className="mx-auto max-w-4xl px-4 pt-10 pb-8 text-center sm:pt-14 sm:pb-10">
          <h1 className="headline text-[2.6rem] leading-tight sm:text-5xl">{APP_NAME}</h1>
          <p className="mx-auto mt-2 max-w-[34ch] text-lg font-semibold sm:max-w-none sm:text-xl">
            Split rides to RDU, Amtrak and the bus station with Duke students.
          </p>
          <div className="mt-7 text-left">
            <SearchCard />
          </div>
          <Link href="/trip/new" className="mt-5 inline-block font-serif text-lg text-on-navy underline underline-offset-4 hover:text-white/80">
            Post a ride
          </Link>
        </div>
      </section>

      <section className="grid gap-3 sm:grid-cols-2" aria-label="Start a trip">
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
          tone="blue"
        />
      </section>

      <section aria-labelledby="upcoming" className="space-y-4">
        <h2 id="upcoming" className="border-b border-line pb-3 text-xl font-semibold">
          Upcoming Rides
        </h2>
        {rides.length === 0 ? (
          <div className="rounded-lg bg-navy p-5 text-on-navy">
            <p className="text-lg font-semibold">No rides posted for the next two days yet.</p>
            <p className="mt-1 text-on-navy-muted">Add your trip and post a ride. Others will see it here.</p>
          </div>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {rides.map((r) => (
              <li key={r.id}>
                <Link
                  href={`/trip/new?dir=${r.direction}&dest=${r.dest.id}&date=${easternDateKey(r.leaveAt)}`}
                  className="group block rounded-lg bg-navy p-5 text-on-navy transition-colors hover:bg-navy-2"
                >
                  <p className="text-sm text-on-navy-muted">
                    <RouteLabel destination={r.dest} direction={r.direction} /> · {formatDate(r.leaveAt)}
                  </p>
                  <RideTime date={r.leaveAt} className="mt-1 block text-4xl font-semibold tracking-[-0.01em]" />
                  <div className="mt-3 flex items-center justify-between gap-3 text-sm">
                    <span className="text-on-navy-muted">
                      {groupSizeLabel(r.count)} · {r.capacity - r.count} {r.capacity - r.count === 1 ? "seat" : "seats"} left
                    </span>
                    <span className="inline-flex items-center gap-1 font-semibold text-amber">
                      Join
                      <ChevronRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
                    </span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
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
  tone: "amber" | "blue";
}) {
  const styles =
    tone === "amber"
      ? { card: "bg-amber text-navy hover:bg-amber-hover", tile: "bg-navy/10", sub: "text-navy/80" }
      : { card: "bg-navy-50 text-navy hover:bg-[#e2e9f7]", tile: "bg-navy/10", sub: "text-navy/75" };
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
