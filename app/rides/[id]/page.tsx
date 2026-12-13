import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Mail, MessageSquareText } from "lucide-react";
import { BoardTime, RouteCode, StatusChip } from "@/components/board";
import ConfirmButton from "@/components/ConfirmButton";
import FareEstimate from "@/components/FareEstimate";
import Flash from "@/components/Flash";
import PriceButtons from "@/components/PriceButtons";
import ReportForm from "@/components/ReportForm";
import { requireProfile } from "@/lib/auth";
import { getDestination } from "@/lib/destinations";
import { groupWindow } from "@/lib/matching";
import { groupSizeLabel, loadRide, memberWindows, nextJoinNeedsXl } from "@/lib/rides";
import { formatDate, isPastEasternDate } from "@/lib/time";
import { type ContactMethod, type Trip } from "@/lib/types";
import { joinRide, leaveRide } from "../actions";

export const metadata: Metadata = { title: "Ride" };

const CONTACT =
  "inline-flex min-h-10 max-w-full items-center gap-2 rounded-[8px] border border-navy/20 px-3 font-semibold text-navy transition-colors hover:border-navy/40 hover:bg-navy/5";

export default async function RidePage({ params, searchParams }: PageProps<"/rides/[id]">) {
  const { id } = await params;
  const sp = await searchParams;
  const back = `/rides/${id}`;
  const { supabase, user } = await requireProfile(back);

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
    <section className="board px-4 pt-3 pb-4" aria-label="Ride">
      <div className="flex items-center justify-between gap-3 border-b border-navy-line pb-3">
        {dest ? (
          <RouteCode destination={dest} direction={direction} className="text-sm text-amber" />
        ) : (
          <span className="data text-sm text-amber">{ride.destination.toUpperCase()}</span>
        )}
        <span className="data text-xs text-board-muted">{formatDate(leaveAt).toUpperCase()}</span>
      </div>
      <div className="flex items-end justify-between gap-3 pt-4">
        <div>
          <p className="data text-[0.7rem] tracking-[0.12em] text-board-muted">LEAVES</p>
          <h1>
            <BoardTime date={leaveAt} className="text-[2.6rem] leading-none" />
          </h1>
        </div>
        <div className="space-y-1.5 pb-1 text-right">
          {expired ? <StatusChip tone="far">PAST</StatusChip> : full ? <StatusChip tone="far">FULL</StatusChip> : isMember ? <StatusChip tone="fits">YOU&apos;RE IN</StatusChip> : null}
          <p className="text-xs text-board-muted">{groupSizeLabel(count)}</p>
        </div>
      </div>
    </section>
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
        {dest && (
          <div className="card">
            <FareEstimate destination={dest} people={count + 1} capacity={ride.capacity} direction={direction} />
          </div>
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
    .in("kind", ["phone", "duke_email"])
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

      <div className="card space-y-3">
        <h2 className="font-bold text-navy">Who&apos;s going</h2>
        <ul className="divide-y divide-line">
          {ride.members.map((m) => {
            const phone = contactFor(m.user_id, "phone");
            const email = contactFor(m.user_id, "duke_email");
            const mine = m.user_id === user.id;
            return (
              <li key={m.user_id} className="py-3 first:pt-0 last:pb-0">
                <p className="font-semibold">
                  {m.profile?.first_name ?? "Someone"}
                  {mine && <span className="font-normal text-muted"> (you)</span>}
                </p>
                <div className="mt-1 flex flex-wrap gap-2 text-sm">
                  {phone && (
                    <a href={`sms:${phone.replace(/[^\d+]/g, "")}`} className={CONTACT}>
                      <MessageSquareText className="size-4 shrink-0" strokeWidth={2} aria-hidden />
                      <span className="data">{phone}</span>
                    </a>
                  )}
                  {email && (
                    <a href={`mailto:${email}`} className={CONTACT}>
                      <Mail className="size-4 shrink-0" strokeWidth={2} aria-hidden />
                      <span className="truncate">{email}</span>
                    </a>
                  )}
                  {mine && !phone && (
                    <Link href={`/profile?next=${encodeURIComponent(back)}`} className="font-semibold text-amber-ink underline">
                      Add your phone so they can text you
                    </Link>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      {dest && (
        <div className="card space-y-3">
          <FareEstimate destination={dest} people={count} capacity={ride.capacity} direction={direction} />
          <PriceButtons destination={dest} direction={direction} />
        </div>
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
