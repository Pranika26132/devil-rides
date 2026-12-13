"use server";

import { redirect } from "next/navigation";
import { safeNext } from "@/lib/auth";
import { isAllowedEmail, normalizeEmail } from "@/lib/duke";
import { siteUrl } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";

export interface LoginState {
  step: "email" | "code";
  email?: string;
  error?: string;
  message?: string;
}

function friendlyAuthError(message: string): string {
  if (/database error|duke\.edu/i.test(message)) return "Only @duke.edu email addresses can sign in.";
  if (/rate limit|too many|security purposes/i.test(message)) {
    return "Too many sign-in emails were sent. Wait a minute and try again.";
  }
  if (/expired|invalid/i.test(message)) return "That code is wrong or has expired. Check the newest email, or send a new code.";
  return message;
}

export async function sendCode(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const email = normalizeEmail(String(formData.get("email") ?? ""));
  const next = safeNext(String(formData.get("next") ?? ""));
  // Server-side Duke check.
  if (!isAllowedEmail(email)) {
    return { step: "email", email, error: "Please use your @duke.edu email address." };
  }
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: {
      shouldCreateUser: true,
      emailRedirectTo: `${siteUrl()}/auth/confirm?next=${encodeURIComponent(next)}`,
    },
  });
  if (error) return { step: "email", email, error: friendlyAuthError(error.message) };
  return { step: "code", email, message: `We sent a sign-in email to ${email}.` };
}

export async function verifyCode(prev: LoginState, formData: FormData): Promise<LoginState> {
  const email = normalizeEmail(String(formData.get("email") ?? ""));
  const token = String(formData.get("code") ?? "").replace(/\D/g, "");
  const next = safeNext(String(formData.get("next") ?? ""));
  if (!isAllowedEmail(email)) return { step: "email", error: "Please use your @duke.edu email address." };
  if (token.length < 6) return { ...prev, step: "code", email, error: "Enter the code from the email." };

  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ email, token, type: "email" });
  if (error) return { step: "code", email, error: friendlyAuthError(error.message) };
  redirect(next);
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/");
}
