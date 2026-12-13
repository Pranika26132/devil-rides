"use server";

import { redirect } from "next/navigation";
import { requireUser, safeNext } from "@/lib/auth";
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

  const { error: profileError } = await supabase.from("profiles").upsert({ id: user.id, first_name: firstName });
  if (profileError) return { error: friendlyDbError(profileError.message) };

  // Duke email is always shared with your ride group; phone too if you add it.
  const rows = [{ user_id: user.id, kind: "duke_email", value: user.email.toLowerCase(), shared: true }];
  if (phone) rows.push({ user_id: user.id, kind: "phone", value: phone, shared: true });
  const { error } = await supabase.from("contact_methods").upsert(rows);
  if (error) return { error: friendlyDbError(error.message) };
  const remove = phone ? ["instagram", "other"] : ["phone", "instagram", "other"];
  await supabase.from("contact_methods").delete().eq("user_id", user.id).in("kind", remove);

  const next = String(formData.get("next") ?? "");
  if (formData.get("setup") === "1" || next) redirect(safeNext(next, "/my"));
  return { saved: true };
}

/** Deletes the auth user; the database cascades to every row they own. */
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
