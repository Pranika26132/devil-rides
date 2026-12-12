"use server";

import { redirect } from "next/navigation";
import { requireUser, safeNext } from "@/lib/auth";
import { friendlyDbError } from "@/lib/rides";
import { createAdminClient } from "@/lib/supabase/admin";
import { CONTACT_FIELDS, type ContactKind } from "@/lib/types";

export interface ProfileState {
  error?: string;
  saved?: boolean;
}

function cleanContact(kind: ContactKind, raw: string): string | { error: string } {
  const v = raw.trim();
  if (!v) return "";
  if (v.length > 100) return { error: "Contact info must be under 100 characters." };
  switch (kind) {
    case "phone": {
      const digits = v.replace(/\D/g, "");
      if (digits.length < 10 || digits.length > 15) return { error: "That phone number doesn't look right." };
      return v;
    }
    case "instagram":
      return v.replace(/^@+/, "").replace(/\s/g, "");
    case "duke_email":
      return v.toLowerCase();
    default:
      return v;
  }
}

export async function saveProfile(_prev: ProfileState, formData: FormData): Promise<ProfileState> {
  const { supabase, user } = await requireUser("/profile");

  const firstName = String(formData.get("first_name") ?? "").trim();
  const classYearRaw = String(formData.get("class_year") ?? "").trim();
  if (!firstName) return { error: "Please enter your first name." };
  if (firstName.length > 40) return { error: "First name is too long." };
  const classYear = classYearRaw ? Number(classYearRaw) : null;
  if (classYear !== null && (!Number.isInteger(classYear) || classYear < 1950 || classYear > 2100)) {
    return { error: "Class year should look like 2028." };
  }

  const { error: profileError } = await supabase
    .from("profiles")
    .upsert({ id: user.id, first_name: firstName, class_year: classYear });
  if (profileError) return { error: friendlyDbError(profileError.message) };

  const keep: { user_id: string; kind: ContactKind; value: string; shared: boolean }[] = [];
  const remove: ContactKind[] = [];
  for (const { kind } of CONTACT_FIELDS) {
    const cleaned = cleanContact(kind, String(formData.get(`contact_${kind}`) ?? ""));
    if (typeof cleaned !== "string") return cleaned;
    if (cleaned) keep.push({ user_id: user.id, kind, value: cleaned, shared: formData.get(`share_${kind}`) === "on" });
    else remove.push(kind);
  }
  if (keep.length) {
    const { error } = await supabase.from("contact_methods").upsert(keep);
    if (error) return { error: friendlyDbError(error.message) };
  }
  if (remove.length) {
    await supabase.from("contact_methods").delete().eq("user_id", user.id).in("kind", remove);
  }

  const next = String(formData.get("next") ?? "");
  if (formData.get("setup") === "1") redirect(safeNext(next, "/trip/new"));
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
