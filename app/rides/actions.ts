"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireProfile, safeNext } from "@/lib/auth";
import { CAPACITY_XL } from "@/lib/constants";
import { intentUrl } from "@/lib/intent";
import { ensureTrip, friendlyDbError } from "@/lib/rides";
import { easternToDate, formatTime } from "@/lib/time";
import { tripFieldsForRide, tripToParams } from "@/lib/trip";

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();

function back(fd: FormData, fallback: string, params: Record<string, string>) {
  const target = safeNext(str(fd, "back"), fallback);
  const url = new URL(target, "http://x");
  url.searchParams.delete("intent");
  url.searchParams.delete("ride");
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return url.pathname + url.search;
}

/**
 * The trip to book with: the browsed trip from the ranked list, or (from a
 * ride's own page) one built from the joiner's flight time and that ride.
 */
function joinTripQuery(fd: FormData): { ok: true; tripQuery: string } | { ok: false; error: string } {
  const tripQuery = str(fd, "trip");
  if (tripQuery || !str(fd, "flight_time")) return { ok: true, tripQuery };
  const leaveAt = new Date(str(fd, "ride_leave_at"));
  if (Number.isNaN(leaveAt.getTime())) return { ok: false, error: "Something's off with this ride. Reload and try again." };
  const t = tripFieldsForRide(
    { destination: str(fd, "ride_dest"), direction: str(fd, "ride_dir") === "from" ? "from" : "to", leaveAt },
    str(fd, "flight_date"),
    str(fd, "flight_time"),
  );
  return t.ok ? { ok: true, tripQuery: tripToParams(t.fields) } : t;
}

export async function joinRide(fd: FormData) {
  const rideId = str(fd, "ride_id");
  const trip = joinTripQuery(fd);
  if (!trip.ok) redirect(back(fd, `/rides/${rideId}`, { error: trip.error }));
  const { tripQuery } = trip;
  // No account yet? A guest account is made right here, at the moment of booking,
  // and profile setup then finishes this join (lib/intent.ts).
  const { supabase, user } = await requireProfile(intentUrl(tripQuery, "join", rideId), { guest: true });

  let tripId = str(fd, "trip_id");
  if (!tripId) {
    const t = await ensureTrip(supabase, user.id, tripQuery);
    if (!t.ok) redirect(back(fd, "/trip/new", { error: t.error }));
    tripId = t.tripId;
  }
  const { error } = await supabase.rpc("join_ride", {
    p_ride_id: rideId,
    p_trip_id: tripId,
    p_leave_current: fd.get("leave_current") === "1",
  });
  if (error) redirect(back(fd, "/my", { error: friendlyDbError(error.message) }));
  revalidatePath("/my");
  redirect(`/rides/${rideId}?joined=1`);
}

export async function postRide(fd: FormData) {
  const tripQuery = str(fd, "trip");
  // No car size to pick: rides take up to 6 and the group books an XL if it gets past 4.
  const { supabase, user } = await requireProfile(intentUrl(tripQuery, "post"), { guest: true });
  const t = await ensureTrip(supabase, user.id, tripQuery);
  if (!t.ok) redirect(back(fd, "/trip/new", { error: t.error }));
  const { data, error } = await supabase.rpc("create_ride", { p_trip_id: t.tripId, p_capacity: CAPACITY_XL });
  if (error) redirect(back(fd, "/my", { error: friendlyDbError(error.message) }));
  revalidatePath("/my");
  redirect(`/rides/${data}?posted=1`);
}

export async function leaveRide(fd: FormData) {
  const { supabase } = await requireProfile();
  const { error } = await supabase.rpc("leave_ride", { p_ride_id: str(fd, "ride_id") });
  if (error) redirect(back(fd, "/my", { error: friendlyDbError(error.message) }));
  revalidatePath("/my");
  redirect("/my?notice=" + encodeURIComponent(fd.get("last") === "1" ? "Ride cancelled." : "You left the ride."));
}

export async function reportAction(fd: FormData) {
  const { supabase, user } = await requireProfile();
  const reason = str(fd, "reason").slice(0, 1000);
  const rideId = str(fd, "ride_id") || null;
  const reportedUserId = str(fd, "reported_user_id") || null;
  if (!reason) redirect(back(fd, "/my", { error: "Please say what happened." }));
  const { error } = await supabase
    .from("reports")
    .insert({ reporter_id: user.id, ride_id: rideId, reported_user_id: reportedUserId, reason });
  if (error) redirect(back(fd, "/my", { error: friendlyDbError(error.message) }));
  redirect(back(fd, "/my", { notice: "Thanks. Your report was sent to the admins." }));
}

/** The ride's creator changes when it leaves (same day). */
export async function updateRideTime(fd: FormData) {
  const rideId = str(fd, "ride_id");
  const { supabase } = await requireProfile(`/rides/${rideId}`);
  const date = str(fd, "date");
  const time = str(fd, "time");
  const fallback = `/rides/${rideId}`;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) redirect(back(fd, fallback, { error: "Pick a time." }));
  const leaveAt = easternToDate(date, time);
  if (leaveAt.getTime() <= Date.now()) redirect(back(fd, fallback, { error: "That time has already passed." }));
  const { error } = await supabase.rpc("update_ride", { p_ride_id: rideId, p_leave_at: leaveAt.toISOString() });
  if (error) redirect(back(fd, fallback, { error: friendlyDbError(error.message) }));
  revalidatePath("/my");
  redirect(back(fd, fallback, { notice: `Ride time changed to ${formatTime(leaveAt)}. Text your group so they know.` }));
}
