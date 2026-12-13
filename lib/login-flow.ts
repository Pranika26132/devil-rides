// Sign-in, server side. Plain functions that take their Supabase clients as
// arguments, so tests can drive them with fakes. The server actions in
// app/login/actions.ts and app/auth/confirm/actions.ts wire in real clients.

import type { EmailOtpType } from "@supabase/supabase-js";
import { isAllowedEmail, normalizeEmail } from "./duke";
import { encodeNext } from "./login";

type AuthResult<T = unknown> = PromiseLike<{ data: T; error: { message: string } | null }>;

/** The bits of a Supabase client these functions use. */
export interface OtpSender {
  auth: { signInWithOtp(args: { email: string; options: { shouldCreateUser: boolean; emailRedirectTo: string } }): AuthResult };
}
export interface CookieSession {
  auth: {
    verifyOtp(args: { token_hash: string; type: EmailOtpType }): AuthResult<{ user: { email?: string } | null }>;
    getClaims(): AuthResult<{ claims: { email?: string } | null } | null>;
    signOut(args?: { scope: "local" }): PromiseLike<unknown>;
  };
}

export function friendlyAuthError(message: string): string {
  if (/duke\.edu|database error/i.test(message)) return "Only @duke.edu email addresses can sign in.";
  if (/too many|rate limit|security purposes/i.test(message)) return "Too many sign-in emails were sent. Wait a minute and try again.";
  if (/expired|invalid|not found|otp/i.test(message)) return "That sign-in link has expired or was already used.";
  return message;
}

/**
 * The link's address before the template adds ?token_hash=…: /auth/confirm,
 * or /auth/confirm/<where you were> so whichever device opens it returns there.
 */
export function confirmUrl(siteUrl: string, next: string): string {
  return next && next !== "/my" ? `${siteUrl}/auth/confirm/${encodeNext(next)}` : `${siteUrl}/auth/confirm`;
}

export type StartResult = { ok: true; email: string } | { ok: false; error: string };

/** Email a sign-in link. */
export async function startLoginFlow(deps: { anon: OtpSender; siteUrl: string }, rawEmail: string, next = "/my"): Promise<StartResult> {
  const email = normalizeEmail(rawEmail);
  if (!isAllowedEmail(email)) return { ok: false, error: "Please use your @duke.edu email address." };
  const { error } = await deps.anon.auth.signInWithOtp({
    email,
    options: { shouldCreateUser: true, emailRedirectTo: confirmUrl(deps.siteUrl, next) },
  });
  if (error) return { ok: false, error: friendlyAuthError(error.message) };
  return { ok: true, email };
}

export type ConfirmResult = { ok: true } | { ok: false; error: string };

/** "Sign in" tapped on the link page: sign in this device. */
export async function confirmFlow(deps: { cookie: CookieSession }, tokenHash: string, type: EmailOtpType): Promise<ConfirmResult> {
  if (!tokenHash) return { ok: false, error: "This sign-in link is incomplete." };
  const { data, error } = await deps.cookie.auth.verifyOtp({ token_hash: tokenHash, type });
  if (error) return { ok: false, error: friendlyAuthError(error.message) };
  if (!isAllowedEmail(data.user?.email)) {
    await deps.cookie.auth.signOut({ scope: "local" });
    return { ok: false, error: "Only @duke.edu email addresses can sign in." };
  }
  return { ok: true };
}

/** The waiting tab asks whether this browser is signed in now. */
export async function isSignedInFlow(deps: { cookie: CookieSession }): Promise<boolean> {
  const { data } = await deps.cookie.auth.getClaims();
  return !!data?.claims && isAllowedEmail(data.claims.email);
}
