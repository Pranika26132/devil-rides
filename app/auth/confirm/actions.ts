"use server";

import type { EmailOtpType } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import { safeNext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

/**
 * Finishes sign-in from the email link. This runs only when the student taps
 * the button, so email security scanners that "pre-click" links (common with
 * Duke's Microsoft 365) can't use up the one-time link.
 */
export async function confirmSignIn(formData: FormData) {
  const tokenHash = String(formData.get("token_hash") ?? "");
  const type = String(formData.get("type") ?? "email") as EmailOtpType;
  const code = String(formData.get("code") ?? "");
  const next = safeNext(String(formData.get("next") ?? ""));
  const supabase = await createClient();

  let ok = false;
  if (tokenHash) {
    const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
    ok = !error;
  } else if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    ok = !error;
  }
  redirect(ok ? next : "/login?error=link");
}
