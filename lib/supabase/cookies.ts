import type { CookieOptionsWithName } from "@supabase/ssr";

/** Browsers cap cookie lifetimes at 400 days; each refresh re-stamps them. */
export const AUTH_COOKIE_MAX_AGE = 400 * 24 * 60 * 60;

/**
 * Auth cookie settings for every Supabase server client (proxy, pages,
 * actions). Long-lived so students stay signed in across visits and browser
 * restarts; only "Log out" clears them. httpOnly because no browser code
 * reads the session.
 */
export const AUTH_COOKIE_OPTIONS: CookieOptionsWithName = {
  path: "/",
  sameSite: "lax",
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  maxAge: AUTH_COOKIE_MAX_AGE,
};
