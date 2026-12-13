"use server";

import { isAllowedEmail } from "@/lib/duke";
import { createClient } from "@/lib/supabase/server";

/**
 * The browser just made a guest account (Supabase anonymous sign-in, done in
 * the browser so Supabase's per-IP limit applies to the visitor, not to our
 * server). Store that session in this site's long-lived httpOnly cookies.
 */
export async function adoptGuestSession(accessToken: string, refreshToken: string): Promise<{ ok: boolean; error?: string }> {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
  if (error || !data.user) return { ok: false, error: "Couldn't start your session. Please try again." };
  if (!data.user.is_anonymous && !isAllowedEmail(data.user.email)) {
    await supabase.auth.signOut({ scope: "local" });
    return { ok: false, error: "Only @duke.edu email addresses can use this app." };
  }
  return { ok: true };
}
