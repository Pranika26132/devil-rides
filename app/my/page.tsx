import type { Metadata } from "next";
import Link from "next/link";
import ConfirmButton from "@/components/ConfirmButton";
import Flash from "@/components/Flash";
import { requireProfile } from "@/lib/auth";
import { getDestination } from "@/lib/destinations";
import { formatWindowShort } from "@/lib/matching";
import { easternToDate, easternDateKey, formatDate, formatTime } from "@/lib/time";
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
  const [{ data: rides }, { data: counts }, { data: interest }] = rideIds.length
    ? await Promise.all([
        supabase.from("rides").select("*").in("id", rideIds).returns<Ride[]>(),
        supabase.from("ride_members").select("ride_id").in("ride_id", rideIds),
        supabase.from("ride_interest").select("ride_id").in("ride_id", rideIds),
      ])
    : [{ data: [] as Ride[] }, { data: [] }, { data: [] }];

  const rideById = new Map((rides ?? []).map((r) => [r.id, r]));
  const memberCount = (rid: string) => (counts ?? []).filter((c) => c.ride_id === rid).length;
  const tripRide = new Map((memberships ?? []).map((m) => [m.trip_id as string, m.ride_id as string]));

  // Interest notifications: only for rides I organize (RLS returns only those).
  const interestByRide = new Map<string, number>();
  for (const i of interest ?? []) {
    const r = rideById.get(i.ride_id as string);
    if (r && r.creator_id === user.id) interestByRide.set(r.id, (interestByRide.get(r.id) ?? 0) + 1);
  }

  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-duke-navy">Hi, {profile.first_name}</h1>
          <p className="text-muted">Your upcoming trips and rides</p>
        </div>
        <Link href="/trip/new" className="btn-primary px-4 text-sm">
          + New trip
        </Link>
      </div>

      <Flash sp={sp} />

      {[...interestByRide.entries()].map(([rid, n]) => (
        <Link key={rid} href={`/rides/${rid}`} className="notice block font-semibold">
          🔔 {n} {n === 1 ? "person is" : "people are"} interested in your {formatTime(new Date(rideById.get(rid)!.leave_at))} ride →
        </Link>
      ))}

      {(trips ?? []).length === 0 ? (
        <div className="card text-center">
          <p className="text-lg font-semibold">No upcoming trips</p>
          <p className="mt-1 text-sm text-muted">Add your flight or train to find people to split a ride with.</p>
          <Link href="/trip/new" className="btn-primary mt-4 w-full">
            Add a trip
          </Link>
        </div>
      ) : (
        <ul className="space-y-3">
          {trips!.map((t) => {
            const dest = getDestination(t.destination);
            const rid = tripRide.get(t.id);
            const ride = rid ? rideById.get(rid) : undefined;
            const window = { earliest: new Date(t.earliest_leave), latest: new Date(t.latest_leave) };
            return (
              <li key={t.id} className="card space-y-3">
                <div>
                  <p className="text-sm font-semibold text-duke">
                    {t.direction === "from" ? `${dest?.name ?? t.destination} → Duke` : `Duke → ${dest?.name ?? t.destination}`} ·{" "}
                    {formatDate(new Date(t.departure_at))}
                  </p>
                  <p className="text-lg font-bold text-duke-navy">
                    {t.direction === "from"
                      ? `${dest?.kind === "airport" ? "Lands" : "Arrives"} ${formatTime(new Date(t.departure_at))}`
                      : `${formatTime(new Date(t.departure_at))} ${dest?.departureNoun ?? ""}`}
                  </p>
                  <p className="text-sm text-muted">
                    Leave {t.direction === "from" ? (dest?.placePhrase ?? "") : "campus"} {formatWindowShort(window)}
                  </p>
                </div>
                {ride ? (
                  <Link href={`/rides/${ride.id}`} className="block rounded-xl bg-duke-50 p-3 text-sm">
                    <span className="font-semibold text-duke-navy">
                      ✅ In a ride: leaves {formatTime(new Date(ride.leave_at))}, {memberCount(ride.id)}/{ride.capacity} people
                    </span>
                    <span className="block text-duke">Open ride and contacts →</span>
                  </Link>
                ) : (
                  <Link href={`/rides?${tripToParams(tripRowToFields(t))}`} className="btn-secondary w-full">
                    See matching rides
                  </Link>
                )}
                <form action={deleteTrip}>
                  <input type="hidden" name="trip_id" value={t.id} />
                  <ConfirmButton
                    className="text-sm text-muted underline-offset-2 hover:underline"
                    message={ride ? "Delete this trip? You'll also leave its ride." : "Delete this trip?"}
                    pendingText="Deleting…"
                  >
                    Delete trip
                  </ConfirmButton>
                </form>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
