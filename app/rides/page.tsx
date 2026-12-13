import type { Metadata } from "next";
import Link from "next/link";
import { RideTime, RouteLabel, StatusText } from "@/components/ride-bits";
import ConfirmButton from "@/components/ConfirmButton";
import Flash from "@/components/Flash";
import { NameWithBadge } from "@/components/VerifiedBadge";
import { getSessionUser } from "@/lib/auth";
import { getDestination, type Destination, type Direction } from "@/lib/destinations";
import {
  describeWindow,
  joinConfirmMessage,
  rankRides,
  rideStatus,
  splitFare,
  wouldConflict,
  type RankedRide,
} from "@/lib/matching";
import {
  friendlyDbError,
  groupSizeLabel,
  loadCandidateRides,
  loadPublicRides,
  loadRide,
  memberWindows,
  nextJoinNeedsXl,
  type RideWithMembers,
} from "@/lib/rides";
import { easternTimeKey, formatDate, formatTime } from "@/lib/time";
import { paramsToTrip, parseTrip, tripToParams, type TripFields } from "@/lib/trip";
import { joinRide, postRide } from "./actions";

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
  const direction = fields.direction;
  const { departure, window } = parsed;
  const tripQuery = tripToParams(fields);
  const back = `/rides?${tripQuery}`;
  const { supabase, user } = await getSessionUser();

  let rides: RideWithMembers[];
  let myRide: RideWithMembers | null = null;
  try {
    if (user) {
      const [list, { data: savedTrip }] = await Promise.all([
        loadCandidateRides(supabase, fields.destination, departure, direction),
        supabase
          .from("trips")
          .select("id")
          .eq("user_id", user.id)
          .eq("destination", fields.destination)
          .eq("direction", direction)
          .eq("departure_at", departure.toISOString())
          .limit(1)
          .maybeSingle<{ id: string }>(),
      ]);
      rides = list;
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
      rides = await loadPublicRides(supabase, fields.destination, departure, direction);
    }
  } catch (e) {
    return <p className="error">{friendlyDbError(e instanceof Error ? e.message : String(e))}</p>;
  }

  const ranked: Ranked[] = rankRides(
    rides.filter((r) => r.id !== myRide?.id).map((r) => ({ ...r, leaveAt: new Date(r.leave_at) })),
    {
      window,
      departure,
      driveMinutes: dest.driveMinutes,
      minArrivalBeforeDepartureMinutes: dest.minArrivalBeforeDepartureMinutes,
      minReadyAfterArrivalMinutes: dest.minReadyAfterArrivalMinutes,
      direction,
      departureNoun: dest.departureNoun,
    },
  );
  const me = { userId: user?.id ?? "me", name: "You", ...window };

  // Coming back from sign-in: finish what they tapped.
  const intent = typeof sp.intent === "string" ? sp.intent : null;
  const intentRide = intent === "join" && typeof sp.ride === "string" ? ranked.find((r) => r.ride.id === sp.ride) : undefined;

  return (
    <div className="space-y-5">
      <header>
        <p className="text-sm text-muted">
          <RouteLabel destination={dest} direction={direction} /> · {formatDate(departure)}
        </p>
        <h1 className="title mt-1">{describeWindow(window, direction, dest.placePhrase)}</h1>
        <AdjustTimes fields={fields} dest={dest} latestLeave={easternTimeKey(window.latest)} />
      </header>

      <Flash sp={sp} />

      {user && intentRide && !myRide && (
        <div className="notice space-y-3">
          <p className="font-medium">You&apos;re all set. Join the {formatTime(intentRide.ride.leaveAt)} ride?</p>
          <JoinButton r={intentRide} tripQuery={tripQuery} back={back} inOtherRide={false} me={me} dest={dest} direction={direction} primary />
        </div>
      )}

      {myRide && (
        <Link href={`/rides/${myRide.id}`} className="notice block hover:bg-navy-50">
          <span className="block font-medium">You&apos;re in the {formatTime(new Date(myRide.leave_at))} ride</span>
          <span className="block text-navy">{groupSizeLabel(myRide.members.length)} · See who&apos;s going</span>
        </Link>
      )}

      {/* Signed-out visitors with nothing to browse just see "Post my ride". */}
      {(user || ranked.length > 0) && (
        <section aria-labelledby="results">
          <h2 id="results" className="mb-3 text-sm text-muted">
            {ranked.length === 0 ? "No rides yet" : `${ranked.length} ${ranked.length === 1 ? "ride" : "rides"}, best match first`}
          </h2>
          {ranked.length === 0 ? (
            <p className="card text-[15px] text-muted">Nobody has posted a ride around your time yet. Post yours below and others will find it.</p>
          ) : (
            <ul className="space-y-3">
              {ranked.map((r) => {
                const ride = r.ride;
                const count = ride.members.length;
                const full = count >= ride.capacity;
                const status = rideStatus(r.tier, r.minutesOff, direction);
                return (
                  <li key={ride.id} className={`card flex items-center gap-4 p-5 ${r.tier === "fits" && !full ? "border-navy/40" : ""}`}>
                    <div className="min-w-0 flex-1">
                      <RideTime date={ride.leaveAt} className="block text-3xl font-semibold tracking-[-0.01em]" />
                      <p className="mt-1 text-[15px]">
                        {full ? <span className="text-muted">Full</span> : <StatusText tone={status.tone}>{status.label}</StatusText>}
                      </p>
                      <p className="text-sm text-muted">
                        {groupSizeLabel(count)}
                        {!full && <> · ≈${splitFare(dest.fare.maxTotal, count + 1)} each</>}
                      </p>
                      {r.tier === "close" && <p className="text-sm text-muted">{r.label}</p>}
                      {ride.members.some((m) => m.profile) && (
                        <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5 text-[15px]">
                          {ride.members.map((m) => (
                            <li key={m.user_id}>
                              <NameWithBadge name={m.profile?.first_name ?? "Someone"} verified={!!m.profile?.verified} />
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                    {!full && (
                      <div className="w-24 shrink-0">
                        <JoinButton r={r} tripQuery={tripQuery} back={back} inOtherRide={!!myRide} me={me} dest={dest} direction={direction} />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {!myRide && !intentRide && <PostRide tripQuery={tripQuery} back={back} empty={ranked.length === 0} />}

      {!user && (
        <p className="text-center text-sm text-muted">No sign-up needed. You&apos;ll just add your first name and a way to reach you.</p>
      )}
    </div>
  );
}

function JoinButton({
  r,
  tripQuery,
  back,
  inOtherRide,
  me,
  dest,
  direction,
  primary = false,
}: {
  r: Ranked;
  tripQuery: string;
  back: string;
  inOtherRide: boolean;
  me: { userId: string; name: string; earliest: Date; latest: Date };
  dest: Destination;
  direction: Direction;
  primary?: boolean;
}) {
  const strip = (s: string | null) => (s ? s.replace(/ Join anyway\?$/, "") + " " : "");
  let confirm = joinConfirmMessage(r, dest.departureNoun, direction);
  if (wouldConflict(memberWindows(r.ride), me)) {
    confirm = `${strip(confirm)}Your times don't overlap with everyone already in this ride, so you'll need to agree on a time. Join anyway?`;
  }
  if (nextJoinNeedsXl(r.ride.members.length)) {
    confirm = `${strip(confirm)}You'd be person #${r.ride.members.length + 1}, so the group will need an XL (a bigger car that costs a bit more). Join anyway?`;
  }
  if (inOtherRide) confirm = `${strip(confirm)}You'll leave the ride you're in now. Continue?`;
  return (
    <form action={joinRide}>
      <input type="hidden" name="ride_id" value={r.ride.id} />
      <input type="hidden" name="trip" value={tripQuery} />
      <input type="hidden" name="back" value={back} />
      {inOtherRide && <input type="hidden" name="leave_current" value="1" />}
      <ConfirmButton
        className={`${primary || r.tier === "fits" || r.tier === "early" ? "btn-primary" : "btn-secondary"} w-full px-3`}
        message={confirm ?? undefined}
        pendingText="…"
      >
        Join
      </ConfirmButton>
    </form>
  );
}

function PostRide({ tripQuery, back, empty }: { tripQuery: string; back: string; empty: boolean }) {
  return (
    <form action={postRide} className="space-y-3">
      <input type="hidden" name="trip" value={tripQuery} />
      <input type="hidden" name="back" value={back} />
      <div>
        <p className="font-medium">{empty ? "Post your time so others can join you" : "None of these work?"}</p>
        <p className="text-sm text-muted">Post your time and anyone with a trip around then can join.</p>
      </div>
      <ConfirmButton className="btn-primary w-full" pendingText="Posting…">
        Post my ride
      </ConfirmButton>
    </form>
  );
}

/** Tucked-away form to change your times (current values are filled in). */
function AdjustTimes({ fields, dest, latestLeave }: { fields: TripFields; dest: Destination; latestLeave: string }) {
  const out = fields.direction === "to";
  return (
    <details className="mt-1 text-sm">
      <summary className="inline-flex min-h-10 cursor-pointer items-center text-navy select-none hover:underline">Adjust times</summary>
      <form action="/rides" method="get" className="card mt-2 space-y-3">
        {!out && <input type="hidden" name="dir" value="from" />}
        <input type="hidden" name="dest" value={fields.destination} />
        <input type="hidden" name="date" value={fields.date} />
        <input type="hidden" name="time" value={fields.departureTime} />
        {out ? (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="early" className="label">
                Earliest I&apos;d leave campus
              </label>
              <input id="early" name="early" type="time" required defaultValue={fields.earliestTime} className="field" />
            </div>
            <div>
              <label htmlFor="late" className="label">
                Latest I&apos;d leave campus
              </label>
              <input id="late" name="late" type="time" required defaultValue={latestLeave} className="field" />
            </div>
          </div>
        ) : (
          <>
            <div>
              <label htmlFor="wait" className="label">
                Latest I&apos;d wait at {dest.placePhrase}
              </label>
              <input id="wait" name="wait" type="time" required defaultValue={fields.latestTime} className="field" />
            </div>
            <div>
              <label htmlFor="buf" className="label">
                Time to get off and get bags
              </label>
              <select id="buf" name="buf" defaultValue={fields.bufferMinutes} className="field">
                {dest.returnBufferOptions.map((o) => (
                  <option key={o.minutes} value={o.minutes}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
          </>
        )}
        <button className="btn-secondary w-full">Update</button>
        <Link href={out ? "/trip/new?dir=to" : "/trip/new?dir=from"} className="block text-center text-muted underline">
          Change trip
        </Link>
      </form>
    </details>
  );
}
