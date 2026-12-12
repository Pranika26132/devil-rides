// Matching thresholds and other tunable numbers live here.

/** Rides leaving up to this many minutes before your earliest time are "a little early". */
export const EARLY_TIER_MAX_MINUTES = 45;

/** Default flexibility: earliest leave time = latest leave time − this. */
export const DEFAULT_FLEXIBILITY_MINUTES = 120;

/** How far apart (in hours) a ride and a trip can be and still be listed together. */
export const MATCH_SEARCH_HOURS = 24;

/** Car sizes. */
export const CAPACITY_STANDARD = 4;
export const CAPACITY_XL = 6;

/** Basic rate limits (per user, per rolling hour). Mirrored in the SQL migration. */
export const MAX_TRIPS_PER_HOUR = 10;
export const MAX_RIDES_PER_HOUR = 5;

export const TIMEZONE = "America/New_York";

/** The landing-page "X Duke students have used…" counter only appears once at least this many have signed up. */
export const PUBLIC_COUNTER_MIN = 10;
