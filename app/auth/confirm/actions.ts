"use server";

import type { EmailOtpType } from "@supabase/supabase-js";
import { confirmFlow, type ConfirmResult } from "@/lib/login-flow";
import { createClient } from "@/lib/supabase/server";

const otpType = (t: string): EmailOtpType => (t === "magiclink" || t === "signup" || t === "email_change" ? t : "email");

/**
 * Sign in on THIS device. Only runs when the student taps the button, so
 * Duke's email scanner opening the link can't use it up.
 */
export async function confirmSignIn(tokenHash: string, type: string): Promise<ConfirmResult> {
  return confirmFlow({ cookie: await createClient() }, tokenHash, otpType(type));
}
