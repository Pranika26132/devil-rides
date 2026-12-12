// "Check real price" links. They open the Uber/Lyft app with the trip prefilled
// when it's installed, and the mobile website otherwise. No API keys.
// Going out: pickup = your current location. Coming back: airport/station → Duke.
//
// Uber: universal link https://m.uber.com/ul/?action=setPickup&pickup[...]&dropoff[...]
//   (developer.uber.com deep-link docs; the FAQ notes dropoff[nickname] or
//   dropoff[formatted_address] must be set for the destination to show.)
//   If the app isn't installed, Uber sends the visitor to m.uber.com.
//   Uber's newer docs also show https://m.uber.com/looking?pickup={json}&drop={json}.
// Lyft: https://ride.lyft.com/u?id=lyft&pickup[latitude]=..&destination[latitude]=..
//   This is the web URL Lyft's own iOS SDK builds (LyftDeepLink.swift). It works in a
//   browser without the app installed.

import { CAMPUS, type Destination, type Direction } from "./destinations";

interface Place {
  lat: number | null;
  lng: number | null;
  name: string;
  address?: string;
}

function qs(params: [string, string | number][]): string {
  // Keep the [ ] readable; both apps accept them encoded or not.
  return params.map(([k, v]) => `${encodeURIComponent(k).replace(/%5B/g, "[").replace(/%5D/g, "]")}=${encodeURIComponent(String(v))}`).join("&");
}

/** Uber: pickup at a place, or the rider's current location if `pickup` is omitted. */
export function uberLink(dropoff: Place, pickup?: Place): string {
  const p: [string, string | number][] = [["action", "setPickup"]];
  if (pickup && pickup.lat !== null && pickup.lng !== null) {
    p.push(["pickup[latitude]", pickup.lat], ["pickup[longitude]", pickup.lng], ["pickup[nickname]", pickup.name]);
    if (pickup.address) p.push(["pickup[formatted_address]", pickup.address]);
  } else {
    p.push(["pickup", "my_location"]);
  }
  if (dropoff.lat !== null && dropoff.lng !== null) {
    p.push(["dropoff[latitude]", dropoff.lat], ["dropoff[longitude]", dropoff.lng]);
  }
  p.push(["dropoff[nickname]", dropoff.name]);
  if (dropoff.address) p.push(["dropoff[formatted_address]", dropoff.address]);
  return `https://m.uber.com/ul/?${qs(p)}`;
}

/** Lyft: destination prefilled; pickup prefilled if given, else the rider's location. */
export function lyftLink(dropoff: Place, pickup?: Place): string {
  const p: [string, string | number][] = [["id", "lyft"]];
  if (pickup && pickup.lat !== null && pickup.lng !== null) {
    p.push(["pickup[latitude]", pickup.lat], ["pickup[longitude]", pickup.lng]);
  }
  if (dropoff.lat !== null && dropoff.lng !== null) {
    p.push(["destination[latitude]", dropoff.lat], ["destination[longitude]", dropoff.lng]);
  }
  return `https://ride.lyft.com/u?${qs(p)}`;
}

/**
 * Going out: your current location → destination.
 * Coming back: the airport/station → Duke.
 */
export function priceLinks(destination: Destination, direction: Direction = "to") {
  const place: Place = { lat: destination.lat, lng: destination.lng, name: destination.name, address: destination.address };
  if (direction === "from") {
    const campus: Place = { ...CAMPUS };
    return { uber: uberLink(campus, place), lyft: lyftLink(campus, place) };
  }
  return { uber: uberLink(place), lyft: lyftLink(place) };
}
