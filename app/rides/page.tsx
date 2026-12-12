import type { Metadata } from "next";
import Link from "next/link";
import ConfirmButton from "@/components/ConfirmButton";
import Flash from "@/components/Flash";
import { getSessionUser } from "@/lib/auth";
import { getDestination, type Direction } from "@/lib/destinations";
import {
  TIER_ORDER,
  describeWindow,
  joinConfirmMessage,
  rankRides,
  splitFare,
  tierMeta,
  wouldConflict,
  type RankedRide,
} from "@/lib/matching";
import { friendlyDbError, loadCandidateRides, loadPublicRides, loadRide, memberNames, memberWindows, type RideWithMembers } from "@/lib/rides";
import { formatDate, formatTime } from "@/lib/time";
import { paramsToTrip, parseTrip, tripToParams } from "@/lib/trip";
import { expressInterest, joinRide, postRide, withdrawInterest } from "./actions";

export const metadata: Metadata = { title: "Rides" };

type Ranked = RankedRide<RideWithMembers & { leaveAt: Date }>;

export default async function RidesPage({ searchParams }: PageProps<"/rides">) {
  const sp = await searchParams;
  const fields = paramsToTrip(sp);
  const parsed = fields ? parseTrip(fields) : null;

  if (!fields || !parsed || !parsed.ok) {
    return (
      <div className="card space-y-4">
        <p className="font-semibold">{parsed && !parsed.ok ? parsed.error : "Tell us about your trip first."}</p>
        <Link href="/trip/new" className="btn-primary w-full">
          Add your trip
        </Link>
      </div>
    );
  }

  const dest = getDestination(fields.destination)!;
  const { departure, window } = parsed;
  const tripQuery = tripToParams(fields);
  const back = `/rides?${tripQuery}`;
  const { supabase, user } = await getSessionUser();

  // Signed in: names and your own ride status. Signed out: times and seat counts.
  let rides: RideWithMembers[];
  let myRide: RideWithMembers | null = null;
  let interested = new Set<string>();
  let myName = "You";
  try {
  if (user) {
    const [list, { data: myInterest }, { data: profile }, { data: savedTrip }] = await Promise.all([
      loadCandidateRides(supabase, fields.destination, departure, fields.direction),
      supabase.from("ride_interest").select("ride_id").eq("user_id", user.id),
      supabase.from("profiles").select("first_name").eq("id", user.id).maybeSingle<{ first_name: string }>(),
      supabase
        .from("trips")
        .select("id")
        .eq("user_id", user.id)
        .eq("destination", fields.destination)
        .eq("direction", fields.direction)
        .eq("departure_at", departure.toISOString())
        .limit(1)
        .maybeSingle<{ id: string }>(),
    ]);
    rides = list;
    interested = new Set((myInterest ?? []).map((r) => r.ride_id as string));
    myName = profile?.first_name ?? "You";
    myRide = rides.find((r) => r.members.some((m) => m.user_id === user.id)) ?? null;
    if (!myRide && savedTrip) {
      const { data: m } = await supabase
        .from("ride_members")
        .select("ride_id")
        .eq("trip_id", savedTrip.id)
        .maybeSingle<{ ride_id: string }>();
      if (m) myRide = await loadRide(supabase, m.ride_id);
    }
  } else {
    rides = await loadPublicRides(supabase, fields.destination, departure, fields.direction);
  }
  } catch (e) {
    return <p className="error">{friendlyDbError(e instanceof Error ? e.message : String(e))}</p>;
  }

  const others = rides.filter((r) => r.id !== myRide?.id);
  const ranked: Ranked[] = rankRides(
    others.map((r) => ({ ...r, leaveAt: new Date(r.leave_at) })),
    {
      window,
      departure,
      driveMinutes: dest.driveMinutes,
      minArrivalBeforeDepartureMinutes: dest.minArrivalBeforeDepartureMinutes,
      minReadyAfterArrivalMinutes: dest.minReadyAfterArrivalMinutes,
      direction: fields.direction,
      departureNoun: dest.departureNoun,
    },
  );
  const anyFits = ranked.some((r) => r.tier === "fits");
  const me = { userId: user?.id ?? "me", name: myName, ...window };
  const direction = fields.direction;
  const routeLabel = direction === "from" ? `${dest.name} → Duke` : `Duke → ${dest.name}`;
  const timeLabel =
    direction === "from"
      ? `${dest.departureNoun[0].toUpperCase()}${dest.departureNoun.slice(1)} ${dest.kind === "airport" ? "lands" : "arrives"} ${formatTime(departure)}`
      : `${formatTime(departure)} ${dest.departureNoun}`;
  const leavesFrom = direction === "from" ? `leaves ${dest.shortName}` : "leaves campus";

  // Coming back from sign-in: finish what they tapped.
  const intent = typeof sp.intent === "string" ? sp.intent : null;
  const intentRide = typeof sp.ride === "string" ? ranked.find((r) => r.ride.id === sp.ride) : undefined;

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm font-semibold text-duke">
          {routeLabel} · {formatDate(departure)}
        </p>
        <h1 className="mt-1 text-2xl font-extrabold text-duke-navy">{describeWindow(window, direction, dest.placePhrase)}</h1>
        <p className="mt-1 text-sm text-muted">
          {timeLabel} ·{" "}
          <Link href={direction === "from" ? "/trip/new?dir=from" : "/trip/new"} className="text-duke underline-offset-2 hover:underline">
            change
          </Link>
        </p>
      </div>

      <Flash sp={sp} />

      {user && (intent === "join" || intent === "interest") && intentRide && !myRide && (
        <div className="card space-y-3 border-duke bg-duke-50">
          <p className="font-bold text-duke-navy">
            You&apos;re signed in. {intent === "join" ? "Finish joining" : "Tell the organizer you're interested in"} the{" "}
            {formatTime(intentRide.ride.leaveAt)} ride?
          </p>
          <RideActions
            r={intentRide}
            tripQuery={tripQuery}
            back={back}
            inOtherRide={false}
            interested={false}
            conflict={wouldConflict(memberWindows(intentRide.ride), me)}
            noun={dest.departureNoun}
            direction={direction}
            leavesFrom={leavesFrom}
            only={intent}
          />
        </div>
      )}
      {user && (intent === "post" || intent === "post-xl") && !myRide && (
        <PostRideCard tripQuery={tripQuery} back={back} direction={direction} prominent defaultXl={intent === "post-xl"} finishing />
      )}

      {myRide && (
        <Link href={`/rides/${myRide.id}`} className="card block border-duke bg-duke-50">
          <p className="text-sm font-semibold text-duke">You&apos;re in a ride for this trip</p>
          <p className="mt-1 text-lg font-bold text-duke-navy">
            Leaves {formatTime(new Date(myRide.leave_at))} · {myRide.members.length}/{myRide.capacity} people
          </p>
          <p className="mt-1 text-sm text-duke">Open ride page →</p>
        </Link>
      )}

      {!user && (
        <p className="notice">
          You can look around without signing in. You&apos;ll confirm your Duke email when you join or post a ride.
        </p>
      )}

      {!myRide && !anyFits && !intent && <PostRideCard tripQuery={tripQuery} back={back} direction={direction} prominent />}

      {ranked.length === 0 ? (
        <div className="card text-center">
          <p className="text-lg font-semibold">No rides yet for this trip.</p>
          <p className="mt-1 text-sm text-muted">
            Post yours so other students {direction === "from" ? `coming back from ${dest.shortName}` : `heading to ${dest.shortName}`}{" "}
            can find you. You&apos;ll show up for everyone leaving around the same time.
          </p>
        </div>
      ) : (
        TIER_ORDER.map((tier) => {
          const group = ranked.filter((r) => r.tier === tier);
          if (group.length === 0) return null;
          return (
            <section key={tier} className="space-y-3">
              <h2 className="text-sm font-bold uppercase tracking-wide text-muted">
                {tierMeta(tier, direction).emoji} {tierMeta(tier, direction).title}
              </h2>
              {group.map((r) => (
                <RideCard
                  key={r.ride.id}
                  r={r}
                  tripQuery={tripQuery}
                  back={back}
                  inOtherRide={!!myRide}
                  interested={interested.has(r.ride.id)}
                  conflict={wouldConflict(memberWindows(r.ride), me)}
                  fare={dest.fare.maxTotal}
                  noun={dest.departureNoun}
                  direction={direction}
                  leavesFrom={leavesFrom}
                />
              ))}
            </section>
          );
        })
      )}

      {!myRide && anyFits && !intent && <PostRideCard tripQuery={tripQuery} back={back} direction={direction} />}
    </div>
  );
}

interface ActionProps {
  r: Ranked;
  tripQuery: string;
  back: string;
  inOtherRide: boolean;
  interested: boolean;
  conflict: boolean;
  noun: string;
  direction: Direction;
  leavesFrom: string;
  only?: "join" | "interest";
}

function RideActions({ r, tripQuery, back, inOtherRide, interested, conflict, noun, direction, only }: ActionProps) {
  const ride = r.ride;
  const strip = (s: string | null) => (s ? s.replace(/ Join anyway\?$/, "") + " " : "");
  let confirm = joinConfirmMessage(r, noun, direction);
  if (conflict) {
    confirm = `${strip(confirm)}Your times don't overlap with everyone already in this ride, so the group will need to work out a time. Join anyway?`;
  }
  if (inOtherRide) confirm = `${strip(confirm)}You'll leave the ride you're in now. Continue?`;

  return (
    <div className="flex gap-2">
      {only !== "interest" && (
        <form action={joinRide} className="flex-1">
          <input type="hidden" name="ride_id" value={ride.id} />
          <input type="hidden" name="trip" value={tripQuery} />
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
      )}
      {only !== "join" && r.tier !== "fits" && (
        <form action={interested ? withdrawInterest : expressInterest} className="flex-1">
          <input type="hidden" name="ride_id" value={ride.id} />
          <input type="hidden" name="trip" value={tripQuery} />
          <input type="hidden" name="back" value={back} />
          <ConfirmButton className="btn-ghost w-full border border-duke-100" pendingText="…">
            {interested ? "✓ Interested" : "I'm interested"}
          </ConfirmButton>
        </form>
      )}
    </div>
  );
}

function RideCard(props: Omit<ActionProps, "only"> & { fare: number }) {
  const { r, fare } = props;
  const ride = r.ride;
  const count = ride.members.length;
  const full = count >= ride.capacity;
  const seatsLeft = ride.capacity - count;

  const tone =
    r.tier === "fits" ? "border-emerald-200" : r.tier === "close" ? "border-amber-300 bg-amber-50/40" : "border-line";

  return (
    <div className={`card space-y-3 ${tone}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-2xl font-extrabold text-duke-navy">{formatTime(ride.leaveAt)}</p>
          <p className="text-sm text-muted">{props.leavesFrom}</p>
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
      {props.conflict && (
        <p className="text-xs text-amber-800">Heads up: your window doesn&apos;t overlap with everyone already in this ride.</p>
      )}
      {!full && <RideActions {...props} />}
    </div>
  );
}

function PostRideCard({
  tripQuery,
  back,
  direction,
  prominent = false,
  defaultXl = false,
  finishing = false,
}: {
  tripQuery: string;
  back: string;
  direction: Direction;
  prominent?: boolean;
  defaultXl?: boolean;
  finishing?: boolean;
}) {
  return (
    <form action={postRide} className={`card space-y-3 ${prominent ? "border-duke" : ""} ${finishing ? "bg-duke-50" : ""}`}>
      <input type="hidden" name="trip" value={tripQuery} />
      <input type="hidden" name="back" value={back} />
      <div>
        <p className="font-bold text-duke-navy">
          {finishing ? "You're signed in. Finish posting your ride?" : prominent ? "Nothing fits your window yet" : "Don't see a good fit?"}
        </p>
        <p className="text-sm text-muted">
          Post your own ride and others can join you.{" "}
          {direction === "from"
            ? "We'll set it to when you're ready to leave."
            : "We'll set it to the latest time that works for you."}
        </p>
      </div>
      <fieldset className="grid grid-cols-2 gap-2">
        <legend className="sr-only">Car size</legend>
        <label className="chip">
          <input type="radio" name="capacity" value="4" defaultChecked={!defaultXl} className="sr-only" />
          Regular (4)
        </label>
        <label className="chip">
          <input type="radio" name="capacity" value="6" defaultChecked={defaultXl} className="sr-only" />
          XL (6)
        </label>
      </fieldset>
      <ConfirmButton className="btn-primary w-full" pendingText="Posting…">
        Post my ride
      </ConfirmButton>
    </form>
  );
}
