import type { Metadata } from "next";
import Link from "next/link";
import ConfirmButton from "@/components/ConfirmButton";
import Flash from "@/components/Flash";
import { getSessionUser } from "@/lib/auth";
import { getDestination, type Destination, type Direction } from "@/lib/destinations";
import {
  describeWindow,
  joinConfirmMessage,
  rankRides,
  splitFare,
  wouldConflict,
  type RankedRide,
} from "@/lib/matching";
import {
  friendlyDbError,
  loadCandidateRides,
  loadPublicRides,
  loadRide,
  memberWindows,
  type RideWithMembers,
} from "@/lib/rides";
import { formatDate, formatDuration, formatTime } from "@/lib/time";
import { paramsToTrip, parseTrip, tripToParams, type TripFields } from "@/lib/trip";
import { joinRide, postRide } from "./actions";

export const metadata: Metadata = { title: "Rides" };

type Ranked = RankedRide<RideWithMembers & { leaveAt: Date }>;

/** Short fit badge for a ride card. */
function fitBadge(r: Ranked, direction: Direction): { text: string; className: string } {
  const off = formatDuration(r.minutesOff);
  switch (r.tier) {
    case "fits":
      return { text: "✅ Fits your time", className: "text-emerald-700" };
    case "early":
      return { text: `🟡 ${off} ${direction === "to" ? "earlier" : "later"}`, className: "text-amber-700" };
    case "stretch":
      return { text: `🟠 ${off} ${direction === "to" ? "earlier" : "later"}`, className: "text-orange-700" };
    case "close":
      return {
        text: direction === "to" ? "⚠️ Cutting it close" : "⚠️ Leaves before you're ready",
        className: "text-red-700",
      };
  }
}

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
  const route = direction === "from" ? `${dest.shortName} → Duke` : `Duke → ${dest.shortName}`;

  // Coming back from sign-in: finish what they tapped.
  const intent = typeof sp.intent === "string" ? sp.intent : null;
  const intentRide = intent === "join" && typeof sp.ride === "string" ? ranked.find((r) => r.ride.id === sp.ride) : undefined;

  return (
    <div className="space-y-5">
      <div>
        <p className="text-sm font-semibold text-duke">
          {route} · {formatDate(departure)}
        </p>
        <h1 className="mt-1 text-2xl font-extrabold text-duke-navy">{describeWindow(window, direction, dest.placePhrase)}</h1>
        <AdjustTimes fields={fields} dest={dest} />
      </div>

      <Flash sp={sp} />

      {user && intentRide && !myRide && (
        <div className="card space-y-3 border-duke bg-duke-50">
          <p className="font-bold text-duke-navy">You&apos;re signed in. Join the {formatTime(intentRide.ride.leaveAt)} ride?</p>
          <JoinButton r={intentRide} tripQuery={tripQuery} back={back} inOtherRide={false} me={me} dest={dest} direction={direction} />
        </div>
      )}

      {myRide && (
        <Link href={`/rides/${myRide.id}`} className="card block border-duke bg-duke-50">
          <p className="font-bold text-duke-navy">
            You&apos;re in the {formatTime(new Date(myRide.leave_at))} ride ({myRide.members.length}/{myRide.capacity})
          </p>
          <p className="text-sm text-duke">See who&apos;s going →</p>
        </Link>
      )}

      {ranked.length === 0 ? (
        <p className="text-center text-muted">No rides yet. Be the first!</p>
      ) : (
        <ul className="space-y-3">
          {ranked.map((r) => {
            const ride = r.ride;
            const count = ride.members.length;
            const full = count >= ride.capacity;
            const badge = fitBadge(r, direction);
            return (
              <li key={ride.id} className="card flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-2xl font-extrabold text-duke-navy">{formatTime(ride.leaveAt)}</p>
                  <p className={`text-sm font-semibold ${badge.className}`}>{badge.text}</p>
                  <p className="text-sm text-muted">
                    {count}/{ride.capacity} going{ride.capacity === 6 && " · XL"}
                    {!full && <> · ≈ ${splitFare(dest.fare.maxTotal, count + 1)} each</>}
                  </p>
                </div>
                {full ? (
                  <span className="shrink-0 text-sm font-semibold text-muted">Full</span>
                ) : (
                  <div className="w-28 shrink-0">
                    <JoinButton r={r} tripQuery={tripQuery} back={back} inOtherRide={!!myRide} me={me} dest={dest} direction={direction} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {!myRide && !intentRide && (
        <PostRide
          tripQuery={tripQuery}
          back={back}
          highlight={ranked.length === 0 || (!!user && !!intent?.startsWith("post"))}
          empty={ranked.length === 0}
          defaultXl={intent === "post-xl"}
        />
      )}

      {!user && <p className="text-center text-xs text-muted">You&apos;ll confirm your Duke email when you join or post.</p>}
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
}: {
  r: Ranked;
  tripQuery: string;
  back: string;
  inOtherRide: boolean;
  me: { userId: string; name: string; earliest: Date; latest: Date };
  dest: Destination;
  direction: Direction;
}) {
  const strip = (s: string | null) => (s ? s.replace(/ Join anyway\?$/, "") + " " : "");
  let confirm = joinConfirmMessage(r, dest.departureNoun, direction);
  if (wouldConflict(memberWindows(r.ride), me)) {
    confirm = `${strip(confirm)}Your times don't overlap with everyone already in this ride, so you'll need to agree on a time. Join anyway?`;
  }
  if (inOtherRide) confirm = `${strip(confirm)}You'll leave the ride you're in now. Continue?`;
  return (
    <form action={joinRide}>
      <input type="hidden" name="ride_id" value={r.ride.id} />
      <input type="hidden" name="trip" value={tripQuery} />
      <input type="hidden" name="back" value={back} />
      {inOtherRide && <input type="hidden" name="leave_current" value="1" />}
      <ConfirmButton className="btn-primary w-full" message={confirm ?? undefined} pendingText="…">
        Join
      </ConfirmButton>
    </form>
  );
}

function PostRide({
  tripQuery,
  back,
  highlight,
  empty,
  defaultXl,
}: {
  tripQuery: string;
  back: string;
  highlight: boolean;
  empty: boolean;
  defaultXl: boolean;
}) {
  return (
    <form action={postRide} className={`card space-y-3 ${highlight ? "border-duke bg-duke-50" : ""}`}>
      <input type="hidden" name="trip" value={tripQuery} />
      <input type="hidden" name="back" value={back} />
      <p className="font-bold text-duke-navy">{empty ? "Post your time so others can join you" : "None of these work? Post your time."}</p>
      <div className="grid grid-cols-2 gap-2">
        <label className="chip">
          <input type="radio" name="capacity" value="4" defaultChecked={!defaultXl} className="sr-only" />
          Regular · 4
        </label>
        <label className="chip">
          <input type="radio" name="capacity" value="6" defaultChecked={defaultXl} className="sr-only" />
          XL · 6
        </label>
      </div>
      <ConfirmButton className="btn-primary w-full" pendingText="Posting…">
        Post my ride
      </ConfirmButton>
    </form>
  );
}

/** Tucked-away form to change the flexible time and buffer (defaults are filled in). */
function AdjustTimes({ fields, dest }: { fields: TripFields; dest: Destination }) {
  const out = fields.direction === "to";
  const options = out ? dest.bufferOptions : dest.returnBufferOptions;
  return (
    <details className="mt-1 text-sm">
      <summary className="cursor-pointer select-none text-duke underline-offset-2 hover:underline">Adjust times</summary>
      <form action="/rides" method="get" className="card mt-2 space-y-3">
        {!out && <input type="hidden" name="dir" value="from" />}
        <input type="hidden" name="dest" value={fields.destination} />
        <input type="hidden" name="date" value={fields.date} />
        <input type="hidden" name="time" value={fields.departureTime} />
        <div>
          <label htmlFor="flex" className="label">
            {out ? "Earliest I'd leave campus" : `Latest I'd wait at ${dest.placePhrase}`}
          </label>
          <input
            id="flex"
            name={out ? "early" : "wait"}
            type="time"
            required
            defaultValue={out ? fields.earliestTime : fields.latestTime}
            className="field"
          />
        </div>
        <div>
          <label htmlFor="buf" className="label">
            {out ? `Time at ${dest.placePhrase} before my ${dest.departureNoun}` : "Time to get off and get bags"}
          </label>
          <select id="buf" name="buf" defaultValue={fields.bufferMinutes} className="field">
            {options.map((o) => (
              <option key={o.minutes} value={o.minutes}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
        <button className="btn-secondary w-full">Update</button>
        <Link href={out ? "/trip/new?dir=to" : "/trip/new?dir=from"} className="block text-center text-muted underline">
          Change trip
        </Link>
      </form>
    </details>
  );
}
