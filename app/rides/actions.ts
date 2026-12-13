"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireProfile, safeNext } from "@/lib/auth";
import { CAPACITY_XL } from "@/lib/constants";
import { ensureTrip, friendlyDbError } from "@/lib/rides";

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();

function back(fd: FormData, fallback: string, params: Record<string, string>) {
  const target = safeNext(str(fd, "back"), fallback);
  const url = new URL(target, "http://x");
  url.searchParams.delete("intent");
  url.searchParams.delete("ride");
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return url.pathname + url.search;
}

/** Where to send the user back to, with what they were trying to do. */
function intentUrl(tripQuery: string, intent: string, rideId?: string) {
  return `/rides?${tripQuery}&intent=${intent}${rideId ? `&ride=${rideId}` : ""}`;
}

export async function joinRide(fd: FormData) {
  const tripQuery = str(fd, "trip");
  const rideId = str(fd, "ride_id");
  // No account yet? A guest account is made right here, at the moment of booking.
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
  redirect("/my?notice=" + encodeURIComponent("You left the ride."));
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
