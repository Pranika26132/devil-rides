"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { completeIntent } from "@/lib/intent";
import { requireUser, safeNext } from "@/lib/auth";
import { normalizeInstagram } from "@/lib/contacts";
import { isAllowedEmail } from "@/lib/duke";
import { friendlyDbError } from "@/lib/rides";
import { createAdminClient } from "@/lib/supabase/admin";

export interface ProfileState {
  error?: string;
  saved?: boolean;
}

export async function saveProfile(_prev: ProfileState, formData: FormData): Promise<ProfileState> {
  const { supabase, user } = await requireUser("/profile");

  const firstName = String(formData.get("first_name") ?? "").trim();
  if (!firstName) return { error: "Please enter your first name." };
  if (firstName.length > 40) return { error: "First name is too long." };

  const phone = String(formData.get("phone") ?? "").trim();
  if (phone) {
    const digits = phone.replace(/\D/g, "");
    if (digits.length < 10 || digits.length > 15) return { error: "That phone number doesn't look right." };
  }
  const igRaw = String(formData.get("instagram") ?? "").trim();
  const instagram = igRaw ? normalizeInstagram(igRaw) : null;
  if (igRaw && !instagram) return { error: "That Instagram handle doesn't look right." };

  // The database decides who's verified (and ignores the toggle for guests).
  const { data: current } = await supabase.from("profiles").select("verified").eq("id", user.id).maybeSingle<{ verified: boolean }>();
  const hasDukeEmail = !user.isAnonymous && isAllowedEmail(user.email);
  const verified = !!current?.verified || hasDukeEmail;
  if (!verified && !phone && !instagram) {
    return { error: "Add a phone number or Instagram so your ride group can reach you." };
  }

  const { error: profileError } = await supabase.from("profiles").upsert({
    id: user.id,
    first_name: firstName,
    contacts_verified_only: verified && formData.get("contacts_verified_only") === "on",
  });
  if (profileError) return { error: friendlyDbError(profileError.message) };

  // Your Duke email (once verified) is always shared with your ride group; phone and Instagram if you add them.
  const rows: { user_id: string; kind: string; value: string; shared: boolean }[] = [];
  if (hasDukeEmail) rows.push({ user_id: user.id, kind: "duke_email", value: user.email.toLowerCase(), shared: true });
  if (phone) rows.push({ user_id: user.id, kind: "phone", value: phone, shared: true });
  if (instagram) rows.push({ user_id: user.id, kind: "instagram", value: instagram, shared: true });
  if (rows.length) {
    const { error } = await supabase.from("contact_methods").upsert(rows);
    if (error) return { error: friendlyDbError(error.message) };
  }
  const remove = ["other", ...(phone ? [] : ["phone"]), ...(instagram ? [] : ["instagram"])];
  await supabase.from("contact_methods").delete().eq("user_id", user.id).in("kind", remove);

  const next = String(formData.get("next") ?? "");
  if (formData.get("setup") === "1") {
    // They tapped Join or Post before setup: do it now instead of sending them back to tap again.
    const done = await completeIntent(supabase, user.id, safeNext(next, ""));
    if (done) {
      revalidatePath("/my");
      redirect(done);
    }
  }
  if (formData.get("setup") === "1" || next) redirect(safeNext(next, "/my"));
  return { saved: true };
}

/**
 * Deletes the auth user; the database cascades to their profile, contacts, trips
 * and memberships. Rides stay: handed to another member, or marked cancelled.
 */
export async function deleteAccount() {
  const { supabase, user } = await requireUser("/profile");
  let admin;
  try {
    admin = createAdminClient();
  } catch {
    redirect("/profile?error=delete-config");
  }
  const { error } = await admin.auth.admin.deleteUser(user.id);
  if (error) redirect("/profile?error=delete");
  await supabase.auth.signOut();
  redirect("/?deleted=1");
}
