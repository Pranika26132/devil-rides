import { redirect } from "next/navigation";
import { isAllowedEmail } from "./duke";
import { createClient } from "./supabase/server";
import type { Profile } from "./types";

export interface SessionUser {
  id: string;
  email: string;
  /** A guest account (Supabase anonymous sign-in): no email yet. */
  isAnonymous: boolean;
}

/** The signed-in user (verified JWT claims), or null. Guests count as signed in. */
export async function getSessionUser() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  const user: SessionUser | null = claims?.sub
    ? { id: claims.sub, email: String(claims.email ?? ""), isAnonymous: claims.is_anonymous === true }
    : null;
  return { supabase, user };
}

/** Only allow relative paths in ?next= so we can't be used for open redirects. */
export function safeNext(next: string | null | undefined, fallback = "/my"): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
  return next;
}

/** Where to send someone with no session: a guest account is made in their browser, then profile setup. */
export function startUrl(nextPath: string): string {
  return `/start?next=${encodeURIComponent(nextPath)}`;
}

/**
 * Signed in (guest or Duke email), or redirect. Pages send signed-out visitors
 * to /login (which offers "continue without an email"); joining or posting
 * passes `{ guest: true }` to make a guest account silently instead.
 */
export async function requireUser(nextPath = "/my", opts: { guest?: boolean } = {}) {
  const { supabase, user } = await getSessionUser();
  if (!user) redirect(opts.guest ? startUrl(nextPath) : `/login?next=${encodeURIComponent(nextPath)}`);
  // Server-side Duke check for email accounts (the database checks too).
  if (!user.isAnonymous && !isAllowedEmail(user.email)) {
    await supabase.auth.signOut();
    redirect("/login?error=duke");
  }
  return { supabase, user };
}

/** Setup is done once the profile has a first name and there's a way to reach them. */
export function isProfileComplete(
  profile: Pick<Profile, "first_name"> | null | undefined,
  contactCount: number,
): profile is Profile {
  return !!profile?.first_name?.trim() && contactCount > 0;
}

export const PROFILE_SELECT = "id, first_name, class_year, verified, contacts_verified_only";

/**
 * Signed in AND has finished profile setup, or redirect to setup (once).
 * A database error is thrown, never treated as "no profile", so a hiccup
 * can't send a returning student back to setup.
 */
export async function requireProfile(nextPath = "/my", opts: { guest?: boolean } = {}) {
  const ctx = await requireUser(nextPath, opts);
  const [{ data: profile, error }, { count, error: countError }] = await Promise.all([
    ctx.supabase.from("profiles").select(PROFILE_SELECT).eq("id", ctx.user.id).maybeSingle<Profile>(),
    ctx.supabase.from("contact_methods").select("kind", { count: "exact", head: true }).eq("user_id", ctx.user.id),
  ]);
  if (error) throw new Error(error.message);
  if (countError) throw new Error(countError.message);
  if (!isProfileComplete(profile, count ?? 0)) redirect(`/profile?setup=1&next=${encodeURIComponent(nextPath)}`);
  return { ...ctx, profile };
}
