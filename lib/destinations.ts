// ─────────────────────────────────────────────────────────────────────────────
// Destinations and pickup spots. Edit this file to change where Duber goes.
//
// Adding a destination: add an entry to DESTINATIONS below. The database stores
// the `id` as plain text, so no migration is needed.
// Coordinates are approximate; they are only used to prefill Uber/Lyft.
// ─────────────────────────────────────────────────────────────────────────────

export type DestinationKind = "airport" | "train" | "bus";

export interface BufferOption {
  label: string;
  minutes: number;
}

export interface FareEstimate {
  /** Rough total for the whole car, including tip, in dollars. */
  maxTotal: number;
  /** Optional low end of the range. */
  minTotal?: number;
  /** Short note shown next to the estimate. */
  note?: string;
}

export interface Destination {
  id: string;
  name: string;
  shortName: string;
  kind: DestinationKind;
  address: string;
  lat: number;
  lng: number;
  /** Typical drive time from campus, in minutes. */
  driveMinutes: number;
  /** Default time you want to arrive before departure, in minutes. */
  defaultBufferMinutes: number;
  bufferOptions: BufferOption[];
  /**
   * "Cutting it close" rides are only shown if you would still arrive at least
   * this many minutes before departure. Otherwise they are hidden.
   */
  minArrivalBeforeDepartureMinutes: number;
  fare: FareEstimate;
  /** Word used for the departure, e.g. "flight" or "train". */
  departureNoun: string;
}

export const DESTINATIONS: Destination[] = [
  {
    id: "rdu",
    name: "RDU Airport",
    shortName: "RDU",
    kind: "airport",
    address: "2400 John Brantley Blvd, Morrisville, NC 27560",
    lat: 35.8801,
    lng: -78.788,
    driveMinutes: 25,
    defaultBufferMinutes: 90,
    bufferOptions: [
      { label: "90 min (domestic)", minutes: 90 },
      { label: "2 hrs (I like extra time)", minutes: 120 },
      { label: "3 hrs (international)", minutes: 180 },
    ],
    minArrivalBeforeDepartureMinutes: 60,
    fare: { maxTotal: 40, note: "usually cheaper on Lyft" },
    departureNoun: "flight",
  },
  {
    id: "amtrak",
    name: "Durham Amtrak Station",
    shortName: "Amtrak",
    kind: "train",
    address: "601 W Pettigrew St, Durham, NC 27701",
    lat: 35.9967,
    lng: -78.9069,
    driveMinutes: 10,
    defaultBufferMinutes: 20,
    bufferOptions: [
      { label: "20 min", minutes: 20 },
      { label: "30 min", minutes: 30 },
      { label: "45 min", minutes: 45 },
    ],
    minArrivalBeforeDepartureMinutes: 15,
    // TODO: set real fare range
    fare: { maxTotal: 15, minTotal: 10 },
    departureNoun: "train",
  },
  {
    id: "greyhound",
    name: "Durham Station (Greyhound/bus)",
    shortName: "Durham Station",
    kind: "bus",
    address: "515 W Pettigrew St, Durham, NC 27701",
    lat: 35.9972,
    lng: -78.9052,
    driveMinutes: 10,
    defaultBufferMinutes: 20,
    bufferOptions: [
      { label: "20 min", minutes: 20 },
      { label: "30 min", minutes: 30 },
      { label: "45 min", minutes: 45 },
    ],
    minArrivalBeforeDepartureMinutes: 15,
    // TODO: set real fare range
    fare: { maxTotal: 15, minTotal: 10 },
    departureNoun: "bus",
  },
];

export interface PickupSpot {
  id: string;
  name: string;
  /** Approximate coordinates for Uber/Lyft prefill. null = user types it. */
  lat: number | null;
  lng: number | null;
}

export const PICKUP_SPOTS: PickupSpot[] = [
  { id: "east", name: "East Campus", lat: 36.0075, lng: -78.9154 },
  { id: "west", name: "West Campus (bus stop)", lat: 36.0007, lng: -78.9385 },
  { id: "central", name: "Central Campus", lat: 36.0024, lng: -78.9264 },
  { id: "other", name: "Other", lat: null, lng: null },
];

export function getDestination(id: string): Destination | undefined {
  return DESTINATIONS.find((d) => d.id === id);
}

export function getPickupSpot(id: string): PickupSpot | undefined {
  return PICKUP_SPOTS.find((p) => p.id === id);
}

export function pickupLabel(spotId: string, note?: string | null): string {
  if (spotId === "other") return note?.trim() || "Other";
  return getPickupSpot(spotId)?.name ?? spotId;
}
