// Row shapes returned by Supabase (hand-written to keep setup simple).

import type { Direction } from "./destinations";

export type ContactKind = "duke_email" | "phone" | "instagram" | "other";

export interface Profile {
  id: string;
  first_name: string;
  class_year: number | null;
  /** Confirmed @duke.edu email. Set by the database, never by the user. */
  verified: boolean;
  /** Only share contact info with verified Duke students. */
  contacts_verified_only: boolean;
}

export interface ContactMethod {
  user_id: string;
  kind: ContactKind;
  value: string;
  shared: boolean;
}

export interface Trip {
  id: string;
  user_id: string;
  destination: string;
  direction: Direction;
  departure_at: string;
  buffer_min: number;
  earliest_leave: string;
  latest_leave: string;
  created_at: string;
}

export interface Ride {
  id: string;
  creator_id: string | null;
  destination: string;
  direction: Direction;
  leave_at: string;
  capacity: number;
  /** "cancelled" = everyone left. Kept for history, hidden from the site. */
  status: "open" | "closed" | "cancelled";
  created_at: string;
}

export interface RideMember {
  ride_id: string;
  user_id: string;
  trip_id: string | null;
  earliest_leave: string;
  latest_leave: string;
  departure_at: string;
  joined_at: string;
}

/** "Alex '27" */
export function displayName(p: { first_name: string; class_year: number | null }): string {
  return p.class_year ? `${p.first_name} '${String(p.class_year).slice(-2)}` : p.first_name;
}
