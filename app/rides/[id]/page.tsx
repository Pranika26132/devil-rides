import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import ConfirmButton from "@/components/ConfirmButton";
import FareEstimate from "@/components/FareEstimate";
import Flash from "@/components/Flash";
import PriceButtons from "@/components/PriceButtons";
import ReportForm from "@/components/ReportForm";
import { requireProfile } from "@/lib/auth";
import { getDestination } from "@/lib/destinations";
import { describeConflict, formatWindowShort, groupWindow, nearestTimeInWindow } from "@/lib/matching";
import { loadRide, memberWindows } from "@/lib/rides";
import { easternDateKey, easternTimeKey, formatDate, formatTime, isPastEasternDate } from "@/lib/time";
import { CONTACT_FIELDS, displayName, type ContactMethod, type Trip } from "@/lib/types";
import { joinRide, leaveRide, updateRide } from "../actions";

export const metadata: Metadata = { title: "Ride" };

function contactHref(c: ContactMethod): string | null {
  switch (c.kind) {
    case "duke_email":
      return `mailto:${c.value}`;
    case "phone":
      return `sms:${c.value.replace(/[^\d+]/g, "")}`;
    case "instagram":
      return `https://instagram.com/${encodeURIComponent(c.value)}`;
    default:
      return null;
  }
}

export default async function RidePage({ params, searchParams }: PageProps<"/rides/[id]">) {
  const { id } = await params;
  const sp = await searchParams;
  const back = `/rides/${id}`;
  const { supabase, user } = await requireProfile(back);

  const ride = await loadRide(supabase, id);
  if (!ride) notFound();

  const dest = getDestination(ride.destination);
  const leaveAt = new Date(ride.leave_at);
  const isMember = ride.members.some((m) => m.user_id === user.id);
  const isCreator = ride.creator_id === user.id;
  const expired = isPastEasternDate(leaveAt);
  const count = ride.members.length;
  const full = count >= ride.capacity;
  const direction = ride.direction;
  const group = groupWindow(memberWindows(ride), direction);
  const routeLabel = dest
    ? direction === "from"
      ? `${dest.name} → Duke`
      : `Duke → ${dest.name}`
    : ride.destination;

  const header = (
    <div>
      <p className="text-sm font-semibold text-duke">
        {routeLabel} · {formatDate(leaveAt)}
        {ride.status === "closed" && " · Closed"}
        {expired && " · Past"}
      </p>
      <h1 className="mt-1 text-3xl font-extrabold text-duke-navy">Leaves {formatTime(leaveAt)}</h1>
      <p className="mt-1 text-muted">Text your group to pick a meeting spot.</p>
    </div>
  );

  // ── Not a member: public summary + join ────────────────────────────────────
  if (!isMember) {
    const { data: myTrips } = await supabase
      .from("trips")
      .select("*")
      .eq("destination", ride.destination)
      .eq("direction", direction)
      // Going out: your departure is within 24h after the ride leaves.
      // Coming back: you land within 24h before the ride leaves.
      .gt("departure_at", direction === "from" ? new Date(leaveAt.getTime() - 24 * 3600_000).toISOString() : ride.leave_at)
      .lte("departure_at", direction === "from" ? ride.leave_at : new Date(leaveAt.getTime() + 24 * 3600_000).toISOString())
      .order("departure_at")
      .returns<Trip[]>();
    const trip = myTrips?.[0];
    return (
      <div className="space-y-6">
        {header}
        <Flash sp={sp} />
        <div className="card space-y-3">
          <p>
            <span className="text-muted">Going:</span>{" "}
            {ride.members.map((m) => (m.profile ? displayName(m.profile) : "Someone")).join(", ")}
          </p>
          <p className="text-sm text-muted">
            {count}/{ride.capacity} people. Contact info is shown once you join.
          </p>
          {dest && <FareEstimate destination={dest} people={count + 1} capacity={ride.capacity} direction={direction} />}
        </div>
        {ride.status === "open" && !full && !expired && (
          trip ? (
            <form action={joinRide}>
              <input type="hidden" name="ride_id" value={ride.id} />
              <input type="hidden" name="trip_id" value={trip.id} />
              <input type="hidden" name="back" value={back} />
              <input type="hidden" name="leave_current" value="1" />
              <ConfirmButton
                className="btn-primary w-full"
                message={`Join with your ${formatTime(new Date(trip.departure_at))} trip? If that trip is already in another ride, you'll leave it.`}
                pendingText="Joining…"
              >
                Join this ride
              </ConfirmButton>
            </form>
          ) : (
            <Link href="/trip/new" className="btn-primary w-full">
              Add your trip to join
            </Link>
          )
        )}
        <ReportForm rideId={ride.id} back={back} label="Report this ride" />
      </div>
    );
  }

  // ── Member view ────────────────────────────────────────────────────────────
  const memberIds = ride.members.map((m) => m.user_id);
  const [{ data: contacts }, { data: interest }] = await Promise.all([
    supabase.from("contact_methods").select("user_id, kind, value, shared").in("user_id", memberIds).returns<ContactMethod[]>(),
    isCreator
      ? supabase
          .from("ride_interest")
          .select("user_id, earliest_leave, latest_leave, profiles(first_name, class_year)")
          .eq("ride_id", ride.id)
          .returns<{ user_id: string; earliest_leave: string; latest_leave: string; profiles: { first_name: string; class_year: number | null } | null }[]>()
      : Promise.resolve({ data: [] }),
  ]);
  const contactOrder = CONTACT_FIELDS.map((f) => f.kind);

  const suggestedDiffers = group && Math.abs(group.suggested.getTime() - leaveAt.getTime()) >= 60_000;

  return (
    <div className="space-y-6">
      {header}
      <Flash sp={sp} />
      {sp.joined && <p className="notice">You&apos;re in! Message your ride group below to sort out the details.</p>}
      {sp.posted && (
        <p className="notice">Your ride is posted. Students heading to {dest?.shortName} around this time will see it.</p>
      )}

      {/* Group timing */}
      {group && (
        <div className={`card space-y-2 ${group.ok ? "" : "border-amber-300 bg-amber-50/40"}`}>
          {group.ok ? (
            <>
              <p className="text-sm text-muted">Suggested leave time ({direction === "from" ? "earliest time everyone's ready" : "latest time that works for everyone"})</p>
              <p className="text-xl font-bold text-duke-navy">{formatTime(group.suggested)}</p>
              {count > 1 && <p className="text-sm text-muted">Everyone can leave {formatWindowShort(group)}.</p>}
            </>
          ) : (
            <>
              <p className="font-semibold text-amber-900">⚠️ Times conflict</p>
              <ul className="list-disc space-y-1 pl-5 text-sm text-amber-900">
                {group.conflicts.slice(0, 3).map((c, i) => (
                  <li key={i}>{describeConflict(c)}</li>
                ))}
              </ul>
              <p className="text-sm text-amber-900">
                {direction === "from" ? (
                  <>
                    Everyone has landed and is ready by <strong>{formatTime(group.suggested)}</strong>. Leaving then
                    means some of you wait longer than you wanted.
                  </>
                ) : (
                  <>
                    To make sure nobody misses their {dest?.departureNoun ?? "departure"}, the safest time is{" "}
                    <strong>{formatTime(group.suggested)}</strong>.
                  </>
                )}
              </p>
            </>
          )}
          {isCreator && suggestedDiffers && !expired && (
            <form action={updateRide}>
              <input type="hidden" name="ride_id" value={ride.id} />
              <input type="hidden" name="leave_at_iso" value={group.suggested.toISOString()} />
              <ConfirmButton className="btn-secondary w-full" pendingText="Updating…">
                Set leave time to {formatTime(group.suggested)}
              </ConfirmButton>
            </form>
          )}
        </div>
      )}

      {/* Interest (creator only) */}
      {isCreator && interest && interest.length > 0 && (
        <div className="card space-y-3">
          <p className="font-bold text-duke-navy">
            {interest.length} {interest.length === 1 ? "person is" : "people are"} interested
          </p>
          {interest.map((i) => {
            const w = { earliest: new Date(i.earliest_leave), latest: new Date(i.latest_leave) };
            const target = nearestTimeInWindow(leaveAt, w);
            const fitsNow = target.getTime() === leaveAt.getTime();
            const name = i.profiles?.first_name ?? "Someone";
            const breaksGroup = group?.ok && (target < group.earliest || target > group.latest);
            return (
              <div key={i.user_id} className="rounded-xl border border-line p-3">
                <p className="text-sm">
                  {fitsNow ? (
                    <>
                      <strong>{name}</strong> can make your current time. They just need to tap Join.
                    </>
                  ) : (
                    <>
                      <strong>{name}</strong> would join if you leave {target < leaveAt ? "by" : "at"}{" "}
                      <strong>{formatTime(target)}</strong>
                      {target > leaveAt && " or later"}.
                    </>
                  )}
                </p>
                {!fitsNow && !expired && (
                  <form action={updateRide} className="mt-2">
                    <input type="hidden" name="ride_id" value={ride.id} />
                    <input type="hidden" name="leave_at_iso" value={target.toISOString()} />
                    <ConfirmButton
                      className="btn-secondary w-full text-sm"
                      message={
                        breaksGroup
                          ? `${formatTime(target)} is outside what works for everyone already in the ride. Change it anyway?`
                          : undefined
                      }
                      pendingText="Updating…"
                    >
                      Change to {formatTime(target)}
                    </ConfirmButton>
                  </form>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Members + contact info */}
      <div className="card space-y-4">
        <p className="font-bold text-duke-navy">
          Your ride group ({count}/{ride.capacity}
          {ride.capacity === 6 ? ", XL" : ""})
        </p>
        <ul className="space-y-4">
          {ride.members.map((m) => {
            const mine = (contacts ?? [])
              .filter((c) => c.user_id === m.user_id && (m.user_id !== user.id || c.shared))
              .sort((a, b) => contactOrder.indexOf(a.kind) - contactOrder.indexOf(b.kind));
            return (
              <li key={m.user_id} className="border-t border-line pt-3 first:border-0 first:pt-0">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="font-semibold">
                    {m.profile ? displayName(m.profile) : "Someone"}
                    {m.user_id === user.id && <span className="font-normal text-muted"> (you)</span>}
                    {m.user_id === ride.creator_id && <span className="ml-2 text-xs font-medium text-duke">organizer</span>}
                  </p>
                  <p className="text-xs text-muted">
                    can leave {formatTime(new Date(m.earliest_leave))}–{formatTime(new Date(m.latest_leave))}
                  </p>
                </div>
                {mine.length > 0 ? (
                  <ul className="mt-1.5 space-y-1 text-sm">
                    {mine.map((c) => {
                      const href = contactHref(c);
                      const label = CONTACT_FIELDS.find((f) => f.kind === c.kind)?.label;
                      return (
                        <li key={c.kind} className="flex gap-2">
                          <span className="w-24 shrink-0 text-muted">{label}</span>
                          {href ? (
                            <a href={href} className="break-all font-medium text-duke underline-offset-2 hover:underline">
                              {c.kind === "instagram" ? `@${c.value}` : c.value}
                            </a>
                          ) : (
                            <span className="break-all">{c.value}</span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="mt-1 text-sm text-muted">
                    {m.user_id === user.id ? (
                      <>
                        You aren&apos;t sharing any contact info. <Link href="/profile" className="text-duke underline">Add some</Link>
                      </>
                    ) : (
                      "Hasn't shared contact info."
                    )}
                  </p>
                )}
                {m.user_id === user.id && mine.length > 0 && (
                  <p className="mt-1 text-xs text-muted">
                    This is what your group sees. <Link href="/profile" className="underline">Edit</Link>
                  </p>
                )}
                {m.user_id !== user.id && (
                  <div className="mt-1">
                    <ReportForm userId={m.user_id} rideId={ride.id} back={back} label="Report" />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>

      {/* Price */}
      {dest && (
        <div className="card space-y-3">
          <FareEstimate destination={dest} people={count} capacity={ride.capacity} direction={direction} />
          <PriceButtons destination={dest} direction={direction} />
          <p className="text-xs text-muted">
            One person books the car for everyone and the others pay them back (Venmo, etc.). Settle up between yourselves.
          </p>
        </div>
      )}

      {/* Creator controls */}
      {isCreator && !expired && (
        <details className="card">
          <summary className="cursor-pointer select-none font-bold text-duke-navy">Edit ride</summary>
          <form action={updateRide} className="mt-4 space-y-4">
            <input type="hidden" name="ride_id" value={ride.id} />
            <div>
              <label htmlFor="leave_at_local" className="label">
                Leave time
              </label>
              <input
                id="leave_at_local"
                name="leave_at_local"
                type="datetime-local"
                defaultValue={`${easternDateKey(leaveAt)}T${easternTimeKey(leaveAt)}`}
                className="field"
              />
            </div>
            <div>
              <label htmlFor="capacity" className="label">
                Car size
              </label>
              <select id="capacity" name="capacity" defaultValue={ride.capacity} className="field">
                <option value="4">Regular (4 people)</option>
                <option value="6">XL (6 people)</option>
              </select>
            </div>
            <button className="btn-primary w-full">Save changes</button>
          </form>
          <form action={updateRide} className="mt-3">
            <input type="hidden" name="ride_id" value={ride.id} />
            <input type="hidden" name="status" value={ride.status === "open" ? "closed" : "open"} />
            <ConfirmButton
              className="btn-secondary w-full"
              message={ride.status === "open" ? "Close this ride? No one new will be able to find or join it." : undefined}
            >
              {ride.status === "open" ? "Close ride (stop new people joining)" : "Reopen ride"}
            </ConfirmButton>
          </form>
        </details>
      )}

      <form action={leaveRide}>
        <input type="hidden" name="ride_id" value={ride.id} />
        <input type="hidden" name="back" value={back} />
        <ConfirmButton
          className="btn-danger w-full"
          message={
            isCreator && count > 1
              ? "Leave this ride? The next person in the group becomes the organizer."
              : count === 1
                ? "Leave this ride? Since you're the only one in it, the ride will be removed."
                : "Leave this ride? You'll lose access to the group's contact info."
          }
          pendingText="Leaving…"
        >
          Leave ride
        </ConfirmButton>
      </form>
    </div>
  );
}
