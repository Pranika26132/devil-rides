import type { Metadata } from "next";
import Link from "next/link";
import { RouteLabel } from "@/components/ride-bits";
import ConfirmButton from "@/components/ConfirmButton";
import Flash from "@/components/Flash";
import { requireProfile } from "@/lib/auth";
import { getDestination } from "@/lib/destinations";
import { formatWindowShort } from "@/lib/matching";
import { easternToDate, easternDateKey, formatDate, formatTime } from "@/lib/time";
import { groupSizeLabel } from "@/lib/rides";
import { tripRowToFields, tripToParams } from "@/lib/trip";
import type { Ride, Trip } from "@/lib/types";
import { deleteTrip } from "./actions";

export const metadata: Metadata = { title: "My rides" };

export default async function MyPage({ searchParams }: PageProps<"/my">) {
  const sp = await searchParams;
  const { supabase, user, profile } = await requireProfile("/my");
  // Anything from today (Eastern) onward is still active.
  const startOfToday = easternToDate(easternDateKey(new Date()), "00:00").toISOString();

  const [{ data: trips }, { data: memberships }] = await Promise.all([
    supabase.from("trips").select("*").eq("user_id", user.id).gte("departure_at", startOfToday).order("departure_at").returns<Trip[]>(),
    supabase.from("ride_members").select("ride_id, trip_id").eq("user_id", user.id),
  ]);

  const rideIds = (memberships ?? []).map((m) => m.ride_id as string);
  const [{ data: rides }, { data: counts }] = rideIds.length
    ? await Promise.all([
        supabase.from("rides").select("*").in("id", rideIds).returns<Ride[]>(),
        supabase.from("ride_members").select("ride_id").in("ride_id", rideIds),
      ])
    : [{ data: [] as Ride[] }, { data: [] }];

  const rideById = new Map((rides ?? []).map((r) => [r.id, r]));
  const memberCount = (rid: string) => (counts ?? []).filter((c) => c.ride_id === rid).length;
  const tripRide = new Map((memberships ?? []).map((m) => [m.trip_id as string, m.ride_id as string]));

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <h1 className="title">Your trips</h1>
        <Link href="/trip/new" className="btn-secondary text-accent">
          Add a trip
        </Link>
      </div>

      <Flash sp={sp} />

      {(trips ?? []).length === 0 ? (
        <div className="space-y-3 border-t border-line pt-4">
          <p className="text-[15px] text-muted">
            No upcoming trips, {profile.first_name}. Add your flight or train to find people to split a ride with.
          </p>
          <Link href="/trip/new" className="btn-primary w-full">
            Add a trip
          </Link>
        </div>
      ) : (
        <ul className="divide-y divide-line border-y border-line">
          {trips!.map((t) => {
            const dest = getDestination(t.destination);
            const rid = tripRide.get(t.id);
            const ride = rid ? rideById.get(rid) : undefined;
            const window = { earliest: new Date(t.earliest_leave), latest: new Date(t.latest_leave) };
            return (
              <li key={t.id} className="space-y-3 py-4">
                <div>
                  <p className="text-sm text-muted">
                    {dest ? <RouteLabel destination={dest} direction={t.direction} /> : t.destination} ·{" "}
                    {formatDate(new Date(t.departure_at))}
                  </p>
                  <p className="text-[17px] font-medium">
                    {t.direction === "from"
                      ? `${dest?.kind === "airport" ? "Lands" : "Arrives"} ${formatTime(new Date(t.departure_at))}`
                      : `${formatTime(new Date(t.departure_at))} ${dest?.departureNoun ?? ""}`}
                  </p>
                  <p className="text-sm text-muted">
                    Leave {t.direction === "from" ? (dest?.placePhrase ?? "") : "campus"} {formatWindowShort(window)}
                  </p>
                  {ride ? (
                    <p className="mt-1 text-sm text-accent">
                      In a ride: leaves {formatTime(new Date(ride.leave_at))}, {groupSizeLabel(memberCount(ride.id))}
                    </p>
                  ) : (
                    <p className="mt-1 text-sm text-muted">Not in a ride yet</p>
                  )}
                </div>
                <div className="flex items-center gap-3">
                  {ride ? (
                    <Link href={`/rides/${ride.id}`} className="btn-primary flex-1">
                      Open ride
                    </Link>
                  ) : (
                    <Link href={`/rides?${tripToParams(tripRowToFields(t))}`} className="btn-secondary flex-1 text-accent">
                      See matching rides
                    </Link>
                  )}
                  <form action={deleteTrip}>
                    <input type="hidden" name="trip_id" value={t.id} />
                    <ConfirmButton
                      className="btn-ghost text-muted hover:text-danger"
                      message={ride ? "Delete this trip? You'll also leave its ride." : "Delete this trip?"}
                      pendingText="Deleting…"
                    >
                      Delete
                    </ConfirmButton>
                  </form>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
