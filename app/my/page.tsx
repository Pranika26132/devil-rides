import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight, Plus } from "lucide-react";
import { RouteCode, StatusChip } from "@/components/board";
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
    <div className="space-y-6">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h1 className="text-[1.75rem] font-extrabold leading-tight tracking-[-0.02em] text-navy">Hi, {profile.first_name}</h1>
          <p className="text-muted">Your upcoming rides</p>
        </div>
        <Link href="/trip/new" className="btn-primary min-h-11 px-4 text-sm">
          <Plus className="size-4" strokeWidth={2.5} aria-hidden />
          Trip
        </Link>
      </div>

      <Flash sp={sp} />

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
                  <div className="flex items-center justify-between gap-3">
                    {dest ? (
                      <RouteCode destination={dest} direction={t.direction} className="text-sm text-navy" />
                    ) : (
                      <span className="data text-sm">{t.destination}</span>
                    )}
                    {ride ? <StatusChip tone="fits">IN A RIDE</StatusChip> : <StatusChip tone="paper">LOOKING</StatusChip>}
                  </div>
                  <p className="data mt-2 text-xs text-muted">{formatDate(new Date(t.departure_at)).toUpperCase()}</p>
                  <p className="text-lg font-bold text-navy">
                    {t.direction === "from"
                      ? `${dest?.kind === "airport" ? "Lands" : "Arrives"} ${formatTime(new Date(t.departure_at))}`
                      : `${formatTime(new Date(t.departure_at))} ${dest?.departureNoun ?? ""}`}
                  </p>
                  <p className="text-sm text-muted">
                    Leave {t.direction === "from" ? (dest?.placePhrase ?? "") : "campus"} {formatWindowShort(window)}
                  </p>
                </div>
                {ride ? (
                  <Link
                    href={`/rides/${ride.id}`}
                    className="group flex items-center gap-3 rounded-[10px] bg-navy p-3 text-sm text-board transition-colors hover:bg-navy-2"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">
                        Leaves {formatTime(new Date(ride.leave_at))} · {groupSizeLabel(memberCount(ride.id))}
                      </span>
                      <span className="block text-board-muted">Open ride and contacts</span>
                    </span>
                    <ChevronRight className="size-5 shrink-0 transition-transform group-hover:translate-x-0.5" aria-hidden />
                  </Link>
                ) : (
                  <Link href={`/rides?${tripToParams(tripRowToFields(t))}`} className="btn-secondary w-full">
                    See matching rides
                  </Link>
                )}
                <form action={deleteTrip}>
                  <input type="hidden" name="trip_id" value={t.id} />
                  <ConfirmButton
                    className="min-h-10 text-sm text-muted underline-offset-2 hover:underline"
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
