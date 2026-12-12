"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireProfile, safeNext } from "@/lib/auth";
import { ensureTrip, friendlyDbError } from "@/lib/rides";
import { easternToDate } from "@/lib/time";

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
  // Signing in happens here, at the moment of booking.
  const { supabase, user } = await requireProfile(intentUrl(tripQuery, "join", rideId));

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

export async function expressInterest(fd: FormData) {
  const tripQuery = str(fd, "trip");
  const rideId = str(fd, "ride_id");
  const { supabase, user } = await requireProfile(intentUrl(tripQuery, "interest", rideId));
  const t = await ensureTrip(supabase, user.id, tripQuery);
  if (!t.ok) redirect(back(fd, "/trip/new", { error: t.error }));
  const { error } = await supabase.rpc("express_interest", { p_ride_id: rideId, p_trip_id: t.tripId });
  if (error) redirect(back(fd, "/my", { error: friendlyDbError(error.message) }));
  redirect(back(fd, "/my", { notice: "We told the ride's organizer you're interested." }));
}

export async function withdrawInterest(fd: FormData) {
  const { supabase, user } = await requireProfile();
  await supabase.from("ride_interest").delete().eq("ride_id", str(fd, "ride_id")).eq("user_id", user.id);
  redirect(back(fd, "/my", {}));
}

export async function postRide(fd: FormData) {
  const tripQuery = str(fd, "trip");
  const capacity = Number(str(fd, "capacity")) === 6 ? 6 : 4;
  const { supabase, user } = await requireProfile(intentUrl(tripQuery, capacity === 6 ? "post-xl" : "post"));
  const t = await ensureTrip(supabase, user.id, tripQuery);
  if (!t.ok) redirect(back(fd, "/trip/new", { error: t.error }));
  const { data, error } = await supabase.rpc("create_ride", { p_trip_id: t.tripId, p_capacity: capacity });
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

/** Creator edits: leave time (Eastern "YYYY-MM-DDTHH:MM"), capacity, open/closed. */
export async function updateRide(fd: FormData) {
  const { supabase } = await requireProfile();
  const rideId = str(fd, "ride_id");
  const leaveLocal = str(fd, "leave_at_local");
  const leaveIso = str(fd, "leave_at_iso");
  let leaveAt: string | null = null;
  try {
    if (leaveIso) leaveAt = new Date(leaveIso).toISOString();
    else if (leaveLocal) {
      const [d, t] = leaveLocal.split("T");
      leaveAt = easternToDate(d, t.slice(0, 5)).toISOString();
    }
  } catch {
    redirect(`/rides/${rideId}?error=` + encodeURIComponent("That time doesn't look right."));
  }
  if (leaveAt && new Date(leaveAt) < new Date()) {
    redirect(`/rides/${rideId}?error=` + encodeURIComponent("Pick a time in the future."));
  }
  const cap = str(fd, "capacity");
  const status = str(fd, "status");
  const { error } = await supabase.rpc("update_ride", {
    p_ride_id: rideId,
    p_leave_at: leaveAt,
    p_capacity: cap ? (Number(cap) === 6 ? 6 : 4) : null,
    p_status: status === "open" || status === "closed" ? status : null,
  });
  if (error) redirect(`/rides/${rideId}?error=` + encodeURIComponent(friendlyDbError(error.message)));
  redirect(`/rides/${rideId}?notice=` + encodeURIComponent("Ride updated."));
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
