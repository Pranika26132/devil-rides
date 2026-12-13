// Cross-device sign-in, server side. Plain functions that take their Supabase
// clients as arguments, so tests can drive them with fakes. The server actions
// in app/login/actions.ts and app/auth/confirm/actions.ts wire in real clients.

import type { EmailOtpType } from "@supabase/supabase-js";
import { isAllowedEmail, normalizeEmail } from "./duke";
import { isUuid, LOGIN_TTL_MS } from "./login";

type RpcResult<T> = PromiseLike<{ data: T | null; error: { message: string } | null }>;
type AuthResult<T = unknown> = PromiseLike<{ data: T; error: { message: string } | null }>;
type Session = { access_token: string; refresh_token: string };

/** The bits of a Supabase client these functions use. */
export interface RpcClient {
  rpc(fn: string, args: Record<string, unknown>): RpcResult<unknown>;
}
export interface OtpSender {
  auth: { signInWithOtp(args: { email: string; options: { shouldCreateUser: boolean; emailRedirectTo: string } }): AuthResult };
}
export interface OtpVerifier {
  auth: {
    verifyOtp(args: { token_hash: string; type: EmailOtpType }): AuthResult<{ session: Session | null; user: { email?: string } | null }>;
  };
}
export interface CookieSession {
  auth: {
    getClaims(): AuthResult<{ claims: { email?: string } | null } | null>;
    setSession(s: Session): AuthResult<{ user: { email?: string } | null }>;
    signOut(args?: { scope: "local" }): PromiseLike<unknown>;
  };
}

export function friendlyAuthError(message: string): string {
  if (/schema cache|could not find the function|does not exist/i.test(message)) {
    return "Sign-in is being set up right now. Try again in a few minutes.";
  }
  if (/duke\.edu|database error/i.test(message)) return "Only @duke.edu email addresses can sign in.";
  if (/too many|rate limit|security purposes/i.test(message)) return "Too many sign-in emails were sent. Wait a minute and try again.";
  if (/expired|invalid|not found|otp/i.test(message)) return "That sign-in link has expired or was already used. Send yourself a new one.";
  return message;
}

/** A 32-byte random secret, base64url. */
export function newSecret(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export type StartResult = { ok: true; id: string; secret: string; email: string; expiresAt: number } | { ok: false; error: string };

/** Step 1: create the pending request and email the link for it. */
export async function startLoginFlow(
  deps: { anon: RpcClient & OtpSender; siteUrl: string; secret?: string; now?: number },
  rawEmail: string,
): Promise<StartResult> {
  const email = normalizeEmail(rawEmail);
  if (!isAllowedEmail(email)) return { ok: false, error: "Please use your @duke.edu email address." };
  const secret = deps.secret ?? newSecret();

  const { data: id, error } = await deps.anon.rpc("create_login_request", { p_email: email, p_secret: secret });
  if (error || typeof id !== "string") return { ok: false, error: friendlyAuthError(error?.message ?? "Couldn't start sign-in.") };

  // The email template builds its button from {{ .RedirectTo }}, so the link
  // carries the request id: /auth/confirm/<id>?token_hash=…
  const { error: sendError } = await deps.anon.auth.signInWithOtp({
    email,
    options: { shouldCreateUser: true, emailRedirectTo: `${deps.siteUrl}/auth/confirm/${id}` },
  });
  if (sendError) return { ok: false, error: friendlyAuthError(sendError.message) };
  return { ok: true, id, secret, email, expiresAt: (deps.now ?? Date.now()) + LOGIN_TTL_MS };
}

export type PollStatus = "done" | "pending" | "expired" | "invalid";

/**
 * Step 3/4, in the waiting browser. Done if this browser already has a
 * session (link opened here), or if another device approved: then the secret
 * is exchanged for that session, which is set as this browser's cookies.
 */
export async function pollLoginFlow(deps: { anon: RpcClient; cookie: CookieSession }, id: string, secret: string): Promise<PollStatus> {
  const { data: current } = await deps.cookie.auth.getClaims();
  if (current?.claims && isAllowedEmail(current.claims.email)) return "done";
  if (!isUuid(id) || !secret) return "invalid";

  const { data, error } = await deps.anon.rpc("claim_login_request", { p_id: id, p_secret: secret });
  if (error) return "pending"; // network blip: keep polling
  const row = (Array.isArray(data) ? data[0] : data) as { status?: string; access_token?: string; refresh_token?: string } | null;
  switch (row?.status) {
    case "approved": {
      if (!row.access_token || !row.refresh_token) return "invalid";
      const { data: set, error: setError } = await deps.cookie.auth.setSession({
        access_token: row.access_token,
        refresh_token: row.refresh_token,
      });
      if (setError || !isAllowedEmail(set.user?.email)) {
        await deps.cookie.auth.signOut({ scope: "local" });
        return "invalid";
      }
      return "done";
    }
    case "pending":
      return "pending";
    case "claimed":
    case "expired":
      return "expired";
    default:
      return "invalid";
  }
}

export type ConfirmResult = { ok: true } | { ok: false; error: string };

/** Link opened in the same browser, or "Sign in on this phone instead": sign in here. */
export async function confirmHereFlow(deps: { cookie: CookieSession & OtpVerifier }, tokenHash: string, type: EmailOtpType): Promise<ConfirmResult> {
  if (!tokenHash) return { ok: false, error: "This sign-in link is incomplete. Send yourself a new one." };
  const { data, error } = await deps.cookie.auth.verifyOtp({ token_hash: tokenHash, type });
  if (error) return { ok: false, error: friendlyAuthError(error.message) };
  if (!isAllowedEmail(data.user?.email)) {
    await deps.cookie.auth.signOut({ scope: "local" });
    return { ok: false, error: "Only @duke.edu email addresses can sign in." };
  }
  return { ok: true };
}

/**
 * Link opened on another device: verify it without signing this device in,
 * then hand that session to the request, as the email's owner. The database
 * only accepts it for that owner's own pending, unexpired request.
 */
export async function approveOtherDeviceFlow(
  deps: { stateless: OtpVerifier; authedAs: (accessToken: string) => RpcClient },
  id: string,
  tokenHash: string,
  type: EmailOtpType,
): Promise<ConfirmResult> {
  if (!isUuid(id) || !tokenHash) return { ok: false, error: "This sign-in link is incomplete. Send yourself a new one." };
  const { data, error } = await deps.stateless.auth.verifyOtp({ token_hash: tokenHash, type });
  if (error || !data.session) return { ok: false, error: friendlyAuthError(error?.message ?? "invalid") };
  if (!isAllowedEmail(data.user?.email)) return { ok: false, error: "Only @duke.edu email addresses can sign in." };

  const { data: approved, error: rpcError } = await deps.authedAs(data.session.access_token).rpc("approve_login_request", {
    p_id: id,
    p_access_token: data.session.access_token,
    p_refresh_token: data.session.refresh_token,
  });
  if (rpcError || approved !== true) {
    return { ok: false, error: "That sign-in request has expired. Go back to your other device and send a new link." };
  }
  return { ok: true };
}
