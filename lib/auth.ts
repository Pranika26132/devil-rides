import { redirect } from "next/navigation";
import { isAllowedEmail } from "./duke";
import { createClient } from "./supabase/server";
import type { Profile } from "./types";

export interface SessionUser {
  id: string;
  email: string;
}

/** The signed-in user (verified JWT claims), or null. */
export async function getSessionUser() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  const user: SessionUser | null = claims?.sub
    ? { id: claims.sub, email: String(claims.email ?? "") }
    : null;
  return { supabase, user };
}

/** Only allow relative paths in ?next= so we can't be used for open redirects. */
export function safeNext(next: string | null | undefined, fallback = "/my"): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
  return next;
}

/** Signed in with a Duke email, or redirect to /login. */
export async function requireUser(nextPath = "/my") {
  const { supabase, user } = await getSessionUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(nextPath)}`);
  // Server-side Duke check (the form and the database check too).
  if (!isAllowedEmail(user.email)) {
    await supabase.auth.signOut();
    redirect("/login?error=duke");
  }
  return { supabase, user };
}

/** Setup is done once the profile has a first name. */
export function isProfileComplete(profile: Pick<Profile, "first_name"> | null | undefined): profile is Profile {
  return !!profile?.first_name?.trim();
}

/**
 * Signed in AND has finished profile setup, or redirect to setup (once).
 * A database error is thrown, never treated as "no profile", so a hiccup
 * can't send a returning student back to setup.
 */
export async function requireProfile(nextPath = "/my") {
  const ctx = await requireUser(nextPath);
  const { data: profile, error } = await ctx.supabase
    .from("profiles")
    .select("id, first_name, class_year")
    .eq("id", ctx.user.id)
    .maybeSingle<Profile>();
  if (error) throw new Error(error.message);
  if (!isProfileComplete(profile)) redirect(`/profile?setup=1&next=${encodeURIComponent(nextPath)}`);
  return { ...ctx, profile };
}
