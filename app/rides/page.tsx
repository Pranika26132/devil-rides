import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight, SlidersHorizontal } from "lucide-react";
import { BoardTime, RouteCode, StatusChip } from "@/components/board";
import ConfirmButton from "@/components/ConfirmButton";
import Flash from "@/components/Flash";
import { getSessionUser } from "@/lib/auth";
import { getDestination, type Destination, type Direction } from "@/lib/destinations";
import {
  boardStatus,
  describeWindow,
  joinConfirmMessage,
  rankRides,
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
      <header className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <RouteCode destination={dest} direction={direction} className="text-sm text-navy" />
          <span className="data text-sm text-muted">{formatDate(departure).toUpperCase()}</span>
        </div>
        <h1 className="text-[1.6rem] font-extrabold leading-tight tracking-[-0.02em] text-navy text-balance">
          {describeWindow(window, direction, dest.placePhrase)}
        </h1>
        <AdjustTimes fields={fields} dest={dest} latestLeave={easternTimeKey(window.latest)} />
      </header>

      <Flash sp={sp} />

      {user && intentRide && !myRide && (
        <div className="card space-y-3 border-amber">
          <p className="font-bold text-navy">You&apos;re signed in. Join the {formatTime(intentRide.ride.leaveAt)} ride?</p>
          <JoinButton r={intentRide} tripQuery={tripQuery} back={back} inOtherRide={false} me={me} dest={dest} direction={direction} onPaper />
        </div>
      )}

      {myRide && (
        <Link
          href={`/rides/${myRide.id}`}
          className="group flex items-center gap-3 rounded-[14px] border border-amber bg-sheet p-4 transition-colors hover:bg-white"
        >
          <span className="min-w-0 flex-1">
            <span className="block font-bold text-navy">
              You&apos;re in the {formatTime(new Date(myRide.leave_at))} ride
            </span>
            <span className="block text-sm text-muted">{groupSizeLabel(myRide.members.length)} · see who&apos;s going</span>
          </span>
          <ChevronRight className="size-5 shrink-0 text-navy transition-transform group-hover:translate-x-0.5" aria-hidden />
        </Link>
      )}

      <section className="board" aria-labelledby="board-title">
        <div className="flex items-center justify-between border-b border-navy-line px-4 py-3">
          <h2 id="board-title" className="data text-xs font-semibold tracking-[0.12em] text-amber">
            {direction === "from" ? "RIDES BACK TO DUKE" : "DEPARTURES"}
          </h2>
          <span className="data text-xs text-board-muted">
            {ranked.length} {ranked.length === 1 ? "RIDE" : "RIDES"}
          </span>
        </div>
        {ranked.length === 0 ? (
          <p className="px-4 py-6 text-sm text-board-muted">
            No rides around your time yet. Post yours below and others will find it.
          </p>
        ) : (
          <ul className="divide-y divide-navy-line">
            {ranked.map((r, i) => {
              const ride = r.ride;
              const count = ride.members.length;
              const full = count >= ride.capacity;
              const status = boardStatus(r.tier, r.minutesOff, direction);
              return (
                <li
                  key={ride.id}
                  className="board-row grid grid-cols-[6.5rem_1fr_auto] items-center gap-x-3 px-4 py-3.5"
                  style={{ "--i": i } as React.CSSProperties}
                >
                  <BoardTime date={ride.leaveAt} className="justify-end text-[1.5rem] leading-none" />
                  <div className="min-w-0 space-y-1.5">
                    {full ? <StatusChip tone="full">FULL</StatusChip> : <StatusChip tone={status.tone}>{status.label}</StatusChip>}
                    <p className="text-xs leading-snug text-board-muted">
                      {groupSizeLabel(count)}
                      {!full && (
                        <>
                          {" · "}
                          <span className="data text-board">≈${splitFare(dest.fare.maxTotal, count + 1)}</span> each
                        </>
                      )}
                    </p>
                    {(r.tier === "stretch" || r.tier === "close") && <p className="text-xs leading-snug text-board-muted">{r.label}</p>}
                  </div>
                  {!full && (
                    <div className="w-[4.75rem]">
                      <JoinButton r={r} tripQuery={tripQuery} back={back} inOtherRide={!!myRide} me={me} dest={dest} direction={direction} />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {!myRide && !intentRide && (
        <PostRide
          tripQuery={tripQuery}
          back={back}
          highlight={ranked.length === 0 || (!!user && !!intent?.startsWith("post"))}
          empty={ranked.length === 0}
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
  onPaper = false,
}: {
  r: Ranked;
  tripQuery: string;
  back: string;
  inOtherRide: boolean;
  me: { userId: string; name: string; earliest: Date; latest: Date };
  dest: Destination;
  direction: Direction;
  onPaper?: boolean;
}) {
  const strong = onPaper || r.tier === "fits" || r.tier === "early";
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
        className={`${strong ? "btn-primary" : "btn-board"} min-h-11 w-full px-3 text-sm`}
        message={confirm ?? undefined}
        pendingText="…"
      >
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
}: {
  tripQuery: string;
  back: string;
  highlight: boolean;
  empty: boolean;
}) {
  return (
    <form action={postRide} className={`card space-y-3 ${highlight ? "border-amber" : ""}`}>
      <input type="hidden" name="trip" value={tripQuery} />
      <input type="hidden" name="back" value={back} />
      <div>
        <p className="font-bold text-navy">{empty ? "Post your time so others can join you" : "None of these work? Post your time."}</p>
        <p className="mt-0.5 text-sm text-muted">It goes on the board for anyone with a trip around then.</p>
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
    <details className="group text-sm">
      <summary className="inline-flex min-h-10 cursor-pointer list-none items-center gap-1.5 font-semibold text-navy select-none hover:underline [&::-webkit-details-marker]:hidden">
        <SlidersHorizontal className="size-4" strokeWidth={2} aria-hidden />
        Adjust times
      </summary>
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
              <input id="early" name="early" type="time" required defaultValue={fields.earliestTime} className="field data" />
            </div>
            <div>
              <label htmlFor="late" className="label">
                Latest I&apos;d leave campus
              </label>
              <input id="late" name="late" type="time" required defaultValue={latestLeave} className="field data" />
            </div>
          </div>
        ) : (
          <>
            <div>
              <label htmlFor="wait" className="label">
                Latest I&apos;d wait at {dest.placePhrase}
              </label>
              <input id="wait" name="wait" type="time" required defaultValue={fields.latestTime} className="field data" />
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
