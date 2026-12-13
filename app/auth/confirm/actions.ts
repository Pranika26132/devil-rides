"use server";

import type { EmailOtpType } from "@supabase/supabase-js";
import { approveOtherDeviceFlow, confirmHereFlow, type ConfirmResult } from "@/lib/login-flow";
import { createClient } from "@/lib/supabase/server";
import { createClientAs, createStatelessClient } from "@/lib/supabase/stateless";

const otpType = (t: string): EmailOtpType => (t === "magiclink" || t === "signup" ? t : "email");

/**
 * Sign in on THIS device. Only runs when the student taps the button, so
 * Duke's email scanner opening the link can't use it up.
 */
export async function confirmHere(tokenHash: string, type: string): Promise<ConfirmResult> {
  return confirmHereFlow({ cookie: await createClient() }, tokenHash, otpType(type));
}

/** Approve the sign-in waiting on another device. This device stays signed out. */
export async function approveOtherDevice(id: string, tokenHash: string, type: string): Promise<ConfirmResult> {
  return approveOtherDeviceFlow({ stateless: createStatelessClient(), authedAs: createClientAs }, id, tokenHash, otpType(type));
}
