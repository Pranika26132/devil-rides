"use server";

import { getSessionUser } from "@/lib/auth";
import { isAllowedEmail, normalizeEmail } from "@/lib/duke";
import { siteUrl } from "@/lib/env";
import { friendlyAuthError } from "@/lib/login-flow";

export type VerifyStart = { ok: true; email: string } | { ok: false; error: string; signIn?: boolean };

/**
 * Add a Duke email to THIS account (guest → verified). Supabase emails a link;
 * clicking it confirms the address on the same account, so rides and profile stay.
 */
export async function startVerify(rawEmail: string): Promise<VerifyStart> {
  const { supabase, user } = await getSessionUser();
  if (!user) return { ok: false, error: "Your session ended. Refresh the page and try again." };
  if (!user.isAnonymous) return { ok: false, error: "Your account is already verified." };
  const email = normalizeEmail(rawEmail);
  if (!isAllowedEmail(email)) return { ok: false, error: "Please use your @duke.edu email address." };

  const { error } = await supabase.auth.updateUser({ email }, { emailRedirectTo: `${siteUrl()}/auth/confirm` });
  if (error) {
    if (/already (been )?registered|already exists|email_exists/i.test(error.message + (error.code ?? ""))) {
      return {
        ok: false,
        signIn: true,
        error:
          "That Duke email already has a Devil Rides account. You can sign in with it instead, but this guest account's rides won't move over.",
      };
    }
    return { ok: false, error: friendlyAuthError(error.message) };
  }
  return { ok: true, email };
}

/** Polled by the verify page: has the link been clicked yet? Refreshes this browser's token when it has. */
export async function checkVerified(): Promise<boolean> {
  const { supabase, user } = await getSessionUser();
  if (!user) return false;
  if (!user.isAnonymous) return true;
  const { data } = await supabase.from("profiles").select("verified").eq("id", user.id).maybeSingle<{ verified: boolean }>();
  let verified = !!data?.verified;
  if (!verified) {
    // No profile yet (verified before finishing setup): ask Auth directly.
    const { data: u } = await supabase.auth.getUser();
    verified = !!u.user && !u.user.is_anonymous && !!u.user.email_confirmed_at;
  }
  if (verified) await supabase.auth.refreshSession(); // swap the guest token for one with the email
  return verified;
}
