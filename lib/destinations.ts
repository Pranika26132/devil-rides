// ─────────────────────────────────────────────────────────────────────────────
// Destinations. Edit this file to change where Devil Rides goes.
//
// Adding a destination: add an entry to DESTINATIONS below. The database stores
// the `id` as plain text, so no migration is needed.
// Coordinates are approximate; they are only used to prefill Uber/Lyft.
// There are no pickup spots: riders sort out where to meet over text.
// Every destination works both ways: Duke → there, and there → Duke.
// ─────────────────────────────────────────────────────────────────────────────

export type DestinationKind = "airport" | "train" | "bus";

/** "to" = leaving Duke for the destination; "from" = coming back to Duke. */
export type Direction = "to" | "from";

/** Where return trips drop off (used for the Uber/Lyft links). */
export const CAMPUS = {
  code: "DUKE",
  name: "Duke University",
  address: "Duke University, Durham, NC 27708",
  lat: 36.0014,
  lng: -78.9382,
};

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
  /** Three-letter board code, e.g. "RDU". */
  code: string;
  kind: DestinationKind;
  address: string;
  lat: number;
  lng: number;
  /** Typical drive time from campus, in minutes. */
  driveMinutes: number;
  /**
   * Going out: the trip form pre-fills both "earliest" and "latest I'd leave
   * campus" with this many minutes before departure (e.g. 2 hours for a flight).
   */
  defaultLeaveBeforeMinutes: number;
  /** Default time you want to arrive before departure, in minutes. */
  defaultBufferMinutes: number;
  bufferOptions: BufferOption[];
  /**
   * "Cutting it close" rides are only shown if you would still arrive at least
   * this many minutes before departure. Otherwise they are hidden.
   */
  minArrivalBeforeDepartureMinutes: number;
  /** Coming back: default minutes from landing/arriving until you're ready to leave. */
  defaultReturnBufferMinutes: number;
  returnBufferOptions: BufferOption[];
  /**
   * Coming back: "cutting it close" rides (leaving before you said you'd be
   * ready) are only shown if they leave at least this long after you arrive.
   */
  minReadyAfterArrivalMinutes: number;
  fare: FareEstimate;
  /** Word used for the departure, e.g. "flight" or "train". */
  departureNoun: string;
  /** "the airport" / "the station", for sentences. */
  placePhrase: string;
}

export const DESTINATIONS: Destination[] = [
  {
    id: "rdu",
    name: "RDU Airport",
    shortName: "RDU",
    code: "RDU",
    kind: "airport",
    address: "2400 John Brantley Blvd, Morrisville, NC 27560",
    lat: 35.8801,
    lng: -78.788,
    driveMinutes: 25,
    defaultLeaveBeforeMinutes: 120,
    defaultBufferMinutes: 90,
    bufferOptions: [
      { label: "90 min (domestic)", minutes: 90 },
      { label: "2 hrs (I like extra time)", minutes: 120 },
      { label: "3 hrs (international)", minutes: 180 },
    ],
    minArrivalBeforeDepartureMinutes: 60,
    defaultReturnBufferMinutes: 30,
    returnBufferOptions: [
      { label: "15 min (carry-on only)", minutes: 15 },
      { label: "30 min", minutes: 30 },
      { label: "45 min (checked bag)", minutes: 45 },
      { label: "1 hr (international / customs)", minutes: 60 },
    ],
    minReadyAfterArrivalMinutes: 15,
    fare: { maxTotal: 40, note: "usually cheaper on Lyft" },
    departureNoun: "flight",
    placePhrase: "the airport",
  },
  {
    id: "amtrak",
    name: "Durham Amtrak Station",
    shortName: "Amtrak",
    code: "AMT",
    kind: "train",
    address: "601 W Pettigrew St, Durham, NC 27701",
    lat: 35.9967,
    lng: -78.9069,
    driveMinutes: 10,
    defaultLeaveBeforeMinutes: 30,
    defaultBufferMinutes: 20,
    bufferOptions: [
      { label: "20 min", minutes: 20 },
      { label: "30 min", minutes: 30 },
      { label: "45 min", minutes: 45 },
    ],
    minArrivalBeforeDepartureMinutes: 15,
    defaultReturnBufferMinutes: 10,
    returnBufferOptions: [
      { label: "10 min", minutes: 10 },
      { label: "20 min", minutes: 20 },
    ],
    minReadyAfterArrivalMinutes: 5,
    // TODO: set real fare range
    fare: { maxTotal: 15, minTotal: 10 },
    departureNoun: "train",
    placePhrase: "the station",
  },
  {
    id: "greyhound",
    name: "Durham Station (Greyhound/bus)",
    shortName: "Durham Station",
    code: "BUS",
    kind: "bus",
    address: "515 W Pettigrew St, Durham, NC 27701",
    lat: 35.9972,
    lng: -78.9052,
    driveMinutes: 10,
    defaultLeaveBeforeMinutes: 30,
    defaultBufferMinutes: 20,
    bufferOptions: [
      { label: "20 min", minutes: 20 },
      { label: "30 min", minutes: 30 },
      { label: "45 min", minutes: 45 },
    ],
    minArrivalBeforeDepartureMinutes: 15,
    defaultReturnBufferMinutes: 10,
    returnBufferOptions: [
      { label: "10 min", minutes: 10 },
      { label: "20 min", minutes: 20 },
    ],
    minReadyAfterArrivalMinutes: 5,
    // TODO: set real fare range
    fare: { maxTotal: 15, minTotal: 10 },
    departureNoun: "bus",
    placePhrase: "the station",
  },
];

export function getDestination(id: string): Destination | undefined {
  return DESTINATIONS.find((d) => d.id === id);
}
