import Link from "next/link";
import { ChevronRight, PlaneLanding, PlaneTakeoff } from "lucide-react";
import { BoardTime, RouteCode } from "@/components/board";
import { APP_NAME } from "@/lib/config";
import { PUBLIC_COUNTER_MIN } from "@/lib/constants";
import { DESTINATIONS, getDestination, type Destination } from "@/lib/destinations";
import { groupSizeLabel } from "@/lib/rides";
import { formatDate } from "@/lib/time";
import { createClient } from "@/lib/supabase/server";

type BoardRide = { id: string; leaveAt: Date; count: number; dest: Destination };

/** Real upcoming rides leaving Duke in the next two days, for the front board. */
async function loadFrontBoard(): Promise<{ rides: BoardRide[]; count: number | null }> {
  try {
    const supabase = await createClient();
    const now = new Date();
    const until = new Date(now.getTime() + 48 * 3600_000);
    const [countRes, ...lists] = await Promise.all([
      supabase.rpc("public_user_count"),
      ...DESTINATIONS.map((d) =>
        supabase.rpc("public_rides", {
          p_destination: d.id,
          p_from: now.toISOString(),
          p_to: until.toISOString(),
          p_direction: "to",
        }),
      ),
    ]);
    const rides = lists
      .flatMap((res, i) =>
        ((res.data ?? []) as { id: string; leave_at: string; member_count: number; capacity: number }[])
          .filter((r) => r.member_count < r.capacity)
          .map((r) => ({ id: r.id, leaveAt: new Date(r.leave_at), count: r.member_count, dest: DESTINATIONS[i] })),
      )
      .sort((a, b) => a.leaveAt.getTime() - b.leaveAt.getTime())
      .slice(0, 5);
    return { rides, count: countRes.error ? null : Number(countRes.data) };
  } catch {
    return { rides: [], count: null };
  }
}

export default async function Home() {
  const { rides, count } = await loadFrontBoard();
  const rdu = getDestination("rdu")!;
  return (
    <div className="space-y-8">
      <section className="pt-2">
        <h1 className="text-[2.5rem] font-extrabold leading-[1.02] tracking-[-0.025em] text-navy [font-stretch:110%] text-balance">
          Split your ride to RDU.
        </h1>
        <p className="mt-3 max-w-[34ch] text-lg leading-snug text-muted">
          Find Duke students leaving when you are. Up to <span className="data text-ink">~${rdu.fare.maxTotal}</span>{" "}
          alone, about <span className="data text-ink">${Math.round(rdu.fare.maxTotal / 4)}</span> each with four.
        </p>
      </section>

      <section className="space-y-3" aria-label="Start">
        <StartLink href="/trip/new?dir=to" icon={<PlaneTakeoff className="size-6" strokeWidth={1.9} />} title="Leaving Duke" sub="To RDU, Amtrak or the bus station" primary />
        <StartLink href="/trip/new?dir=from" icon={<PlaneLanding className="size-6" strokeWidth={1.9} />} title="Back to Duke" sub="From RDU, Amtrak or the bus station" />
      </section>

      <section className="board" aria-labelledby="front-board">
        <div className="flex items-center justify-between border-b border-navy-line px-4 py-3">
          <h2 id="front-board" className="data text-xs font-semibold tracking-[0.12em] text-amber">
            NEXT OUT OF DUKE
          </h2>
          <span className="data text-xs text-board-muted">48 HRS</span>
        </div>
        {rides.length === 0 ? (
          <p className="px-4 py-5 text-sm text-board-muted">
            No rides posted for the next two days yet. Add your trip and you&apos;ll be first on the board.
          </p>
        ) : (
          <ul className="divide-y divide-navy-line">
            {rides.map((r, i) => (
              <li key={r.id} className="board-row grid grid-cols-[6rem_1fr_auto] items-center gap-3 px-4 py-3" style={{ "--i": i } as React.CSSProperties}>
                <BoardTime date={r.leaveAt} className="justify-end text-xl" />
                <span className="min-w-0">
                  <RouteCode destination={r.dest} direction="to" className="text-sm" />
                  <span className="block text-xs text-board-muted">{formatDate(r.leaveAt)}</span>
                </span>
                <span className="text-right text-xs text-board-muted">{groupSizeLabel(r.count)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-2 text-sm text-muted">
        <p>
          Enter your flight or train time, join a ride leaving around then (or post yours), then text your group and
          split the Uber or Lyft.
        </p>
        <p>Duke email required to join. Browsing is open to anyone.</p>
        {count !== null && count >= PUBLIC_COUNTER_MIN && (
          <p className="data text-xs text-ink">
            {count.toLocaleString()} Duke students have used {APP_NAME}
          </p>
        )}
      </section>
    </div>
  );
}

function StartLink({
  href,
  icon,
  title,
  sub,
  primary,
}: {
  href: string;
  icon: React.ReactNode;
  title: string;
  sub: string;
  primary?: boolean;
}) {
  return (
    <Link
      href={href}
      className={`group flex items-center gap-4 rounded-[14px] p-4 transition-[background-color,border-color,transform] duration-150 active:scale-[0.99] ${
        primary ? "bg-amber text-navy hover:bg-amber-hover" : "border border-navy/20 text-navy hover:border-navy/40 hover:bg-navy/5"
      }`}
    >
      <span className={`grid size-11 shrink-0 place-items-center rounded-[10px] ${primary ? "bg-navy/10" : "bg-navy/5"}`} aria-hidden>
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-lg font-bold leading-tight">{title}</span>
        <span className={`block text-sm ${primary ? "text-navy/75" : "text-muted"}`}>{sub}</span>
      </span>
      <ChevronRight className="size-5 shrink-0 transition-transform group-hover:translate-x-0.5" aria-hidden />
    </Link>
  );
}
