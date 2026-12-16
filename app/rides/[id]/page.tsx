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
import { getSessionUser, requireProfile } from "@/lib/auth";
import { getDestination } from "@/lib/destinations";
import { groupWindow } from "@/lib/matching";
import { groupSizeLabel, loadRide, memberWindows, nextJoinNeedsXl, type RideWithMembers } from "@/lib/rides";
import { easternDateKey, easternTimeKey, formatDate, isPastEasternDate } from "@/lib/time";
import { loadPublicRide, riderBadges, type UpcomingRide } from "@/lib/upcoming";
import { type ContactMethod, type Trip } from "@/lib/types";
import { joinRide, leaveRide, updateRideTime } from "../actions";

export const metadata: Metadata = { title: "Ride" };

const CONTACT = "inline-flex min-h-9 max-w-full items-center truncate text-navy hover:underline";

export default async function RidePage({ params, searchParams }: PageProps<"/rides/[id]">) {
  const { id } = await params;
  const sp = await searchParams;
  const back = `/rides/${id}`;
  // Anyone can open a ride (shared links, the homepage list). Joining makes a
  // guest account if needed; contact info is only ever shown to members.
  const { supabase, user } = await getSessionUser();

  let ride: RideWithMembers | null = null;
  let publicRide: UpcomingRide | null = null;
  if (user) ride = await loadRide(supabase, id);
  else publicRide = await loadPublicRide(supabase, id);
  if (!ride && !publicRide) notFound();

  const destinationId = ride?.destination ?? publicRide!.dest.id;
  const dest = getDestination(destinationId);
  const direction = ride?.direction ?? publicRide!.direction;
  const leaveAt = new Date(ride?.leave_at ?? publicRide!.leaveAt);
  const capacity = ride?.capacity ?? publicRide!.capacity;
  const isMember = !!user && !!ride?.members.some((m) => m.user_id === user.id);
  const expired = isPastEasternDate(leaveAt);
  // Only its creator can still open a cancelled ride (RLS); for everyone else it's a 404.
  const cancelled = ride?.status === "cancelled";
  const count = ride?.members.length ?? publicRide!.count;
  const full = count >= capacity;
  const people = ride
    ? ride.members.map((m) => ({ key: m.user_id, name: m.profile?.first_name ?? "Someone", verified: !!m.profile?.verified }))
    : (riderBadges(publicRide!, 99)?.riders ?? []).map((r, i) => ({ key: String(i), ...r }));

  const header = (
    <header>
      <p className="text-sm text-muted">
        {dest ? <RouteLabel destination={dest} direction={direction} /> : destinationId} · {formatDate(leaveAt)}
        {cancelled ? " · Cancelled" : expired && " · Past"}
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

  if (cancelled) {
    return (
      <div className="space-y-5">
        {header}
        <Flash sp={sp} />
        <p className="notice">This ride was cancelled.</p>
      </div>
    );
  }

  // ── Not in this ride: summary + join ───────────────────────────────────────
  if (!isMember || !ride) {
    const { data: me } = user
      ? await supabase.from("profiles").select("verified").eq("id", user.id).maybeSingle<{ verified: boolean }>()
      : { data: null };
    // A saved trip of theirs that this ride could serve: join with it in one tap.
    let trip: Trip | undefined;
    let tripRideId: string | null = null;
    if (user) {
      const span = 24 * 3600_000;
      const { data: myTrips } = await supabase
        .from("trips")
        .select("*")
        .eq("user_id", user.id)
        .eq("destination", destinationId)
        .eq("direction", direction)
        .gt("departure_at", direction === "from" ? new Date(leaveAt.getTime() - span).toISOString() : leaveAt.toISOString())
        .lte("departure_at", direction === "from" ? leaveAt.toISOString() : new Date(leaveAt.getTime() + span).toISOString())
        .order("departure_at")
        .returns<Trip[]>();
      trip = myTrips?.[0];
      if (trip) {
        const { data: m } = await supabase.from("ride_members").select("ride_id").eq("trip_id", trip.id).maybeSingle<{ ride_id: string }>();
        tripRideId = m?.ride_id ?? null;
      }
    }
    const xl = nextJoinNeedsXl(count)
      ? `You'd be person #${count + 1}, so the group will need an XL (a bigger car that costs a bit more).`
      : "";
    const confirm = [xl, tripRideId ? "You'll leave the ride you're in now for this trip." : ""].filter(Boolean).join(" ");
    const noun = dest?.departureNoun ?? "flight";
    return (
      <div className="space-y-5">
        {header}
        <Flash sp={sp} />
        <section className="space-y-2 border-t border-line pt-4">
          <h2 className="font-medium">Who&apos;s going</h2>
          {people.length > 0 ? (
            <ul className="space-y-2">
              {people.map((p) => (
                <li key={p.key}>
                  <NameWithBadge name={p.name} verified={p.verified} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[15px] text-muted">{groupSizeLabel(count)}</p>
          )}
          <p className="text-sm text-muted">
            Contact info appears once you join.
            {user && !me?.verified && (
              <>
                {" "}
                <Link href={`/verify?next=${encodeURIComponent(back)}`} className="text-navy underline">
                  Verify your Duke email
                </Link>{" "}
                so riders know you&apos;re a Duke student.
              </>
            )}
          </p>
        </section>
        {dest && (
          <section className="border-t border-line pt-4">
            <FareEstimate destination={dest} people={count + 1} capacity={capacity} direction={direction} />
          </section>
        )}
        {full || expired ? (
          <p className="notice">{expired ? "This ride has already left." : "This ride is full."}</p>
        ) : trip ? (
          <form action={joinRide}>
            <input type="hidden" name="ride_id" value={id} />
            <input type="hidden" name="trip_id" value={trip.id} />
            <input type="hidden" name="back" value={back} />
            {tripRideId && <input type="hidden" name="leave_current" value="1" />}
            <ConfirmButton className="btn-primary w-full text-lg" message={confirm ? `${confirm} Join anyway?` : undefined} pendingText="Joining…">
              Join this ride
            </ConfirmButton>
          </form>
        ) : (
          <form action={joinRide} className="space-y-3 border-t border-line pt-4">
            <input type="hidden" name="ride_id" value={id} />
            <input type="hidden" name="ride_dest" value={destinationId} />
            <input type="hidden" name="ride_dir" value={direction} />
            <input type="hidden" name="ride_leave_at" value={leaveAt.toISOString()} />
            <input type="hidden" name="back" value={back} />
            <p className="font-medium">
              {direction === "from"
                ? dest?.kind === "airport"
                  ? "When do you land?"
                  : `When does your ${noun} get in?`
                : `When's your ${noun}?`}
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="flight_date" className="label">
                  Date
                </label>
                <input id="flight_date" name="flight_date" type="date" required defaultValue={easternDateKey(leaveAt)} className="field" />
              </div>
              <div>
                <label htmlFor="flight_time" className="label">
                  Time
                </label>
                <input id="flight_time" name="flight_time" type="time" required className="field" />
              </div>
            </div>
            <ConfirmButton className="btn-primary w-full text-lg" message={xl ? `${xl} Join anyway?` : undefined} pendingText="Joining…">
              Join this ride
            </ConfirmButton>
            {!user && <p className="text-center text-sm text-muted">No sign-up needed. You&apos;ll just add your first name and a way to reach you.</p>}
          </form>
        )}
        {user && <ReportForm rideId={id} back={back} label="Report this ride" />}
      </div>
    );
  }

  const me = await requireProfile(back).then((r) => r.profile);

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

      {ride.creator_id === user.id && !expired && (
        <details className="border-t border-line pt-4 text-[15px]">
          <summary className="inline-flex min-h-10 cursor-pointer items-center text-navy select-none hover:underline">Change the time</summary>
          <form action={updateRideTime} className="mt-2 space-y-3">
            <input type="hidden" name="ride_id" value={ride.id} />
            <input type="hidden" name="back" value={back} />
            <input type="hidden" name="date" value={easternDateKey(leaveAt)} />
            <div>
              <label htmlFor="ride_time" className="label">
                Leaves at ({formatDate(leaveAt)})
              </label>
              <input id="ride_time" name="time" type="time" required defaultValue={easternTimeKey(leaveAt)} className="field" />
            </div>
            <ConfirmButton className="btn-secondary w-full text-navy" pendingText="Saving…">
              Save new time
            </ConfirmButton>
          </form>
        </details>
      )}

      <form action={leaveRide}>
        <input type="hidden" name="ride_id" value={ride.id} />
        <input type="hidden" name="back" value={back} />
        {count === 1 && <input type="hidden" name="last" value="1" />}
        <ConfirmButton
          className="btn-danger w-full"
          message={count === 1 ? "Cancel this ride? You're the only one in it." : "Leave this ride? The others keep the ride."}
          pendingText={count === 1 ? "Cancelling…" : "Leaving…"}
        >
          {count === 1 ? "Cancel ride" : "Leave ride"}
        </ConfirmButton>
      </form>

      <ReportForm rideId={ride.id} back={back} label="Report a problem with this ride" />
    </div>
  );
}
