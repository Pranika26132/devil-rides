import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import ConfirmButton from "@/components/ConfirmButton";
import Flash from "@/components/Flash";
import { requireProfile } from "@/lib/auth";
import { getDestination, pickupLabel } from "@/lib/destinations";
import {
  TIER_META,
  TIER_ORDER,
  describeWindow,
  joinConfirmMessage,
  rankRides,
  splitFare,
  wouldConflict,
  type RankedRide,
} from "@/lib/matching";
import { loadCandidateRides, loadRide, memberNames, memberWindows, type RideWithMembers } from "@/lib/rides";
import { formatDate, formatTime, isPastEasternDate } from "@/lib/time";
import type { Trip } from "@/lib/types";
import { expressInterest, joinRide, postRide, withdrawInterest } from "./actions";

export const metadata: Metadata = { title: "Rides" };

type Ranked = RankedRide<RideWithMembers & { leaveAt: Date }>;

export default async function RidesPage({ searchParams }: PageProps<"/rides">) {
  const sp = await searchParams;
  const tripId = typeof sp.trip === "string" ? sp.trip : "";
  const back = `/rides?trip=${tripId}`;
  const { supabase, user, profile } = await requireProfile(back);

  if (!/^[0-9a-f-]{36}$/i.test(tripId)) redirect("/my");
  const { data: trip } = await supabase.from("trips").select("*").eq("id", tripId).maybeSingle<Trip>();
  if (!trip) redirect("/my?error=" + encodeURIComponent("Trip not found."));

  const dest = getDestination(trip.destination);
  const departure = new Date(trip.departure_at);
  const window = { earliest: new Date(trip.earliest_leave), latest: new Date(trip.latest_leave) };

  if (!dest || isPastEasternDate(departure)) {
    return (
      <div className="card space-y-4">
        <p>This trip has already passed.</p>
        <Link href="/trip/new" className="btn-primary w-full">
          Add a new trip
        </Link>
      </div>
    );
  }

  const [rides, { data: myInterest }, { data: myMembership }] = await Promise.all([
    loadCandidateRides(supabase, trip.destination, departure),
    supabase.from("ride_interest").select("ride_id").eq("user_id", user.id),
    supabase.from("ride_members").select("ride_id").eq("trip_id", trip.id).maybeSingle<{ ride_id: string }>(),
  ]);
  const interested = new Set((myInterest ?? []).map((r) => r.ride_id as string));

  const myRide = myMembership
    ? (rides.find((r) => r.id === myMembership.ride_id) ?? (await loadRide(supabase, myMembership.ride_id)))
    : null;
  // A ride I'm in with a different trip still counts as "mine" for display.
  const others = rides.filter((r) => r.id !== myRide?.id && !r.members.some((m) => m.user_id === user.id));

  const ranked: Ranked[] = rankRides(
    others.map((r) => ({ ...r, leaveAt: new Date(r.leave_at) })),
    {
      window,
      departure,
      driveMinutes: dest.driveMinutes,
      minArrivalBeforeDepartureMinutes: dest.minArrivalBeforeDepartureMinutes,
      departureNoun: dest.departureNoun,
    },
  );
  const anyFits = ranked.some((r) => r.tier === "fits");
  const me = { userId: user.id, name: profile.first_name, ...window };

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm font-semibold text-duke">
          {dest.name} · {formatDate(departure)}
        </p>
        <h1 className="mt-1 text-2xl font-extrabold text-duke-navy">{describeWindow(window)}</h1>
        <p className="mt-1 text-sm text-muted">
          {formatTime(departure)} {dest.departureNoun} · pickup at {pickupLabel(trip.pickup_spot, trip.pickup_note)}
        </p>
      </div>

      <Flash sp={sp} />

      {myRide && (
        <Link href={`/rides/${myRide.id}`} className="card block border-duke bg-duke-50">
          <p className="text-sm font-semibold text-duke">You&apos;re in a ride for this trip</p>
          <p className="mt-1 text-lg font-bold text-duke-navy">
            Leaves {formatTime(new Date(myRide.leave_at))} · {myRide.members.length}/{myRide.capacity} people
          </p>
          <p className="mt-1 text-sm text-duke">Open ride page →</p>
        </Link>
      )}

      {!myRide && !anyFits && <PostRideCard tripId={trip.id} back={back} prominent />}

      {ranked.length === 0 ? (
        <div className="card text-center">
          <p className="text-lg font-semibold">No rides yet for this trip.</p>
          <p className="mt-1 text-sm text-muted">
            Post yours so other students heading to {dest.shortName} can find you. You&apos;ll show up for everyone
            leaving around the same time.
          </p>
        </div>
      ) : (
        TIER_ORDER.map((tier) => {
          const group = ranked.filter((r) => r.tier === tier);
          if (group.length === 0) return null;
          return (
            <section key={tier} className="space-y-3">
              <h2 className="text-sm font-bold uppercase tracking-wide text-muted">
                {TIER_META[tier].emoji} {TIER_META[tier].title}
              </h2>
              {group.map((r) => (
                <RideCard
                  key={r.ride.id}
                  r={r}
                  tripId={trip.id}
                  back={back}
                  inOtherRide={!!myRide}
                  interested={interested.has(r.ride.id)}
                  conflict={wouldConflict(memberWindows(r.ride), me)}
                  fare={dest.fare.maxTotal}
                  noun={dest.departureNoun}
                />
              ))}
            </section>
          );
        })
      )}

      {!myRide && anyFits && <PostRideCard tripId={trip.id} back={back} />}
    </div>
  );
}

function RideCard({
  r,
  tripId,
  back,
  inOtherRide,
  interested,
  conflict,
  fare,
  noun,
}: {
  r: Ranked;
  tripId: string;
  back: string;
  inOtherRide: boolean;
  interested: boolean;
  conflict: boolean;
  fare: number;
  noun: string;
}) {
  const ride = r.ride;
  const count = ride.members.length;
  const full = count >= ride.capacity;
  const seatsLeft = ride.capacity - count;
  let confirm = joinConfirmMessage(r, noun);
  if (conflict) {
    confirm = `${confirm ? confirm.replace(/ Join anyway\?$/, "") + " " : ""}Your times don't overlap with everyone already in this ride, so the group will need to work out a time. Join anyway?`;
  }
  if (inOtherRide) confirm = `${confirm ? confirm.replace(/ Join anyway\?$/, "") + " " : ""}You'll leave the ride you're in now. Continue?`;

  const tone =
    r.tier === "fits"
      ? "border-emerald-200"
      : r.tier === "close"
        ? "border-amber-300 bg-amber-50/40"
        : "border-line";

  return (
    <div className={`card space-y-3 ${tone}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-2xl font-extrabold text-duke-navy">{formatTime(ride.leaveAt)}</p>
          <p className="text-sm text-muted">from {pickupLabel(ride.pickup_spot, ride.pickup_note)}</p>
        </div>
        <div className="text-right text-sm">
          <p className="font-semibold">
            {count}/{ride.capacity} {ride.capacity === 6 ? "(XL)" : ""}
          </p>
          <p className="text-muted">{full ? "Full" : `${seatsLeft} seat${seatsLeft === 1 ? "" : "s"} left`}</p>
        </div>
      </div>
      <p className={`text-sm font-medium ${r.tier === "close" ? "text-amber-800" : r.tier === "fits" ? "text-emerald-700" : "text-ink"}`}>
        {r.tier === "close" && "⚠️ "}
        {r.label}
      </p>
      <p className="text-sm">
        <span className="text-muted">Going:</span> {memberNames(ride)}
        {!full && <span className="text-muted"> · you&apos;d pay ≈ ${splitFare(fare, count + 1)}</span>}
      </p>
      {conflict && (
        <p className="text-xs text-amber-800">Heads up: your window doesn&apos;t overlap with everyone already in this ride.</p>
      )}

      {!full && (
        <div className="flex gap-2">
          <form action={joinRide} className="flex-1">
            <input type="hidden" name="ride_id" value={ride.id} />
            <input type="hidden" name="trip_id" value={tripId} />
            <input type="hidden" name="back" value={back} />
            {inOtherRide && <input type="hidden" name="leave_current" value="1" />}
            <ConfirmButton
              className={r.tier === "fits" ? "btn-primary w-full" : "btn-secondary w-full"}
              message={confirm ?? undefined}
              pendingText="Joining…"
            >
              Join
            </ConfirmButton>
          </form>
          {r.tier !== "fits" && (
            <form action={interested ? withdrawInterest : expressInterest} className="flex-1">
              <input type="hidden" name="ride_id" value={ride.id} />
              <input type="hidden" name="trip_id" value={tripId} />
              <input type="hidden" name="back" value={back} />
              <ConfirmButton className="btn-ghost w-full border border-duke-100" pendingText="…">
                {interested ? "✓ Interested" : "I'm interested"}
              </ConfirmButton>
            </form>
          )}
        </div>
      )}
    </div>
  );
}

function PostRideCard({ tripId, back, prominent = false }: { tripId: string; back: string; prominent?: boolean }) {
  return (
    <form action={postRide} className={`card space-y-3 ${prominent ? "border-duke" : ""}`}>
      <input type="hidden" name="trip_id" value={tripId} />
      <input type="hidden" name="back" value={back} />
      <div>
        <p className="font-bold text-duke-navy">{prominent ? "Nothing fits your window yet" : "Don't see a good fit?"}</p>
        <p className="text-sm text-muted">Post your own ride and others can join you. We&apos;ll set it to the latest time that works for you.</p>
      </div>
      <fieldset className="grid grid-cols-2 gap-2">
        <legend className="sr-only">Car size</legend>
        <label className="chip">
          <input type="radio" name="capacity" value="4" defaultChecked className="sr-only" />
          Regular (4)
        </label>
        <label className="chip">
          <input type="radio" name="capacity" value="6" className="sr-only" />
          XL (6)
        </label>
      </fieldset>
      <ConfirmButton className="btn-primary w-full" pendingText="Posting…">
        Post my ride
      </ConfirmButton>
    </form>
  );
}
