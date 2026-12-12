"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireProfile } from "@/lib/auth";

export async function deleteTrip(fd: FormData) {
  const { supabase, user } = await requireProfile();
  const { error } = await supabase.from("trips").delete().eq("id", String(fd.get("trip_id"))).eq("user_id", user.id);
  revalidatePath("/my");
  redirect("/my?" + (error ? "error=" + encodeURIComponent(error.message) : "notice=" + encodeURIComponent("Trip deleted.")));
}
