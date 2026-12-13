import type { SupabaseClient } from "@supabase/supabase-js";
import { CAPACITY_XL } from "./constants";
import { ensureTrip, friendlyDbError } from "./rides";

/** Where to come back to after setup, carrying what the user tapped. */
export function intentUrl(tripQuery: string, intent: "join" | "post", rideId?: string): string {
  return `/rides?${tripQuery}&intent=${intent}${rideId ? `&ride=${encodeURIComponent(rideId)}` : ""}`;
}

/** Read an intentUrl back. Null if `next` isn't one. */
export function parseIntent(next: string): { intent: "join" | "post"; rideId?: string; tripQuery: string; back: string } | null {
  if (!next.startsWith("/rides?")) return null;
  const url = new URL(next, "http://x");
  const intent = url.searchParams.get("intent");
  const rideId = url.searchParams.get("ride") ?? undefined;
  if (intent !== "join" && intent !== "post") return null;
  if (intent === "join" && !rideId) return null;
  url.searchParams.delete("intent");
  url.searchParams.delete("ride");
  return { intent, rideId, tripQuery: url.searchParams.toString(), back: url.pathname + url.search };
}

/**
 * Finish the join/post the user tapped before profile setup, so setup leads
 * straight into the ride instead of back to the list. Returns where to go.
 */
export async function completeIntent(supabase: SupabaseClient, userId: string, next: string): Promise<string | null> {
  const parsed = parseIntent(next);
  if (!parsed) return null;
  const withError = (msg: string) => `${parsed.back}${parsed.back.includes("?") ? "&" : "?"}error=${encodeURIComponent(msg)}`;

  const t = await ensureTrip(supabase, userId, parsed.tripQuery);
  if (!t.ok) return withError(t.error);

  if (parsed.intent === "post") {
    const { data, error } = await supabase.rpc("create_ride", { p_trip_id: t.tripId, p_capacity: CAPACITY_XL });
    if (error) return withError(friendlyDbError(error.message));
    return `/rides/${data}?posted=1`;
  }
  const { error } = await supabase.rpc("join_ride", { p_ride_id: parsed.rideId, p_trip_id: t.tripId, p_leave_current: false });
  if (error) return withError(friendlyDbError(error.message));
  return `/rides/${parsed.rideId}?joined=1`;
}
