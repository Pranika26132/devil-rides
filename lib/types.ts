// Row shapes returned by Supabase (hand-written to keep setup simple).

export type ContactKind = "duke_email" | "phone" | "instagram" | "snapchat" | "other";

export interface Profile {
  id: string;
  first_name: string;
  class_year: number | null;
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
  pickup_spot: string;
  pickup_note: string | null;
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
  pickup_spot: string;
  pickup_note: string | null;
  leave_at: string;
  capacity: number;
  status: "open" | "closed";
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

export const CONTACT_FIELDS: { kind: ContactKind; label: string; placeholder: string; inputMode?: "tel" | "email" | "text" }[] = [
  { kind: "duke_email", label: "Duke email", placeholder: "netid@duke.edu", inputMode: "email" },
  { kind: "phone", label: "Phone", placeholder: "(919) 555-0123", inputMode: "tel" },
  { kind: "instagram", label: "Instagram", placeholder: "@handle" },
  { kind: "snapchat", label: "Snapchat", placeholder: "username" },
  { kind: "other", label: "GroupMe / other", placeholder: "e.g. GroupMe: Alex Smith" },
];

/** "Alex '27" */
export function displayName(p: { first_name: string; class_year: number | null }): string {
  return p.class_year ? `${p.first_name} '${String(p.class_year).slice(-2)}` : p.first_name;
}
