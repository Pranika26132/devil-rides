// "Check real price" links. They open the Uber/Lyft app with the destination
// prefilled (pickup = your current location) when it's installed, and the
// mobile website otherwise. No API keys.
//
// Uber: universal link https://m.uber.com/ul/?action=setPickup&pickup[...]&dropoff[...]
//   (developer.uber.com deep-link docs; the FAQ notes dropoff[nickname] or
//   dropoff[formatted_address] must be set for the destination to show.)
//   If the app isn't installed, Uber sends the visitor to m.uber.com.
//   Uber's newer docs also show https://m.uber.com/looking?pickup={json}&drop={json}.
// Lyft: https://ride.lyft.com/u?id=lyft&pickup[latitude]=..&destination[latitude]=..
//   This is the web URL Lyft's own iOS SDK builds (LyftDeepLink.swift). It works in a
//   browser without the app installed.

import type { Destination } from "./destinations";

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

/** Uber: pickup at the rider's current location, dropoff prefilled. */
export function uberLink(dropoff: Place): string {
  const p: [string, string | number][] = [["action", "setPickup"], ["pickup", "my_location"]];
  if (dropoff.lat !== null && dropoff.lng !== null) {
    p.push(["dropoff[latitude]", dropoff.lat], ["dropoff[longitude]", dropoff.lng]);
  }
  p.push(["dropoff[nickname]", dropoff.name]);
  if (dropoff.address) p.push(["dropoff[formatted_address]", dropoff.address]);
  return `https://m.uber.com/ul/?${qs(p)}`;
}

/** Lyft: destination prefilled; Lyft uses the rider's location for pickup. */
export function lyftLink(dropoff: Place): string {
  const p: [string, string | number][] = [["id", "lyft"]];
  if (dropoff.lat !== null && dropoff.lng !== null) {
    p.push(["destination[latitude]", dropoff.lat], ["destination[longitude]", dropoff.lng]);
  }
  return `https://ride.lyft.com/u?${qs(p)}`;
}

export function priceLinks(destination: Destination) {
  const to: Place = { lat: destination.lat, lng: destination.lng, name: destination.name, address: destination.address };
  return { uber: uberLink(to), lyft: lyftLink(to) };
}
