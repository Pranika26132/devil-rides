// Matching thresholds and other tunable numbers live here.

/**
 * Rides up to this many minutes outside your window get the softer tier:
 * "a little early" (going to the airport) or "a little later" (coming back).
 */
export const EARLY_TIER_MAX_MINUTES = 45;
/** Rides further off than this (e.g. the day before a flight) aren't shown as matches at all. */
export const STRETCH_MAX_MINUTES = 6 * 60;

/** Default flexibility going out: earliest leave time = latest leave time − this. */
export const DEFAULT_FLEXIBILITY_MINUTES = 120;

/** Default flexibility coming back: latest I'd wait = ready time + this. */
export const DEFAULT_RETURN_WAIT_MINUTES = 60;

/** How far apart (in hours) a ride and a trip can be and still be listed together. */
export const MATCH_SEARCH_HOURS = 24;

/**
 * Car sizes. Every ride holds up to CAPACITY_XL people; once it has more than
 * CAPACITY_STANDARD, the group needs to book an XL.
 */
export const CAPACITY_STANDARD = 4;
export const CAPACITY_XL = 6;

/** Basic rate limits (per user, per rolling hour). Mirrored in the SQL migration. */
export const MAX_TRIPS_PER_HOUR = 10;
export const MAX_RIDES_PER_HOUR = 5;

export const TIMEZONE = "America/New_York";

/** The landing-page "X Duke students have used…" counter only appears once at least this many have signed up. */
export const PUBLIC_COUNTER_MIN = 10;

/** Cookie set when a guest dismisses the "Verify your Duke email" banner. */
export const VERIFY_BANNER_COOKIE = "verify_banner_dismissed";
/** The banner comes back after this many days. */
export const VERIFY_BANNER_SNOOZE_DAYS = 3;
