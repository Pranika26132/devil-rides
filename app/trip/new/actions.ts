"use server";

import { redirect } from "next/navigation";
import { requireProfile } from "@/lib/auth";
import { getPickupSpot } from "@/lib/destinations";
import { parseTrip } from "@/lib/trip";

export interface TripState {
  error?: string;
}

export async function createTrip(_prev: TripState, formData: FormData): Promise<TripState> {
  const { supabase, user } = await requireProfile("/trip/new");
  const get = (k: string) => String(formData.get(k) ?? "").trim();

  const pickupSpot = get("pickup_spot");
  const pickupNote = get("pickup_note").slice(0, 80);
  if (!getPickupSpot(pickupSpot)) return { error: "Pick a pickup spot." };
  if (pickupSpot === "other" && !pickupNote) return { error: "Tell people where to meet you." };

  const parsed = parseTrip({
    destination: get("destination"),
    pickupSpot,
    pickupNote,
    date: get("date"),
    departureTime: get("departure_time"),
    bufferMinutes: Number(get("buffer_min")),
    earliestTime: get("earliest_time"),
  });
  if (!parsed.ok) return { error: parsed.error };

  const { data, error } = await supabase
    .from("trips")
    .insert({
      user_id: user.id,
      destination: get("destination"),
      pickup_spot: pickupSpot,
      pickup_note: pickupSpot === "other" ? pickupNote : null,
      departure_at: parsed.departure.toISOString(),
      buffer_min: parsed.bufferMinutes,
      earliest_leave: parsed.window.earliest.toISOString(),
      latest_leave: parsed.window.latest.toISOString(),
    })
    .select("id")
    .single();
  if (error) return { error: error.message };

  redirect(`/rides?trip=${data.id}`);
}
