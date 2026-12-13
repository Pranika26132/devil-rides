import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { RideTime, RouteLabel } from "@/components/ride-bits";
import ConfirmButton from "@/components/ConfirmButton";
import FareEstimate from "@/components/FareEstimate";
import Flash from "@/components/Flash";
import PriceButtons from "@/components/PriceButtons";
import ReportForm from "@/components/ReportForm";
import { NameWithBadge } from "@/components/VerifiedBadge";
import { instagramUrl } from "@/lib/contacts";
import { requireProfile } from "@/lib/auth";
import { getDestination } from "@/lib/destinations";
import { groupWindow } from "@/lib/matching";
import { groupSizeLabel, loadRide, memberWindows, nextJoinNeedsXl } from "@/lib/rides";
import { formatDate, isPastEasternDate } from "@/lib/time";
import { type ContactMethod, type Trip } from "@/lib/types";
import { joinRide, leaveRide } from "../actions";

export const metadata: Metadata = { title: "Ride" };

const CONTACT = "inline-flex min-h-9 max-w-full items-center truncate text-navy hover:underline";

export default async function RidePage({ params, searchParams }: PageProps<"/rides/[id]">) {
  const { id } = await params;
  const sp = await searchParams;
  const back = `/rides/${id}`;
  const { supabase, user, profile: me } = await requireProfile(back);

  const ride = await loadRide(supabase, id);
  if (!ride) notFound();

  const dest = getDestination(ride.destination);
  const direction = ride.direction;
  const leaveAt = new Date(ride.leave_at);
  const isMember = ride.members.some((m) => m.user_id === user.id);
  const expired = isPastEasternDate(leaveAt);
  const count = ride.members.length;
  const full = count >= ride.capacity;

  const header = (
    <header>
      <p className="text-sm text-muted">
        {dest ? <RouteLabel destination={dest} direction={direction} /> : ride.destination} · {formatDate(leaveAt)}
        {expired && " · Past"}
      </p>
      <h1 className="title mt-1">
        Leaves <RideTime date={leaveAt} />
      </h1>
      <p className="mt-0.5 text-[15px] text-muted">
        {groupSizeLabel(count)}
        {full && !expired && " · Full"}
        {isMember && <span className="text-navy"> · You&apos;re in</span>}
      </p>
    </header>
  );

  // ── Not in this ride: summary + join ───────────────────────────────────────
  if (!isMember) {
    const span = 24 * 3600_000;
    const { data: myTrips } = await supabase
      .from("trips")
      .select("*")
      .eq("destination", ride.destination)
      .eq("direction", direction)
      .gt("departure_at", direction === "from" ? new Date(leaveAt.getTime() - span).toISOString() : ride.leave_at)
      .lte("departure_at", direction === "from" ? ride.leave_at : new Date(leaveAt.getTime() + span).toISOString())
      .order("departure_at")
      .returns<Trip[]>();
    const trip = myTrips?.[0];
    return (
      <div className="space-y-5">
        {header}
        <Flash sp={sp} />
        <section className="space-y-2 border-t border-line pt-4">
          <h2 className="font-medium">Who&apos;s going</h2>
          <ul className="space-y-2">
            {ride.members.map((m) => (
              <li key={m.user_id}>
                <NameWithBadge name={m.profile?.first_name ?? "Someone"} verified={!!m.profile?.verified} />
              </li>
            ))}
          </ul>
          {!me.verified && (
            <p className="text-sm text-muted">
              Contact info appears once you join.{" "}
              <Link href={`/verify?next=${encodeURIComponent(back)}`} className="text-navy underline">
                Verify your Duke email
              </Link>{" "}
              so riders know you&apos;re a Duke student.
            </p>
          )}
        </section>
        {dest && (
          <section className="border-t border-line pt-4">
            <FareEstimate destination={dest} people={count + 1} capacity={ride.capacity} direction={direction} />
          </section>
        )}
        {!full && !expired ? (
          trip ? (
            <form action={joinRide}>
              <input type="hidden" name="ride_id" value={ride.id} />
              <input type="hidden" name="trip_id" value={trip.id} />
              <input type="hidden" name="back" value={back} />
              <input type="hidden" name="leave_current" value="1" />
              <ConfirmButton
                className="btn-primary w-full text-lg"
                message={nextJoinNeedsXl(count) ? `You'd be person #${count + 1}, so the group will need an XL (a bigger car that costs a bit more). Join anyway?` : undefined}
                pendingText="Joining…"
              >
                Join this ride
              </ConfirmButton>
            </form>
          ) : (
            <Link href={direction === "from" ? "/trip/new?dir=from" : "/trip/new?dir=to"} className="btn-primary w-full">
              Add your trip to join
            </Link>
          )
        ) : (
          <p className="notice">{expired ? "This ride has already left." : "This ride is full."}</p>
        )}
        <ReportForm rideId={ride.id} back={back} label="Report this ride" />
      </div>
    );
  }

  // ── Member view ────────────────────────────────────────────────────────────
  const { data: contacts } = await supabase
    .from("contact_methods")
    .select("user_id, kind, value, shared")
    .in("user_id", ride.members.map((m) => m.user_id))
    .in("kind", ["phone", "duke_email", "instagram"])
    .returns<ContactMethod[]>();
  const contactFor = (uid: string, kind: string) =>
    (contacts ?? []).find((c) => c.user_id === uid && c.kind === kind && (uid !== user.id || c.shared))?.value;

  const group = groupWindow(memberWindows(ride), direction);
  const timesConflict = group && !group.ok;

  return (
    <div className="space-y-5">
      {header}
      <Flash sp={sp} />
      {sp.joined && <p className="notice">You&apos;re in! Text your group to agree on where to meet.</p>}
      {sp.posted && <p className="notice">Your ride is posted. You&apos;ll see people here as they join.</p>}
      {timesConflict && (
        <p className="error">
          Heads up: not everyone&apos;s times overlap. Text the group to agree on a time
          {direction === "to" ? ", and make sure the earliest flight is covered." : "."}
        </p>
      )}

      <section className="space-y-2 border-t border-line pt-4">
        <h2 className="font-medium">Who&apos;s going</h2>
        <ul className="divide-y divide-line">
          {ride.members.map((m) => {
            const phone = contactFor(m.user_id, "phone");
            const email = contactFor(m.user_id, "duke_email");
            const instagram = contactFor(m.user_id, "instagram");
            const mine = m.user_id === user.id;
            const hidden = !mine && !me.verified && !!m.profile?.contacts_verified_only;
            return (
              <li key={m.user_id} className="py-3 first:pt-0 last:pb-0">
                <p className="font-medium">
                  <NameWithBadge
                    name={m.profile?.first_name ?? "Someone"}
                    verified={!!m.profile?.verified}
                    suffix={mine && <span className="font-normal text-muted"> (you)</span>}
                  />
                </p>
                <div className="flex flex-wrap gap-x-4 text-[15px]">
                  {phone && (
                    <a href={`sms:${phone.replace(/[^\d+]/g, "")}`} className={CONTACT}>
                      Text {phone}
                    </a>
                  )}
                  {email && (
                    <a href={`mailto:${email}`} className={CONTACT}>
                      {email}
                    </a>
                  )}
                  {instagram && (
                    <a href={instagramUrl(instagram)} target="_blank" rel="noopener noreferrer" className={CONTACT}>
                      Instagram {instagram}
                    </a>
                  )}
                  {hidden && (
                    <span className="text-muted">
                      Shares contact info with verified Duke students only.{" "}
                      <Link href={`/verify?next=${encodeURIComponent(back)}`} className="text-navy underline">
                        Verify to see it
                      </Link>
                    </span>
                  )}
                  {mine && !phone && !instagram && (
                    <Link href={`/profile?next=${encodeURIComponent(back)}`} className="text-navy underline">
                      Add your phone so they can text you
                    </Link>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      {dest && (
        <section className="space-y-3 border-t border-line pt-4">
          <FareEstimate destination={dest} people={count} capacity={ride.capacity} direction={direction} />
          <PriceButtons destination={dest} direction={direction} />
        </section>
      )}

      <form action={leaveRide}>
        <input type="hidden" name="ride_id" value={ride.id} />
        <input type="hidden" name="back" value={back} />
        <ConfirmButton
          className="btn-danger w-full"
          message={count === 1 ? "Leave this ride? It will be removed since you're the only one in it." : "Leave this ride?"}
          pendingText="Leaving…"
        >
          Leave ride
        </ConfirmButton>
      </form>

      <ReportForm rideId={ride.id} back={back} label="Report a problem with this ride" />
    </div>
  );
}
