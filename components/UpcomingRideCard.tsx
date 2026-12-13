import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { RideTime, RouteLabel } from "@/components/ride-bits";
import { NameWithBadge } from "@/components/VerifiedBadge";
import { riderBadges, riderNames, type UpcomingRide } from "@/lib/upcoming";
import { easternDateKey, formatDate } from "@/lib/time";

/** One ride on the public lists. Never shows contact info or last names. */
export default function UpcomingRideCard({ ride, showDate = true }: { ride: UpcomingRide; showDate?: boolean }) {
  const left = Math.max(0, ride.capacity - ride.count);
  const full = left === 0;
  const badges = riderBadges(ride);
  return (
    <Link
      href={`/trip/new?dir=${ride.direction}&dest=${ride.dest.id}&date=${easternDateKey(ride.leaveAt)}`}
      className="group block rounded-lg bg-navy p-5 text-on-navy transition-colors hover:bg-navy-2"
    >
      <p className="text-sm text-on-navy-muted">
        <RouteLabel destination={ride.dest} direction={ride.direction} />
        {showDate && <> · {formatDate(ride.leaveAt)}</>}
      </p>
      <RideTime date={ride.leaveAt} className="mt-1 block text-4xl font-semibold tracking-[-0.01em]" />
      {badges ? (
        <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5 text-[15px]">
          {badges.riders.map((r, i) => (
            <li key={i}>
              <NameWithBadge name={r.name} verified={r.verified} onNavy />
            </li>
          ))}
          {badges.more > 0 && <li className="self-center text-on-navy-muted">+{badges.more} more</li>}
        </ul>
      ) : (
        <p className="mt-2 truncate text-[15px]">{riderNames(ride)}</p>
      )}
      <div className="mt-1 flex items-center justify-between gap-3 text-sm">
        <span className="text-on-navy-muted">{full ? "Full" : `${left} ${left === 1 ? "seat" : "seats"} left`}</span>
        {!full && (
          <span className="inline-flex items-center gap-1 font-semibold text-amber">
            Join
            <ChevronRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
          </span>
        )}
      </div>
    </Link>
  );
}
